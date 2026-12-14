import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Room,roster,parseMention} from '../core.js';

const ids=Object.keys(roster);
function fixture(t,options={}){
  let now=1700000000000;
  const room=new Room(':memory:',{now:()=>now,mode:'demo',...options});
  t.after(()=>room.close());
  const act=(actor,op,data={})=>room.command(actor,{id:randomUUID(),op,...data});
  const user=(op,data)=>act('user',op,data);
  const post=text=>user('post',{text});
  const ack=id=>{const d=room.offer(id);act(id,'ack',d);return d};
  const advance=ms=>{now+=ms;room.tick()};
  return {room,act,user,post,ack,advance};
}
test('leading aliases only, no embedded mentions, no repeated targets',()=>{
  assert.deepEqual(parseMention('@뮤즈, @MUSE @듀엣 확인'),{targets:['muse','duet'],text:'확인'});
  for(const s of ['문서에 @키링','a@pickle.com','> @뮤즈','`@클릭`'])assert.deepEqual(parseMention(s).targets,[]);
  assert.deepEqual(parseMention('@Claude Duet @클로드 듀엣 확인').targets,['duet']);
  assert.throws(()=>parseMention('@everyone do it'));
});
test('all twenty directed calls, selected context only, parent conserved',t=>{
  const {room,act,post,ack}=fixture(t);
  let count=0;
  for(const a of ids)for(const b of ids)if(a!==b){
    const root=post('@'+a+' private');
    const initial=ack(a);
    act(a,'progress',{...initial,text:'초안'});
    const x=act(a,'finish',{...initial,text:'secret @muse',to:[b],prompt:'public'});
    const child=ack(b);
    assert.equal(child.job,x.jobs[0]);
    assert.equal(child.root,root.root);assert.equal(child.parent,initial.job);
    assert.equal(child.from,a);assert.equal(child.recipient,b);assert.equal(child.prompt,'public');
    assert(!JSON.stringify(child).match(/secret|private|초안/));
    act(b,'finish',{...child,text:'@뮤즈 incidental'});
    count++;
  }
  assert.equal(count,20);
  assert.equal(room.one('SELECT count(*) n FROM jobs').n,40);
});
test('one writer per agent, two parallel recipients, sequential queued delivery',t=>{
  const {room,act,post,ack}=fixture(t);
  post('@뮤즈 @키링 A');const later=post('@뮤즈 B');
  const first=ack('muse');assert.equal(room.offer('muse'),undefined);
  assert.equal(ack('keyring').prompt,'A');
  act('muse','finish',{...first,text:'done'});
  assert.equal(ack('muse').job,later.jobs[0]);
});
test('idempotent messages, duplicate result and transaction rollback',t=>{
  const {room,ack}=fixture(t);
  const cmd={op:'post',text:'@피클 첫 호출',id:randomUUID()};
  const root=room.command('user',cmd);
  assert.deepEqual(room.command('user',cmd),root);
  assert.throws(()=>room.command('user',{...cmd,text:'altered'}));
  const d=ack('pickle');
  const finish={op:'finish',id:randomUUID(),...d,text:'답',prompt:'요약',to:['pickle']};
  assert.throws(()=>room.command('pickle',finish));
  assert.equal(room.get(d.job).state,'working');
  assert.equal(room.history().filter(e=>e.type==='result').length,0);
  finish.to=['duet'];
  const result=room.command('pickle',finish);
  assert.deepEqual(room.command('pickle',finish),result);
  assert.equal(room.history().filter(e=>e.type==='result').length,1);
  assert.equal(room.history().length,room.history().at(-1).seq);
});
test('budget is shared across all branches, final text survives a blocked follow-up',t=>{
  const {room,act,post,ack}=fixture(t,{limit:3});
  post('@뮤즈 @클릭 A');
  act('muse','finish',{...ack('muse'),text:'A',to:['keyring'],prompt:'B'});
  const last=act('click','finish',{...ack('click'),text:'B',to:['duet'],prompt:'C'});
  assert.deepEqual(last.jobs,[]);
  assert.equal(room.history().at(-1).type,'blocked');
  assert.equal(room.history().filter(e=>e.type==='result').length,2);
});
test('3 attempts, stale receipts refused, no retry after receipt',t=>{
  const {room,act,post,advance,ack}=fixture(t);
  const [job]=post('@키링 A').jobs;
  const first=room.offer('keyring');advance(3001);
  const second=room.offer('keyring');assert.equal(second.job,job);
  assert.throws(()=>act('keyring','ack',first));
  advance(3001);room.offer('keyring');advance(3001);
  assert.equal(room.get(job).state,'expired');
  post('@키링 B');const d=ack('keyring');advance(600001);
  assert.equal(room.get(d.job).state,'uncertain');
  assert.throws(()=>act('keyring','finish',{...d,text:'late'}));
  post('@키링 C');assert.equal(room.offer('keyring'),undefined);
});
test('ordinary agent cannot approve, spoof a sender, stop, or complete another job',t=>{
  const {room,act,user,ack}=fixture(t);
  const a=act('muse','post',{text:'도움',to:['duet'],sender:'user'});
  const job=a.jobs[0];
  assert.equal(room.get(job).sender,'muse');
  assert.equal(room.offer('duet'),undefined);
  assert.throws(()=>act('muse','approve',{job}));
  user('approve',{job});const d=ack('duet');
  assert.throws(()=>act('pickle','finish',{...d,text:'false'}));
  assert.throws(()=>act('duet','stop'));
  assert.equal(user('stop').cancelled,1);
  assert.throws(()=>act('duet','finish',{...d,text:'late',to:['click'],prompt:'test'}));
  assert.equal(room.get(job).state,'cancelled');
});
test('manual reply cannot hand off until a separate approval',t=>{
  const {room,user,post}=fixture(t,{mode:'manual'});
  const job=post('@뮤즈 A').jobs[0];
  user('take',{job});
  const next=user('finish',{job,text:'X',to:['duet'],prompt:'Y'}).jobs[0];
  assert.equal(room.get(next).state,'review');
  assert.throws(()=>user('take',{job:next}));
  user('approve',{job:next});
  user('take',{job:next});
  assert.equal(room.get(next).state,'working');
});
test('revocable single-job tickets, no token in log, time limits',t=>{
  const {room,user,post,advance}=fixture(t,{mode:'manual'});
  const [a,b]=post('@뮤즈 @피클 호출').jobs;
  const t1=room.issue(a),t2=room.issue(b);
  assert.equal(room.ticket(t1).id,a);assert(!JSON.stringify(room.history()).includes(t1));
  user('cancel',{job:a});assert.throws(()=>room.ticket(t1));assert.equal(room.ticket(t2).id,b);
  advance(900000);assert.throws(()=>room.ticket(t2));
  assert.equal(room.get(b).state,'uncertain');
});
test('restart preserves sequence and dedup, unacknowledged work may retry, consumed work cannot',t=>{
  const dir=mkdtempSync(join(tmpdir(),'room-')),db=join(dir,'room.sqlite');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  let room=new Room(db,{mode:'demo'});
  const post={op:'post',id:randomUUID(),text:'@피클 @뮤즈 A'};
  const root=room.command('user',post);
  const d=room.offer('muse');room.command('muse',{id:randomUUID(),op:'ack',...d});
  room.offer('pickle');const seq=room.history().at(-1).seq;
  room.close();room=new Room(db,{mode:'demo'});
  try{
    assert.equal(room.history(seq)[0].seq,seq+1);
    assert.deepEqual(room.command('user',post),root);
    assert.equal(room.offer('pickle').attempt,2);
    assert.equal(room.get(d.job).state,'uncertain');
    assert.equal(room.offer('muse'),undefined);
  }finally{room.close()}
});
