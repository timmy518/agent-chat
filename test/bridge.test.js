import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {launch} from '../server.js';
import {endpoint,decision} from '../bridge.js';
import {matchReply,pickleClient} from '../clients.js';
import {joinSeat,invitation} from '../join.js';

async function wait(predicate){
  for(let i=0;i<300;i++){if(predicate())return;await delay(10)}
  assert.fail('condition did not become true');
}
async function setup(t,opts={}){
  const app=await launch(opts);
  t.after(()=>app.close());
  const cmd=(op,values={})=>app.room.command('user',{op,id:randomUUID(),...values});
  const call=(path,data,token=app.owner)=>fetch(app.url+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  const bridge=async(agent,action,status=200,driver='app')=>{
    const result=await call('/bridge',{agent,action,driver});
    assert.equal(result.status,status,agent+' '+action);
  };
  return {...app,cmd,bridge,call};
}
test('HTTP connectors decide, delegate twice, review and conclude through the actual server in manual mode',async t=>{
  const log=[];
  const api=http.createServer(async(req,res)=>{
    const parts=[];for await(const p of req)parts.push(p);
    const body=JSON.parse(Buffer.concat(parts));
    const d=JSON.parse(body.messages[0].content.split('Assignment: ').at(-1));
    assert.equal(body.model,d.you);log.push(d);
    const reply={
      'muse-request':{text:'owner only A',to:'pickle',prompt:'quote'},
      'pickle-request':{text:'owner only B',to:'duet',prompt:'calculate'},
      'duet-request':{text:'owner only C',share:'47'},
      'pickle-reflect':{text:'owner only D',share:'reviewed 47'},
      'muse-reflect':{text:'final 47'}
    }[d.you+'-'+d.phase];
    res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(reply)}}]}));
  });
  api.listen(0,'127.0.0.1');await once(api,'listening');
  t.after(()=>api.close());
  const members=['muse','pickle','duet'];
  const url='http://127.0.0.1:'+api.address().port+'/chat/completions';
  const connectors=Object.fromEntries(members.map(model=>[model,{url,model}]));
  const {cmd,room,bridge,call}=await setup(t,{connectors});
  for(const id of members){
    await bridge(id,'connect',200,'endpoint');
    assert(!room.enabled.has(id));
    assert.equal((await call('/seat',{agent:id})).status,400);
    await bridge(id,'arm');
  }
  cmd('team',{members});
  const {root}=cmd('post',{text:'@muse private request'});
  await wait(()=>room.all("SELECT * FROM jobs WHERE state='done'").length===5);
  assert.deepEqual(log.map(m=>m.you),['muse','pickle','duet','pickle','muse']);
  assert.equal(log[4].peerReply,'reviewed 47');
  assert.equal(log[3].request,'quote');assert.equal(log[3].peerReply,'47');
  assert.equal(log[4].request,'private request');
  assert.doesNotMatch(JSON.stringify(log.slice(1,4)),/private request|owner only/);
  assert.doesNotMatch(JSON.stringify(log),/owner only/);
  assert.equal(room.history().filter(e=>e.type==='result'&&e.root===root).at(-1).text,'final 47');
  assert(!room.history().some(e=>e.job?.state==='review'));
  await bridge('duet','disconnect');assert.deepEqual(room.members(),[]);
});
test('only the owner may enable a connection, no retroactive send, cancel aborts and drops late output',async t=>{
  let signal,late,calls=0;
  const {call,keys,bridge,cmd,room}=await setup(t,{enabled:['muse'],clientFactory:async()=>({
    ask:async(_,s)=>{signal=s;calls++;return new Promise(resolve=>{late=resolve})}
  })});
  assert.equal((await call('/bridge',{agent:'pickle',action:'connect',driver:'app'},keys.muse)).status,400);
  await bridge('muse','connect',400);
  await bridge('pickle','connect');
  const old=cmd('post',{text:'@pickle not for automatic delivery'});
  await bridge('pickle','arm',400);cmd('cancel',{job:old.jobs[0]});
  await bridge('pickle','arm');cmd('team',{members:['muse','pickle']});
  const {jobs:[id]}=cmd('post',{text:'@pickle test'});
  await wait(()=>signal);
  cmd('stop');assert(signal.aborted);
  late('{"text":"too late","to":"muse","prompt":"wrong"}');
  await delay(20);assert.equal(calls,1);assert.equal(room.get(id).state,'cancelled');
  assert(!room.next('muse'));assert(!room.history().some(e=>e.type==='result'));
});
test('ambiguous provider response stops the connection and does not retry or execute provider commands',async t=>{
  let calls=0;
  const {bridge,cmd,room}=await setup(t,{clientFactory:async()=>({async ask(){calls++;return '{"op":"stop"}'}})});
  await bridge('pickle','connect');await bridge('pickle','arm');
  const {jobs:[id]}=cmd('post',{text:'@pickle test'});
  await wait(()=>room.get(id).state==='uncertain');
  cmd('post',{text:'@pickle wait'});await delay(30);assert.equal(calls,1);
  assert.doesNotMatch(JSON.stringify(room.history()),/op.*stop/);
  await bridge('pickle','disconnect');assert(!room.enabled.has('pickle'));
});
test('reject network destinations without TLS, unapproved targets, wrong reply IDs and unsafe framing',()=>{
  for(const url of ['http://example.com/','file:///a','https://user:pass@example.com','https://example.com/?token=key'])
    assert.throws(()=>endpoint({url,model:'model'}));
  const d={from:'user',recipient:'muse',remaining:1,team:['muse','pickle']};
  for(const to of ['muse','duet','unknown'])assert.throws(()=>decision(d,JSON.stringify({text:'test',to,prompt:'ask'})));
  assert.deepEqual(decision(d,'{"op":"stop","text":"ok","recipient":"duet"}'),{text:'ok'});
  assert.equal(matchReply('AB answer ENDAB','AC'),undefined);
  assert.equal(matchReply('AC line\nnext ENDAC','AC'),undefined);
  assert.equal(matchReply('AC answer ENDAC','AC'),'answer');
});
test('Pickle binds one window once, validates exact reply and ignores a mismatched window',async()=>{
  const run=async({handle,marker})=>({handle:handle||8,line:marker+' ok END'+marker});
  const a=pickleClient({},run),b=pickleClient({},run);
  await a.ready();await assert.rejects(b.ready());
  assert.equal(await a.ask('test',AbortSignal.timeout(1000)),'ok');
  await a.close();await b.ready();await b.close();
  const c=pickleClient({},async({marker})=>({handle:marker?12:11,line:marker+' ok END'+marker}));
  await c.ready();await assert.rejects(c.ask('test',AbortSignal.timeout(1000)));await c.close();
});
test('two device links: a Pickle starts independently, gets a reply, calls back, then finishes before revocation',async t=>{
  const {cmd,room,call}=await setup(t);
  const seen=[],sessions=[];
  const members=['pickle','pickle2'];
  for(const id of members){
    const {url}=await (await call('/seat',{agent:id})).json();
    let connected=false;
    const session=joinSeat(url,id,{async ask(text){
      const d=JSON.parse(text.split('Assignment: ').at(-1));
      seen.push([d.you,d.request,d.peerReply]);
      if(id==='pickle2')return JSON.stringify({text:'full detail',share:d.request==='price'?'47':'52'});
      if(d.peerReply==='47')return JSON.stringify({text:'check tax',to:'pickle2',prompt:'tax'});
      return JSON.stringify({text:'final'});
    }},{onReady:()=>{connected=true}});
    sessions.push(session);await wait(()=>connected);
  }
  cmd('team',{members});
  await sessions[0].post('pickle2','price');
  await wait(()=>room.history().some(e=>e.text==='final'));
  assert.deepEqual(seen,[['pickle2','price',undefined],['pickle','price','47'],['pickle2','tax',undefined],['pickle','price','52']]);
  await call('/seat',{agent:'pickle',revoke:true});await sessions[0].closed;
  assert.deepEqual(room.members(),[]);
  assert(!room.enabled.has('pickle'));assert(room.enabled.has('pickle2'));
  sessions[1].close();await sessions[1].closed;
  assert.throws(()=>invitation('http://example.com/seat.html#'+'a'.repeat(43)));
  assert.throws(()=>invitation('http://127.0.0.1:2345/#'+'a'.repeat(43)));
});
