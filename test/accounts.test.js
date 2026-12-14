import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Room,parseMention,roster} from '../core.js';
import {serviceOf,resolveName} from '../web/accounts.js';
import {profilePlan} from '../profiles.js';
import {launch} from '../server.js';

const command=(room,actor,op,values={})=>room.command(actor,{op,id:randomUUID(),...values});
const services=['muse','pickle','duet'];
test('numbered mentions, legacy IDs, blocked providers, no accidental broadcast',()=>{
  assert.deepEqual(parseMention('@뮤즈 @뮤즈1 @MUSE2, @피클1 @피클2 @Claude Duet1 @클로드 듀엣2 확인').targets,Object.keys(roster));
  assert.deepEqual(parseMention('@듀엣 @듀엣2 @duet1 @클로드듀엣2 test').targets,['duet','duet2']);
  assert.equal(resolveName('muse1'),'muse');
  for(const bad of ['muse01','muse0','뮤즈3','뮤즈1x','muse-1','click','keyring','클릭','키링','__proto__','constructor','duet1@z']){
    assert.throws(()=>parseMention('@'+bad+' 확인'));
  }
  for(const id of ['keyring','click','muse1','pickle100','duet2/../','toString',true,{}]){
    assert(!serviceOf(id));assert.throws(()=>new Room(':memory:',{enabled:[id]}));
  }
});
test('room-scoped directory is durable, idempotent, owner-only and shared live',t=>{
  const dir=mkdtempSync(join(tmpdir(),'ar-directory-')),file=join(dir,'manual.sqlite');
  const clean=new Room();
  let r=new Room(file);
  t.after(()=>{r.close();clean.close();rmSync(dir,{recursive:true,force:true,maxRetries:5})});
  for(const service of services){
    const add={id:randomUUID(),op:'addAccount',service};
    assert.throws(()=>r.command('pickle',add));
    assert.equal(r.command('user',add).account,service+'3');
    assert.equal(r.command('user',add).account,service+'3');
    assert(!r.has(service+'4')&&!clean.has(service+'3'));
    assert(r.has(service+'3'));
  }
  for(const service of ['click','keyring','user','prototype',{},['muse']])assert.throws(()=>command(r,'user','addAccount',{service}));
  const before=r.roster;
  r.close();r=new Room(file);
  assert.deepEqual(r.roster,before);
  assert.equal(command(r,'user','addAccount',{service:'pickle'}).account,'pickle4');
  const result=command(r,'user','post',{text:'@피클3 @피클4 확인'});
  assert.deepEqual(result.jobs.map(id=>r.get(id).target),['pickle3','pickle4']);
});
test('six independent overlapping probes, no swaps, no self-handoff, one slow account does not block its peer',t=>{
  const ids=Object.keys(roster);
  const room=new Room(':memory:',{enabled:ids});
  t.after(()=>room.close());
  const as=(actor,op,values)=>command(room,actor,op,values);
  assert.throws(()=>as('muse','probe',{to:['muse']}));
  assert.throws(()=>as('user','probe',{to:['pickle','click']}));
  assert.throws(()=>as('user','probe',{to:['pickle','pickle']}));
  const result=as('user','probe',{to:ids});
  const frames=ids.map(id=>room.offer(id));
  const answers=frames.map(({prompt})=>{
    const [,a,b]=prompt.match(/(\d+) \+ (\d+)/);
    return prompt.match(/AC-[A-Z0-9-]+/)[0]+' '+(+a + +b);
  });
  assert.equal(new Set(answers).size,6);
  assert.deepEqual(frames.map(f=>f.job),result.jobs);
  for(const [i,id] of ids.entries()){
    const f=frames[i],peer=ids[i^1];
    assert(f.probe);assert(!f.expected);
    assert.throws(()=>as(peer,'ack',f));
    as(id,'ack',f);
    assert.throws(()=>as(id,'finish',{...f,text:answers[i^1]}));
    assert.throws(()=>as(id,'finish',{...f,text:answers[i],to:[peer],prompt:'extra'}));
    assert.throws(()=>as(peer,'finish',{...f,text:answers[i]}));
    assert.equal(room.get(f.job).state,'working');
  }
  as('user','post',{text:'@피클1 @피클2 두 번째 요청'});
  for(const [i,id] of ids.entries())if(id!=='pickle')as(id,'finish',{...frames[i],text:answers[i]});
  assert.equal(room.offer('pickle'),undefined);
  assert.equal(room.offer('pickle2').prompt,'두 번째 요청');
  assert.equal(room.history().filter(e=>e.type==='result'&&e.probe).length,5);
});
test('three concurrent bidirectional peer pairs, with approvals, selective sharing and identical command ids',t=>{
  const ids=Object.keys(roster),r=new Room(':memory:',{enabled:ids});
  t.after(()=>r.close());
  const id=randomUUID();
  for(const a of ids){
    const b=ids[ids.indexOf(a)^1];
    const p=command(r,a,'post',{to:[b],text:a+' 요청',id,sender:b});
    assert.equal(r.get(p.jobs[0]).sender,a);
    assert.equal(r.offer(b),undefined);
    assert.throws(()=>command(r,b,'approve',{job:p.jobs[0]}));
  }
  for(const j of r.all('SELECT * FROM jobs'))command(r,'user','approve',{job:j.id});
  const frames=ids.map(a=>r.offer(a));
  for(const [i,a] of ids.entries()){
    const f=frames[i];
    assert.equal(f.from,ids[i^1]);command(r,a,'ack',f);
    assert.throws(()=>command(r,a,'finish',{...f,text:'own',to:[a],prompt:'own'}));
    command(r,a,'finish',{...f,text:a+' private',share:a+' shared',id:randomUUID()});
  }
  for(const [i,a] of ids.entries()){
    const ret=r.returns(a);
    assert.equal(ret.length,1);assert.equal(ret[0].sender,ids[i^1]);
    assert.equal(ret[0].text,ids[i^1]+' shared');
    assert(!JSON.stringify(ret).includes('private'));
    assert.equal(r.returns(a,0,ret[0].assignedSeq).length,0);
  }
});
test('Windows launch plans keep each account and room apart and accept no caller URL',async t=>{
  const room=randomUUID(),base=tmpdir();
  const plans=['muse','muse2','duet','duet2'].map(id=>profilePlan(base,room,id));
  assert.equal(new Set(plans.map(p=>p.dir)).size,4);
  assert.equal(plans[0].dir,join(base,'AgentChat','Profiles','Chrome',room,'muse'));
  assert.notEqual(profilePlan(base,randomUUID(),'muse').dir,plans[0].dir);
  assert.deepEqual(plans[0],profilePlan(base,room,'muse'));
  assert(plans.every(p=>p.args[0]==='--user-data-dir='+p.dir));
  assert.throws(()=>profilePlan(base,room,'pickle'));
  assert.throws(()=>profilePlan(base,room,'muse/../duet'));
  const invoked=[];
  const app=await launch({enabled:['muse'],profileLauncher:(room,actor)=>invoked.push(profilePlan(base,room,actor).site)});
  t.after(()=>app.close());
  const open=async(agent,key=app.owner)=>(await fetch(app.url+'/profile',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify({agent,url:'https://example.invalid'})})).status;
  assert.equal(await open('muse',app.keys.muse),400);
  assert.equal(await open('muse2'),200);assert.equal(await open('duet2'),200);
  assert.equal(await open('muse3'),400);assert.equal(await open('click'),400);
  assert.deepEqual(invoked,['https://muse.ai/','https://claude.ai/duet']);
});

test('owner chat selection cannot leak history, override mentions or join an unknown thread',t=>{
  const room=new Room(':memory:',{enabled:['muse','pickle','pickle2'],limit:2});
  t.after(()=>room.close());
  const start=command(room,'user','post',{recipients:['pickle','pickle2','pickle'],text:'private first text'});
  assert.equal(start.jobs.length,2);
  const follow=command(room,'user','post',{conversation:start.root,recipients:['pickle'],text:'@muse share just this'});
  assert.notEqual(start.root,follow.root);
  const shown=room.history().find(e=>e.root===follow.root&&e.type==='post');
  assert.equal(shown.conversation,start.root);
  const offer=room.offer('muse');
  assert.equal(offer.prompt,'share just this');
  assert(!('conversation' in offer));
  assert(!JSON.stringify(offer).includes('private first text'));
  const count=room.history().length;
  for(const conversation of [follow.root,randomUUID(),null,{},'']){
    assert.throws(()=>command(room,'user','post',{conversation,text:'bad thread'}));
  }
  assert.throws(()=>command(room,'pickle','post',{text:'invalid owner field',to:['muse'],conversation:start.root}));
  assert.throws(()=>command(room,'pickle','post',{text:'invalid selection',to:['muse'],recipients:['pickle2']}));
  assert.throws(()=>command(room,'user','post',{text:'bad recipient',recipients:['muse99']}));
  assert.equal(room.history().length,count);
  const note=command(room,'user','post',{text:'no recipients',recipients:[],conversation:start.root});
  assert.deepEqual(note.jobs,[]);
});
