import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,command,post} from './mcp-fixture.js';
import {sampleApi} from './tool-fixture.js';

const app={service:'app_demo',kind:'rest',label:'Public data',url:'https://example.test/v1',auth:'bearer',key:'SAMPLE-SECRET',
  routes:[{name:'change',path:'/records/{id}',method:'PATCH'}]};
async function fixture(t,toolOptions){
  const {url,adminKey,room,issue,connect}=await setup(t,{agentTools:true,toolOptions});
  const manage=async(action,p={},expected=200)=>{
    const r=await post(url+'/workspace-tools',adminKey,{action,agent:'dot',...p});
    assert.equal(r.status,expected,action);return r.json();
  };
  const clients=[];
  for(const agent of ['dot','duet']){
    const seat=await issue(agent),{call}=await connect(seat);await call('join',{code:seat.code});clients.push(call);
  }
  const job=command(room,'post',{text:'@dot Check and update'}).jobs[0];
  const grant=async sources=>{
    const {services}=await manage('status');
    const connections=Object.fromEntries(sources.map(id=>[id,services[id].connection]));
    return manage('grant',{sources,job,connections});
  };
  return {room,job,manage,grant,call:clients[0],other:clients[1]};
}
test('A grant with six sources is task-bound. Approve once, deny, external failure, retries and completion',async t=>{
  let calls=0,reject=false;
  const {room,job,manage,grant,call,other}=await fixture(t,{request:sampleApi,externalRequest:async(url,options)=>{
    calls++;
    assert.equal(url,'https://example.test/v1/records/abc?filter=A%26B');
    assert.equal(options.method,'PATCH');assert.equal(options.headers.Authorization,'Bearer SAMPLE-SECRET');
    assert.deepEqual(JSON.parse(options.body),{note:'Private note'});
    if(reject)return new Response('PRIVATE FAILURE',{status:503});
    return Response.json({note:'PRIVATE REPLY',key:'SAMPLE-SECRET',password:'DO NOT SHARE'});
  }});
  const sources=['notion'];
  await manage('connect',{service:'notion',key:'TEST-NOTION'});
  for(let i=0;i<5;i++){
    const service=i===0?app.service:'app_demo'+i;sources.push(service);await manage('connect',{...app,service});
  }
  await grant(sources);
  const key={service:app.service,job_id:job},request_id=randomUUID();
  const params={...key,request_id,operation:'change',input:{path:{id:'abc'},query:{filter:'A&B'},body:{note:'Private note'}}};
  await call('propose',params,true);assert.deepEqual((await call('inbox')).job.resources,sources);
  await other('catalog',key,true);await other('propose',params,true);
  const list=await call('catalog',key);assert.equal(list.tools[0].name,'change');
  await call('propose',{...params,operation:'invalid'},true);
  const receipt=await call('propose',params);assert.equal(receipt.state,'pending');
  assert.equal((await call('propose',params)).state,'pending');
  await call('propose',{...params,input:{...params.input,body:{note:'Different'}}},true);
  const {grant:g}=await manage('status');
  assert.equal(g.pending.args.body.note,'Private note');assert(!JSON.stringify(g).includes(app.key));
  await manage('approve',{id:request_id},400);assert.equal(calls,0);
  await manage('deny',{id:g.pending.id});
  await manage('approve',{id:g.pending.id},400);
  assert.equal((await call('result',{...key,request_id})).state,'denied');assert.equal(calls,0);
  const next=randomUUID(),ticket={...key,request_id:next};
  await call('propose',{...params,request_id:next});
  const id=(await manage('status')).grant.pending.id;
  await manage('approve',{id});await manage('approve',{id},400);
  const result=await call('result',ticket);
  assert.equal(result.state,'approved');assert.match(result.result.text,/PRIVATE REPLY/);
  assert.doesNotMatch(result.result.text,/SAMPLE-SECRET|DO NOT SHARE/);
  await other('result',ticket,true);
  await call('result',{...ticket,service:'app_demo2'},true);
  assert.equal((await call('propose',{...params,request_id:next})).state,'approved');assert.equal(calls,1);
  reject=true;const last=randomUUID();await call('propose',{...params,request_id:last});
  const plan=(await manage('status')).grant.pending;await manage('approve',{id:plan.id},400);
  assert.equal((await call('result',{...key,request_id:last})).state,'unconfirmed');
  assert.equal(calls,2);await manage('approve',{id:plan.id},400);
  const unfinished=randomUUID();await call('propose',{...params,request_id:unfinished});
  const stale=(await manage('status')).grant.pending;
  await call('reply',{job_id:job,text:'Finished'});
  await manage('approve',{id:stale.id},400);await call('result',ticket,true);
  assert.equal(calls,2);assert.doesNotMatch(JSON.stringify(room.history()),/Private note|PRIVATE|SAMPLE-SECRET/);
});
test('Notion references and approved mutations require the right search, write grant and connection',async t=>{
  const writes=[];
  const {job,manage,grant,call}=await fixture(t,{request:async(url,init)=>{
    if(init.method==='PATCH'){writes.push({url,init});return Response.json({object:'list'})}
    return sampleApi(url,init);
  }});
  const key={job_id:job,service:'notion'};
  const proposal={...key,request_id:randomUUID(),operation:'append',input:{text:'Review text'}};
  await manage('connect',{service:'notion',key:'TEST-NOTION'});await grant(['notion']);await call('inbox');
  const find=async()=>(await call('search',{...key,query:'launch'})).results[0].ref;
  const ref=await find();await call('propose',{...proposal,ref},true);
  await manage('disconnect',{service:'notion'});await manage('connect',{service:'notion',key:'TEST-NOTION',write:true});
  await grant(['notion']);await call('propose',{...proposal,ref},true);
  await call('propose',{...proposal,ref:await find()});
  const before=(await manage('status')).grant.pending;
  assert.match(before.title,/Launch plan/);assert.equal(writes.length,0);
  await manage('revoke',{job});await manage('approve',{id:before.id},400);assert.equal(writes.length,0);
  await grant(['notion']);await call('propose',{...proposal,request_id:randomUUID(),ref:await find()});
  await manage('approve',{id:(await manage('status')).grant.pending.id});
  assert.equal(writes.length,1);
  assert.equal(writes[0].url,'https://api.notion.com/v1/blocks/internal-page/children');
  assert.equal(JSON.parse(writes[0].init.body).children[0].paragraph.rich_text[0].text.content,'Review text');
});
test('Disconnect while executing an approved call aborts the request and suppresses a late response',async t=>{
  let enter,release,stopped;
  const started=new Promise(r=>enter=r),wait=new Promise(r=>release=r);
  const {job,manage,grant,call}=await fixture(t,{externalRequest:async(_,options)=>{
    enter();await wait;stopped=options.signal.aborted;return Response.json({private:'delayed'});
  }});
  await manage('connect',app);await grant([app.service]);await call('inbox');
  const key={job_id:job,service:app.service,request_id:randomUUID()};
  await call('propose',{...key,operation:'change',input:{path:{id:'abc'},body:{note:'New'}}});
  const id=(await manage('status')).grant.pending.id;
  const running=manage('approve',{id},400);
  await started;
  assert.equal((await call('result',key)).state,'running');
  await manage('approve',{id},400);
  await manage('disconnect',{service:app.service});release();
  await running;assert(stopped);await call('result',key,true);
});

test('Google draft and send are distinct. Only the approved Gmail recipient reaches the provider',async t=>{
  let scope;const sent=[];
  const {job,manage,grant,call,room}=await fixture(t,{request:async(url,init)=>{
    if(url.endsWith('/token'))return Response.json({access_token:'GMAIL-TEST-ACCESS',scope,expires_in:3600});
    if(url.endsWith('/profile'))return Response.json({emailAddress:'from@example.test'});
    const draft=url.endsWith('/drafts');
    assert(draft||url.endsWith('/messages/send'));
    assert.equal(init.headers.Authorization,'Bearer GMAIL-TEST-ACCESS');
    const data=JSON.parse(init.body),mail=Buffer.from(draft?data.message.raw:data.raw,'base64url').toString();
    sent.push({draft,mail});return Response.json({id:'msg-1'});
  }});
  const {authorize}=await manage('connect',{service:'gmail',id:'test-app.apps.googleusercontent.com',write:true});
  const u=new URL(authorize);scope=u.searchParams.get('scope');
  assert(scope.includes('gmail.compose'));
  assert.equal((await fetch(u.searchParams.get('redirect_uri')+'?code=demo&state='+u.searchParams.get('state'))).status,200);
  await grant(['gmail']);await call('inbox');
  const key={job_id:job,service:'gmail'};
  const input={to:'reader@example.test',subject:'Review',text:'Synthetic message'};
  for(const [operation,decision] of [['send','deny'],['draft','approve'],['send','approve']]){
    const request_id=randomUUID(),count=sent.length;
    await call('propose',{...key,operation,input,request_id});
    const p=(await manage('status')).grant.pending;
    assert.equal(p.operation,operation);assert.deepEqual(p.args,input);assert.equal(sent.length,count);
    await manage(decision,{id:p.id});
    const result=await call('result',{...key,request_id});
    assert.equal(result.state,decision==='deny'?'denied':'approved');
    assert.equal(sent.length,count+(decision==='approve'?1:0));
  }
  assert.deepEqual(sent.map(r=>r.draft),[true,false]);
  for(const r of sent)assert.match(r.mail,/^To: reader@example\.test\r\n/);
  assert.doesNotMatch(JSON.stringify(room.history()),/example\.test|Synthetic message|GMAIL-TEST-ACCESS/);
});
test('Created sheet references stay local to the grant and allow a subsequent approved append',async t=>{
  let scope,actions=0;
  const {job,manage,grant,call}=await fixture(t,{request:async(url,init)=>{
    if(url.endsWith('/token'))return Response.json({access_token:'SHEETS-TEST-ACCESS',scope,expires_in:3600});
    if(url.endsWith('/userinfo'))return Response.json({email:'sheets@example.test'});
    assert.equal(init.method,'POST');actions++;
    if(url.endsWith('/spreadsheets'))return Response.json({spreadsheetId:'file-private'});
    assert.match(url,/file-private\/values\/A1%3AB1:append\?valueInputOption=RAW/);
    return Response.json({updates:{updatedRange:'Sheet1!A1:B1'}});
  }});
  const {authorize}=await manage('connect',{service:'sheets',id:'test-app.apps.googleusercontent.com',write:true});
  const u=new URL(authorize);scope=u.searchParams.get('scope');
  assert.equal((await fetch(u.searchParams.get('redirect_uri')+'?code=demo&state='+u.searchParams.get('state'))).status,200);
  await grant(['sheets']);await call('inbox');
  const key={job_id:job,service:'sheets'};
  async function apply(operation,input,ref){
    const request_id=randomUUID();
    await call('propose',{...key,request_id,operation,input,ref});
    const {grant:g}=await manage('status');await manage('approve',{id:g.pending.id});
    return (await call('result',{...key,request_id})).result;
  }
  const created=await apply('create',{title:'Demo sheet'});
  assert.doesNotMatch(JSON.stringify(created),/file-private/);
  const input={range:'A1:B1',values:[['Order',12]]},ref=created.created.ref;
  const result=await apply('append',input,ref);assert.equal(result.range,'Sheet1!A1:B1');
  await grant(['sheets']);
  await call('propose',{...key,request_id:randomUUID(),operation:'append',ref,input},true);
  assert.equal(actions,2);
});
