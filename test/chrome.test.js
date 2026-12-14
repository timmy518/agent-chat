import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import WebSocket from 'ws';
import {launch} from '../server.js';
import {chromeTabs} from '../chrome.js';
import {parseCode,validAsk,validId} from '../extension/protocol.js';

const origin='chrome-extension://'+'b'.repeat(32);
async function wait(fn){
  for(let i=0;i<300;i++){if(fn())return;await delay(10)}
  assert.fail('condition timed out');
}
async function setup(t,opts){
  const app=await launch(opts);
  t.after(()=>app.close());
  const call=(action,agent='duet',status=200,key=app.owner,path='/bridge')=>fetch(app.url+path,{
    method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({action,agent,driver:'chrome'})
  }).then(r=>{assert.equal(r.status,status,action+' '+agent);return r.json()});
  const cmd=(op,values)=>app.room.command('user',{op,id:randomUUID(),...values});
  const open=(url=app.url,source=origin,path='/chrome')=>{
    const socket=new WebSocket(url.replace('http:','ws:')+path,{origin:source});
    socket.on('error',()=>{});
    const messages=[];
    socket.on('message',s=>messages.push(JSON.parse(s)));
    const send=data=>socket.send(JSON.stringify(data));
    const next=async type=>{
      await wait(()=>messages.length);
      const m=messages.shift();assert.equal(m.type,type);return m;
    };
    return {socket,send,next,messages};
  };
  const pair=async (agent='duet')=>{
    const {code,expires}=await call('connect',agent);
    const data=parseCode(code);assert(data);assert.equal(data.agent,agent);
    assert.equal(data.port,+new URL(app.url).port);
    assert(expires>Date.now()&&expires<=Date.now()+300000);
    const peer=open();
    await once(peer.socket,'open');
    const hello={type:'hello',agent,token:data.token};
    peer.send(hello);
    assert.deepEqual(await peer.next('paired'),{type:'paired',agent});
    const arm=async (ok=true)=>{
      const arming=call('arm',agent,ok?200:400);
      const {id}=await peer.next('check');
      assert(validId(id));peer.send({type:ok?'ready':'error',id});await arming;
    };
    return {...peer,arm,hello};
  };
  return {...app,open,cmd,call,pair};
}

test('Chrome pairing is owner-only, restricted to Duet, isolated from portal, workers and websites',async t=>{
  const {url,portalURL,open,keys,call,owner,room}=await setup(t,{enabled:['pickle']});
  await call('connect','duet',400,keys.pickle);
  for(const id of ['muse','pickle2','duet3'])await call('connect',id,400);
  const {code}=await call('connect');
  const {token}=parseCode(code);
  await call('arm','duet',400);
  await call('connect','duet',400);
  await call('connect','duet',400,owner,'/seat');
  for(const args of [[portalURL],[url,'https://example.com'],[url,''],[url,origin,'/ws'],[url,origin,'/chrome?token=oops']]){
    const p=open(...args);
    await wait(()=>p.socket.readyState===3);
  }
  for(const packet of [{type:'hello',agent:'duet2',token},{type:'hello',agent:'duet',token:owner},{type:'hello',key:owner},{op:'stop'}]){
    const p=open();await once(p.socket,'open');p.send(packet);
    await wait(()=>p.socket.readyState===3);assert.deepEqual(p.messages,[]);
  }
  const admin=open(url,url,'/ws');
  await once(admin.socket,'open');admin.send({type:'hello',key:owner});
  await wait(()=>admin.messages.some(m=>m.type==='ready'));
  assert(!JSON.stringify(admin.messages).includes(token));
  assert.equal(admin.messages.find(m=>m.type==='presence').bridges.duet.status,'pairing');
  assert(!JSON.stringify(room.history()).includes(token));
  await call('disconnect');
  await call('connect','duet2');
  const bad=open();await once(bad.socket,'open');bad.send({type:'hello',agent:'duet',token});
  await wait(()=>bad.socket.readyState===3);
});
test('Chrome invitations expire even if never claimed',async()=>{
  let expired=0;
  const h=chromeTabs(()=>{},{ttl:10});
  const client=h.open('duet','http://127.0.0.1:1234',()=>expired++);
  await wait(()=>expired);
  assert.equal(expired,1);assert(!client.paired);
  client.close();h.sockets.close();
});
test('A single paired tab needs approval and a free editor, returns framed messages, and cannot run commands',async t=>{
  const {cmd,open,pair,room,call}=await setup(t);
  const peer=await pair();
  await call('connect','duet2');
  const replay=open();await once(replay.socket,'open');replay.send(peer.hello);
  await wait(()=>replay.socket.readyState===3);
  assert(!room.enabled.has('duet'));
  await peer.arm(false);assert(!room.enabled.has('duet'));
  const j=cmd('post',{text:'@duet manual'});
  await call('arm','duet',400);
  assert.deepEqual(peer.messages,[]);cmd('cancel',{job:j.jobs[0]});
  await peer.arm();assert(room.enabled.has('duet'));
  const {jobs:[id]}=cmd('post',{text:'@duet hello'});
  const ask=await peer.next('ask');assert(validId(ask.id));assert(validAsk(ask));
  assert(ask.body.includes('hello'));assert(!ask.body.includes('manual'));
  peer.send({op:'stop',id:randomUUID()});
  const line=ask.marker+' {"text":"ok"} END'+ask.marker;
  peer.send({type:'reply',id:randomUUID(),line});
  peer.send({type:'reply',id:ask.id,line});
  await wait(()=>room.get(id).state==='done');
  assert.equal(room.history().filter(e=>e.type==='result').at(-1).text,'ok');
  assert(!JSON.stringify(room.history()).includes(ask.marker));
  await call('disconnect');await wait(()=>peer.socket.readyState===3);
  assert(!room.enabled.has('duet'));
});
test('A cancelled Chrome call cannot complete a new one. Ambiguous replies never retry.',async t=>{
  const {cmd,pair,room}=await setup(t);
  const p=await pair();await p.arm();
  const post=()=>cmd('post',{text:'@duet test'}).jobs[0];
  const old=post(),first=await p.next('ask');
  cmd('cancel',{job:old});
  assert.equal((await p.next('cancel')).id,first.id);
  const job=post(),last=await p.next('ask');
  p.send({type:'reply',id:first.id,line:first.marker+' {"text":"late"} END'+first.marker});
  p.send({type:'reply',id:last.id,line:first.marker+' {"text":"stale"} END'+first.marker});
  await wait(()=>room.get(job).state==='uncertain');
  assert.equal(room.get(old).state,'cancelled');
  post();await delay(50);assert.equal(p.messages.length,0);
  assert(!room.history().some(e=>e.type==='result'));
});
test('Chrome slots run a full delegated review. Closing a busy tab ends the team and stops dispatch.',async t=>{
  const {cmd,pair,room}=await setup(t);
  const a=await pair(),b=await pair('duet2');
  await a.arm();await b.arm();
  cmd('team',{members:['duet','duet2']});
  cmd('post',{text:'@duet private question'});
  for(const [p,phrase,answer] of [
    [a,'private question',{text:'progress',to:'duet2',prompt:'sum'}],
    [b,'sum',{text:'private detail',share:'forty'}],
    [a,'forty',{text:'done'}]
  ]){
    const {id,body,marker}=await p.next('ask');
    assert(body.includes(phrase));
    assert(!body.includes('private detail'));
    if(p===b)assert(!body.includes('private question'));
    p.send({type:'reply',id,line:marker+' '+JSON.stringify(answer)+' END'+marker});
  }
  await wait(()=>room.history().some(e=>e.text==='done'));
  const {jobs:[job]}=cmd('post',{text:'@duet2 more'});
  await b.next('ask');b.socket.close();
  await wait(()=>!room.enabled.has('duet2'));
  assert.deepEqual(room.members(),[]);assert(room.enabled.has('duet'));
  assert(['uncertain','cancelled'].includes(room.get(job).state));
  assert.deepEqual(a.messages,[]);
});
