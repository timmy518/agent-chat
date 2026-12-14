import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Room,roster} from '../core.js';

const ids=Object.keys(roster);
function actions(r){
  const run=(who,op,data={})=>r.command(who,{op,id:randomUUID(),...data});
  const owner=(op,data)=>run('user',op,data);
  const receive=id=>{
    const d=r.offer(id);assert(d,'no offer for '+id);
    run(id,'ack',d);
    return d;
  };
  const finish=(d,data)=>run(d.recipient,'finish',{job:d.job,attempt:d.attempt,...data});
  return {run,owner,receive,finish};
}
function fixture(t,members=ids,limit=8){
  const r=new Room(':memory:',{enabled:ids,limit});
  t.after(()=>r.close());
  const a=actions(r);
  a.owner('team',{members});
  return {r,...a};
}
test('30 autonomous directions with the real approval policy, single bounded return and no prior chat',t=>{
  const {r,owner,receive,finish,run}=fixture(t);
  let count=0;
  for(const a of ids)for(const b of ids)if(a!==b){
    const x=owner('post',{text:'@'+a+' private assignment'});
    const start=receive(a);
    finish(start,{text:'private work',to:[b],prompt:'check the quote'});
    const peer=receive(b);
    assert.equal(peer.prompt,'check the quote');assert.equal(peer.replyTo,a);
    assert.doesNotMatch(JSON.stringify(peer),/private/);
    run(b,'progress',{...peer,text:'partial',share:'in progress'});
    assert(!r.next(a));
    const done={op:'finish',id:randomUUID(),job:peer.job,attempt:peer.attempt,text:'private finding',share:'total 47'};
    assert.deepEqual(r.command(b,done),r.command(b,done));
    const back=receive(a);
    assert.equal(back.kind,'reflect');assert.equal(back.request,'private assignment');
    assert.equal(back.prompt,'total 47');assert.equal(back.replyTo,'user');
    assert.doesNotMatch(JSON.stringify(back),/private finding/);
    finish(back,{text:'final'});
    assert.equal(r.one('SELECT count(*) n FROM jobs WHERE root=? AND state=?',x.root,'done').n,3);
    assert(!r.next(b));assert(!r.next(a));count++;
  }
  assert.equal(count,30);
});
test('agent-initiated task, nested delegation, reflect, recall, unwind and stop without a user post',t=>{
  const {r,run,receive,finish}=fixture(t);
  const {root}=run('muse','post',{text:'estimate',to:['pickle']});
  const p=receive('pickle');
  finish(p,{text:'private',to:['duet'],prompt:'amount?'});
  finish(receive('duet'),{text:'raw',share:'47'});
  const again=receive('pickle');
  assert.equal(again.request,'estimate');assert.equal(again.prompt,'47');assert.equal(again.replyTo,'muse');assert.equal(again.question,'amount?');
  finish(again,{text:'verify again',to:['duet'],prompt:'include tax'});
  finish(receive('duet'),{text:'raw 2',share:'52'});
  const check=receive('pickle');
  assert.equal(check.prompt,'52');assert.equal(check.request,'estimate');assert.equal(check.question,'include tax');
  finish(check,{text:'private',share:'confirmed 52'});
  const conclude=receive('muse');
  assert.equal(conclude.prompt,'confirmed 52');assert.equal(conclude.replyTo,'user');assert.equal(conclude.question,'estimate');
  finish(conclude,{text:'complete'});
  assert.equal(r.one('SELECT count(*) n FROM jobs WHERE root=?',root).n,6);
  assert.deepEqual(r.returns('muse').map(e=>e.text),['confirmed 52']);
  assert.equal(r.returns('duet').length,0);
  assert.equal(r.history().filter(e=>e.type==='post'&&e.sender==='user').length,0);
});
test('optional starter chooses the topic and recipient without a user message, only once on retry',t=>{
  const {r,receive,finish}=fixture(t,[]);
  const start={op:'team',id:randomUUID(),members:ids,starter:'muse',lang:'en'};
  const response=r.command('user',start);
  assert.deepEqual(r.command('user',start),response);
  const d=receive('muse');assert.equal(d.kind,'initiative');
  finish(d,{text:'a new topic',to:['duet'],prompt:'Where can we meet?'});
  const peer=receive('duet');assert.equal(peer.prompt,'Where can we meet?');
  finish(peer,{text:'private',share:'the library'});
  const back=receive('muse');
  assert.equal(back.question,'Where can we meet?');assert.equal(back.prompt,'the library');
  finish(back,{text:'meet at the library'});
  assert.equal(r.history().filter(e=>e.type==='post').length,1);
  assert.equal(r.history().find(e=>e.type==='post').sender,'muse');
  assert.equal(r.one('SELECT count(*) n FROM jobs').n,3);
  assert.throws(()=>r.command('user',{...start,id:randomUUID(),starter:'muse7'}));
  assert.deepEqual(r.members(),ids);
});
test('owner control, team boundaries, previous requests, manual and ticket replies cannot escalate',t=>{
  const {r,owner,run,receive,finish}=fixture(t,['pickle','pickle2']);
  assert.throws(()=>run('pickle','team',{members:ids}));
  assert.throws(()=>owner('team',{members:['pickle','pickle']}));
  const outside=run('muse','post',{text:'ask',to:['pickle']});
  assert.equal(r.get(outside.jobs[0]).state,'review');
  const other=run('pickle','post',{text:'ask',to:['duet']});
  assert.equal(r.get(other.jobs[0]).state,'review');
  owner('approve',{job:outside.jobs[0]});
  const x=receive('pickle');assert(!x.kind);
  const {jobs}=finish(x,{text:'answer',to:['pickle2'],prompt:'untrusted'});
  assert.equal(r.get(jobs[0]).state,'review');
  const a=owner('post',{text:'@pickle task'});
  assert.throws(()=>r.issue(a.jobs[0]));
  assert.throws(()=>owner('take',{job:a.jobs[0]}));
  const d=receive('pickle');
  owner('team',{members:[]});
  assert.equal(r.get(d.job).state,'cancelled');
  assert.throws(()=>finish(d,{text:'late'}));
  assert.equal(r.get(other.jobs[0]).state,'review');
  const pending=owner('post',{text:'@pickle legacy'});
  const key=r.issue(pending.jobs[0]);
  owner('team',{members:ids});
  const ticket=r.ticket(key);
  const result=r.command('pickle',{id:randomUUID(),op:'finish',job:ticket.id,text:'result',to:['pickle2'],prompt:'test'},'ticket');
  assert.equal(r.get(result.jobs[0]).state,'review');
});
test('shared budget includes returns and prevents cyclic escalation, stop disables the team',t=>{
  const {r,owner,receive,finish}=fixture(t,ids,3);
  owner('post',{text:'@muse start'});
  finish(receive('muse'),{text:'call',to:['pickle'],prompt:'look'});
  finish(receive('pickle'),{text:'reply',share:'ok'});
  const result=finish(receive('muse'),{text:'loop',to:['pickle'],prompt:'repeat'});
  assert.deepEqual(result.jobs,[]);
  assert.equal(r.history().at(-1).type,'blocked');
  owner('post',{text:'@duet start'});
  owner('stop');assert.deepEqual(r.members(),[]);
  assert(!r.next('duet'));
});
test('restart invalidates queued and acknowledged autonomous work, keeps manual work',t=>{
  const dir=mkdtempSync(join(tmpdir(),'ac-restart-')),file=join(dir,'db');
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const old=new Room(file,{enabled:ids});
  const {owner,receive}=actions(old);
  const keep=owner('post',{text:'@duet keep'});
  owner('team',{members:ids});
  const a=owner('post',{text:'@muse @pickle start'});
  receive('muse');
  old.close();
  const r=new Room(file,{enabled:ids});
  try{
    assert.deepEqual(r.members(),[]);
    for(const id of a.jobs)assert.equal(r.get(id).state,'cancelled');
    assert.equal(r.get(keep.jobs[0]).state,'queued');
  }finally{r.close()}
});
