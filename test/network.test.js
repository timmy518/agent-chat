import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import WebSocket from 'ws';
import {launch} from '../server.js';
import {roster} from '../core.js';
const ids=Object.keys(roster);
async function setup(t,settings={}){
  const app=await launch({enabled:ids,...settings});
  t.after(()=>app.close());
  return app;
}
async function socket(app,actor,opts={}){
  const ws=new WebSocket(app.url.replace('http','ws')+'/ws');
  const messages=[];
  const send=data=>ws.send(JSON.stringify(data));
  let wake;
  ws.on('message',raw=>{messages.push(JSON.parse(raw));wake?.()});
  async function receive(type,fn=()=>true){
    const until=Date.now()+2500;
    while(Date.now()<until){
      const i=messages.findIndex(e=>e.type===type&&fn(e));
      if(i>=0)return messages.splice(i,1)[0];
      await new Promise(resolve=>{
        const timer=setTimeout(resolve,Math.max(0,until-Date.now()));
        wake=()=>{clearTimeout(timer);resolve()};
      });
    }
    throw Error('timeout '+actor+' '+type+' '+JSON.stringify(messages).slice(-250));
  }
  const run=async(op,values={})=>{
    const id=randomUUID();send({...values,id,op});
    return (await receive('ok',m=>m.id===id)).value;
  };
  await once(ws,'open');
  send({type:'hello',key:actor==='user'?app.owner:app.keys[actor],...opts});
  const welcome=await receive('welcome');
  if(actor==='user')await receive('ready');
  return {send,receive,ws,run,messages,welcome};
}
const post=(base,path,token,json={},headers={})=>fetch(base+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...headers},body:JSON.stringify(json)});
test('30 live directed WebSocket handoffs, parallel sockets, replies to original sender only',async t=>{
  const app=await setup(t,{mode:'demo'});
  const user=await socket(app,'user');
  const agents=Object.fromEntries(await Promise.all(ids.map(async id=>[id,await socket(app,id)])));
  let pairs=0;const times=[];
  for(const a of ids)for(const b of ids)if(a!==b){
    await user.run('post',{text:'@'+a+' 비공개'});
    const d=await agents[a].receive('offer');
    await agents[a].run('ack',d);
    const start=performance.now();
    await agents[a].run('finish',{job:d.job,attempt:d.attempt,text:'private',to:[b],prompt:'공유 내용'});
    const x=await agents[b].receive('offer');
    assert.equal(x.from,a);assert.equal(x.prompt,'공유 내용');assert.equal(x.parent,d.job);
    assert.equal(x.root,d.root);assert.equal(x.recipient,b);
    await agents[b].run('ack',x);
    agents[b].send({op:'draft',job:x.job,attempt:x.attempt,text:'작성 중'});
    await user.receive('draft',m=>m.job===x.job);
    await agents[b].run('finish',{job:x.job,attempt:x.attempt,text:'완료, 원문',share:'완료 요약'});
    const ret=await agents[a].receive('return');
    times.push(performance.now()-start);
    assert.equal(ret.text,'완료 요약');assert.equal(ret.jobId,x.job);assert.equal(ret.sender,b);
    assert(!JSON.stringify(ret).includes('원문'));
    assert.equal(Object.values(agents).flatMap(a=>a.messages).filter(e=>e.type==='return').length,0);
    pairs++;
  }
  assert.equal(pairs,30);
  times.sort((a,b)=>a-b);
  console.log('local only 30 WS return trips p50='+times[9].toFixed(2)+'ms p95='+times[18].toFixed(2)+'ms');
  const health=await (await fetch(app.url+'/health')).json();
  assert.equal(health.connected,6);assert.equal(health.mode,'demo');
});
test('HTTP inbox and web socket share an authorization boundary and resumable return history',async t=>{
  const app=await setup(t),m=app.keys.muse,p=app.keys.pickle;
  const user=await socket(app,'user'),worker=await socket(app,'pickle',{after:0});
  const action=(key,op,values={})=>post(app.url,'/v1/action',key,{...values,op,id:randomUUID()});
  const a=await worker.run('post',{to:['muse'],text:'품질 검토'});
  assert.equal(await (await post(app.url,'/v1/inbox',m)).json(),null);
  await user.run('approve',{job:a.jobs[0]});
  const d=await (await post(app.url,'/v1/inbox',m)).json();
  assert.equal(d.recipient,'muse');
  assert.equal((await action(p,'ack',d)).status,400);
  assert.equal((await action(m,'ack',d)).status,200);
  assert.equal((await action(m,'progress',{...d,text:'process',share:'검토 중'})).status,200);
  const first=await worker.receive('return');
  worker.ws.close();await once(worker.ws,'close');
  assert.equal((await action(m,'finish',{...d,text:'private',share:'통과'})).status,200);
  const second=await socket(app,'pickle',{after:first.seq});
  assert.equal((await second.receive('return')).text,'통과');
  assert.equal((await (await post(app.url,'/v1/returns',p,{after:first.seq})).json()).length,1);
  assert.equal((await (await post(app.url,'/v1/returns',m)).json()).length,0);
  assert.equal((await action(m,'stop')).status,400);
});
test('session replay includes only events after last observed seq, cancellation reaches active worker',async t=>{
  const app=await setup(t),a=await socket(app,'user'),b=await socket(app,'pickle2');
  await a.run('post',{text:'@피클2 123'});
  const d=await b.receive('offer');await b.run('ack',d);
  const after=app.room.history().at(-1).seq;
  a.ws.close();await once(a.ws,'close');
  await b.run('progress',{...d,text:'작업 시작'});
  const user=await socket(app,'user',{after,room:a.welcome.room});
  const {events}=await user.receive('history');
  assert.deepEqual(events.map(e=>e.seq),[after+1]);
  await user.run('stop');
  assert.equal((await b.receive('cancel')).job,d.job);
  b.send({id:randomUUID(),op:'finish',...d,text:'stale'});
  await b.receive('error');
  assert.equal(app.room.get(d.job).state,'cancelled');
});
test('one-use web relay cannot control the room, read another ticket, or invent a new sender',async t=>{
  const app=await setup(t),user=await socket(app,'user');
  const {jobs}=await user.run('post',{text:'@뮤즈2 @듀엣 번역'});
  const link=await (await post(app.url,'/issue',app.owner,{job:jobs[0]})).json();
  const key=new URL(link.url).hash.slice(1);
  assert.notEqual(app.portalURL,app.url);
  assert.equal((await post(app.portalURL,'/reply',key,{op:'stop',id:randomUUID()})).status,400);
  assert.equal((await post(app.url,'/stop',key)).status,400);
  const d=await (await post(app.portalURL,'/task',key)).json();
  assert.equal(d.job,jobs[0]);assert.equal(d.recipient,'muse2');
  const payload={op:'finish',id:randomUUID(),job:jobs[1],text:'완료',sender:'duet',prompt:'새 요청',to:['pickle2']};
  assert.equal((await post(app.portalURL,'/reply',key,payload)).status,200);
  assert.equal((await post(app.portalURL,'/reply',key,payload)).status,400);
  assert.equal(app.room.get(jobs[1]).state,'queued');
  assert.equal(app.room.get(jobs[0]).state,'done');
  const next=app.room.next('pickle2');
  assert(!next);
  const j=app.room.history().at(-1).job;
  assert.equal(j.sender,'muse2');assert.equal(j.state,'review');
});
test('rejects invalid key, foreign origin and unauthorized attempts',async t=>{
  const app=await setup(t,{enabled:[]});
  assert.deepEqual(app.keys,{});
  assert.equal((await post(app.url,'/issue','x')).status,400);
  assert.equal((await post(app.url,'/stop',app.owner,{}, {Origin:'https://untrusted.invalid'})).status,400);
  const ws=new WebSocket(app.url.replace('http','ws')+'/ws');
  await once(ws,'open');ws.send(JSON.stringify({type:'hello',key:'bad'}));
  assert.equal((await once(ws,'close'))[0],1008);
});


test('six restricted browser slots route a full loop, with explicit approvals and revocation',async t=>{
  const app=await setup(t,{enabled:[]});
  const user=await socket(app,'user');
  const clients={},keys={};
  for(const id of ids){
    const response=await post(app.url,'/seat',app.owner,{agent:id});
    assert.equal(response.status,200);
    const url=new URL((await response.json()).url);
    keys[id]=url.hash.slice(1);
    assert.equal((await post(app.url,'/v1/inbox',keys[id])).status,400);
    clients[id]=await socket({url:app.portalURL,keys},id,{after:0});
  }
  const root=await user.run('post',{text:'@뮤즈 기초 자료'});
  let nextJob=root.jobs[0];
  const chain=[...ids,'muse'];
  for(const [i,id] of chain.entries()){
    const p=clients[id],d=await p.receive('offer');
    assert.equal(d.job,nextJob);assert.equal(d.root,root.root);
    await p.run('ack',d);
    const next=chain[i+1];
    const result=await p.run('finish',{job:d.job,attempt:d.attempt,text:'상세',share:i?'회신':'',to:next?[next]:[],prompt:'공유분'});
    if(i)assert.equal((await clients[chain[i-1]].receive('return')).text,'회신');
    if(next){
      nextJob=result.jobs[0];assert.equal(app.room.get(nextJob).state,'review');
      await user.run('approve',{job:nextJob});
    }
  }
  assert.equal(app.room.one("SELECT count(*) n FROM jobs WHERE state='done'").n,7);
  const close=once(clients.duet.ws,'close');
  assert.equal((await post(app.url,'/seat',app.owner,{agent:'duet',revoke:true})).status,200);
  assert.equal((await close)[0],1008);
  assert(!app.room.enabled.has('duet'));
  const ws=new WebSocket(app.portalURL.replace('http','ws')+'/ws');
  await once(ws,'open');ws.send(JSON.stringify({type:'hello',key:keys.duet}));
  assert.equal((await once(ws,'close'))[0],1008);
});
test('reissued participant cannot read late summaries from prior holder, sibling remains connected',async t=>{
  const app=await setup(t,{enabled:['pickle2']});
  const owner=await socket(app,'user'),peer=await socket(app,'pickle2');
  async function issue(){
    const data=await (await post(app.url,'/seat',app.owner,{agent:'pickle'})).json();
    return socket({url:app.portalURL,keys:{pickle:new URL(data.url).hash.slice(1)}},'pickle',{after:0});
  }
  const a=await issue();
  const p=await a.run('post',{text:'첫 요청',to:['pickle2']});
  await owner.run('approve',{job:p.jobs[0]});
  const d=await peer.receive('offer');
  await peer.run('ack',d);
  const closed=once(a.ws,'close');
  await post(app.url,'/seat',app.owner,{agent:'pickle',revoke:true});
  await closed;
  const b=await issue();
  await peer.run('finish',{...d,text:'private',share:'previous holder'});
  const after=await b.run('post',{text:'두 번째',to:['pickle2']});
  await owner.run('approve',{job:after.jobs[0]});
  const e=await peer.receive('offer');
  await peer.run('ack',e);
  await peer.run('finish',{...e,text:'private',share:'current holder'});
  const notice=await b.receive('return');
  assert.equal(notice.text,'current holder');
  b.ws.close();await once(b.ws,'close');
  const token=app.room.returns('pickle',0,app.room.history().find(event=>event.job?.id===d.job).seq);
  assert.deepEqual(token.map(e=>e.text),['current holder']);
});
test('opt-in HTTPS participant origin only accepts its own host and never provides owner routes',async t=>{
  const origin='https://participants.example.invalid';
  for(const invalid of ['http://participants.example.invalid',origin+'/path',origin+'?code=x','https://x@y.example.invalid']){
    await assert.rejects(launch({portalOrigin:invalid,portalPort:48001}));
  }
  await assert.rejects(launch({portalOrigin:origin}));
  const temp=http.createServer();temp.listen(0,'127.0.0.1');await once(temp,'listening');
  const port=temp.address().port;
  await new Promise(resolve=>temp.close(resolve));
  const app=await setup(t,{enabled:[],portalOrigin:origin,portalPort:port});
  const result=await (await post(app.url,'/seat',app.owner,{agent:'muse2'})).json();
  assert.equal(new URL(result.url).origin,origin);
  const host=new URL(origin).host;
  const page=(path,headers)=>new Promise((resolve,reject)=>{
    http.get({host:'127.0.0.1',port,path,headers},res=>{res.resume();resolve(res)}).on('error',reject);
  });
  assert.equal((await page('/seat.html',{})).statusCode,400);
  assert.equal((await page('/seat.html',{Host:host,Origin:'https://other.invalid'})).statusCode,400);
  const ok=await page('/seat.html',{Host:host,Origin:origin});
  assert.equal(ok.statusCode,200);assert.match(ok.headers['content-security-policy'],/wss:\/\/participants\.example\.invalid/);
  for(const route of ['/health','/chat.js','/profile','/seat','/stop','/v1/inbox','/index.html']){
    assert.equal((await page(route,{Host:host})).statusCode,404);
  }
  async function attach(key){
    const s=new WebSocket('ws://127.0.0.1:'+port+'/ws',{headers:{Host:host,Origin:origin}});
    await once(s,'open');
    s.send(JSON.stringify({type:'hello',key}));
    return s;
  }
  const denied=await attach(app.owner);
  assert.equal((await once(denied,'close'))[0],1008);
  const s=await attach(new URL(result.url).hash.slice(1));
  assert.equal(JSON.parse((await once(s,'message'))[0]).actor,'muse2');
  s.close();
});
