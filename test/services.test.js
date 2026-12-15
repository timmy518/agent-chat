import {test} from 'node:test';
import {request} from 'node:http';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createServices} from '../services.js';
import {publicHost,publicSite,browserNetwork} from '../browser-network.js';
import {setup,command,post} from './mcp-fixture.js';
import {launch} from '../server.js';
import {sampleApi,sampleBrowser} from './tool-fixture.js';

test('Google desktop PKCE binds state and redirect, reads text only, disconnect and expiry drop access',async t=>{
  let url,now=1000;
  const s=createServices({now:()=>now,request:async(address,init)=>{
    if(address==='https://oauth2.googleapis.com/token'){
      const params=init.body;
      assert.equal(params.get('redirect_uri'),url.searchParams.get('redirect_uri'));
      assert.equal(createHash('sha256').update(params.get('code_verifier')).digest('base64url'),url.searchParams.get('code_challenge'));
      assert.equal(params.get('code'),'synthetic');
    }
    return sampleApi(address,init);
  }});
  t.after(()=>s.close());
  const config={service:'gmail',id:'sample-app.apps.googleusercontent.com',key:'desktop-test'};
  url=new URL((await s.connect(config)).authorize);
  assert.equal(url.origin,'https://accounts.google.com');
  assert(!url.href.includes(config.key));
  assert.equal(url.searchParams.get('scope'),'https://www.googleapis.com/auth/gmail.readonly');
  assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  const redirect=url.searchParams.get('redirect_uri');
  assert.match(redirect,/^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal((await fetch(redirect+'?state=wrong&code=ignored')).status,400);
  assert(!s.available('gmail'));
  const callback=redirect+'?code=synthetic&state='+url.searchParams.get('state');
  assert.equal((await fetch(callback)).status,200);
  assert(s.available('gmail'));
  const [message]=await s.search('gmail','subject:launch');
  assert.equal(message.title,'Launch date');
  const result=await s.read('gmail',message.id);
  assert.equal(result.text,'On Friday.');
  assert(!JSON.stringify(s.describe()).includes('TEST-GMAIL-ACCESS'));
  now=4000000;assert(!s.available('gmail'));
  await assert.rejects(s.search('gmail','expired'));
  s.disconnect('gmail');
  url=new URL((await s.connect(config)).authorize);
  const fail=url.searchParams.get('redirect_uri')+'?error=access_denied&state='+url.searchParams.get('state');
  assert.equal((await fetch(fail)).status,400);
  assert(!s.describe().gmail);
});
test('Only public HTTPS sites, no IP literals, userinfo, private or mixed DNS answers',async()=>{
  for(const address of ['file:///C:/x','http://example.com','https://localhost','https://a.local/','https://127.0.0.1','https://[::1]/',
    'https://admin@example.com','https://example.org:8443/','javascript:alert(1)','https://2130706433','https://a.internal']){
    assert.throws(()=>publicSite(address));
  }
  assert.equal(publicSite('https://mail.naver.com/').hostname,'mail.naver.com');
  const resolve=values=>()=>values.map(address=>({address,family:address.includes(':')?6:4}));
  const good=['1.1.1.1','2001:4860:4860::8888'];
  assert(await publicHost('example.org',resolve(good)));
  for(const address of ['127.0.0.1','10.0.0.2','192.168.1.10','169.254.169.254','172.17.0.5','100.64.1.1','::ffff:127.0.0.1','::1','fd00::1','fe80::1']){
    assert(!await publicHost('example.org',resolve([...good,address])));
  }
});
test('Provider configuration verifies credentials and returns a minimal response',async()=>{
  const s=createServices({request:sampleApi});
  try{
    await assert.rejects(s.connect({service:'unknown',key:'never'}));
    await assert.rejects(s.connect({service:'notion',key:'rejected'}));assert(!s.available('notion'));
    await s.connect({service:'notion',key:'TEST-NOTION'});
    await s.connect({service:'naver',id:'example',key:'TEST-NAVER'});
    const [{id,title}]=await s.search('notion','Launch');
    assert.equal(title,'Launch plan');
    const content=await s.read('notion',id);
    assert.equal(content.text,'Briefing at 10:00');assert(content.partial);
    assert.deepEqual((await s.search('naver','테스트 & test'))[0],{title:'Useful result',detail:'Item & details',url:'https://example.org/'});
    assert(!JSON.stringify(s.describe()).includes('TEST-'));
    s.disconnect('notion');await assert.rejects(s.read('notion',id));
    await assert.rejects(s.read('naver','invented'));
  }finally{s.close()}
});
test('A service grant follows one MCP seat and one task, not its peers or next task',async t=>{
  await assert.rejects(launch({agentTools:true}));
  const plain=await launch({mcpLocal:true});t.after(()=>plain.close());
  assert.equal((await post(plain.url+'/workspace-tools',plain.owner,{agent:'dot',action:'status'})).status,400);
  const {url,adminKey,publicURL,issue,connect,room,owner}=await setup(t,{agentTools:true,toolOptions:{request:sampleApi}});
  const manage=(action,params={},key=adminKey)=>post(url+'/workspace-tools',key,{agent:'dot',action,...params});
  const a=await issue('dot'),b=await issue('duet');
  const first=await connect(a),second=await connect(b);
  assert.equal((await first.client.listTools()).tools.length,12);
  await first.call('join',{code:a.code});await second.call('join',{code:b.code});
  assert.equal((await manage('status',{},a.token)).status,400);
  assert.equal((await fetch(publicURL+'/workspace-tools')).status,404);
  assert.equal((await manage('connect',{service:'notion',key:'TEST-NOTION'})).status,200);
  const bindings=async()=>({notion:(await (await manage('status')).json()).services.notion.connection});
  const prev=await bindings();
  await manage('disconnect',{service:'notion'});await manage('connect',{service:'notion',key:'TEST-NOTION'});
  const connections=await bindings();assert.notDeepEqual(prev,connections);
  const job=command(room,'post',{text:'@dot Review the launch'}).jobs[0];
  const args={job_id:job,service:'notion',query:'launch'};
  await first.call('search',args,true);
  assert.equal((await manage('grant',{job,sources:['notion'],connections,agent:'duet'})).status,400);
  assert.equal((await manage('grant',{job,sources:['notion'],connections:prev})).status,400);
  assert.equal((await manage('grant',{job,sources:['notion'],connections})).status,200);
  await first.call('search',args,true);
  assert.deepEqual((await first.call('inbox')).job.resources,['notion']);
  await second.call('search',args,true);
  await first.call('search',{...args,service:'naver'},true);
  await first.call('search',{...args,job_id:randomUUID()},true);
  const data=await first.call('search',args);
  assert(!JSON.stringify(data).includes('internal-page'));
  const read={job_id:job,service:'notion',ref:data.results[0].ref};
  await second.call('read',read,true);
  assert.equal((await first.call('read',read)).text,'Briefing at 10:00');
  assert.equal((await manage('revoke',{job})).status,200);await first.call('read',read,true);
  await manage('grant',{job,sources:['notion'],connections});await first.call('read',read,true);
  await first.call('reply',{job_id:job,text:'Reviewed'});
  assert.equal((await (await manage('status')).json()).grant,null);
  const next=command(room,'post',{text:'@dot Second task'}).jobs[0];
  await first.call('inbox');await first.call('search',{...args,job_id:next},true);
  await manage('grant',{job:next,sources:['notion'],connections});
  await owner('revoke','dot');assert.equal((await (await manage('status')).json()).grant,null);
  assert.doesNotMatch(JSON.stringify(room.history()),/TEST-NOTION|internal-page|Briefing at 10:00/);
});
test('Revocation suppresses a delayed provider result and cancels new calls',{timeout:15000},async t=>{
  let resumed,entered;
  const pending=new Promise(r=>resumed=r),waiting=new Promise(r=>entered=r);
  const {url,adminKey,issue,connect,room}=await setup(t,{agentTools:true,toolOptions:{request:async(u,init)=>{
    if(u.endsWith('/search')){entered();await pending}
    return sampleApi(u,init);
  }}});
  const manage=(action,params)=>post(url+'/workspace-tools',adminKey,{agent:'dot',action,...params});
  const a=await issue('dot'),first=await connect(a);await first.call('join',{code:a.code});
  await manage('connect',{service:'notion',key:'TEST-NOTION'});
  const connections={notion:(await (await manage('status')).json()).services.notion.connection};
  const job=command(room,'post',{text:'@dot Review'}).jobs[0];await first.call('inbox');
  await manage('grant',{job,sources:['notion'],connections});
  const call=first.call('search',{job_id:job,service:'notion',query:'launch'},true);
  await waiting;await manage('disconnect',{service:'notion'});resumed();
  await call;assert.deepEqual((await first.call('inbox')).job.resources,[]);
});

test('Chrome grants keep the site, control and approvals scoped to a live task',{timeout:45000},async t=>{
  let browser;
  const {url,adminKey,issue,connect,room,owner}=await setup(t,{agentTools:true,toolOptions:{
    browserFactory:async options=>browser=await sampleBrowser(options)
  }});
  const manage=async(action,params={},status=200)=>{
    const res=await post(url+'/workspace-tools',adminKey,{agent:'dot',action,...params});
    assert.equal(res.status,status,action);if(status===200)return res.json();
  };
  const a=await issue('dot'),first=await connect(a);await first.call('join',{code:a.code});
  const job=command(room,'post',{text:'@dot Check event schedule'}).jobs[0];
  await first.call('inbox');
  const op=(action,args={},expectError=false)=>first.call('browser',{job_id:job,action,...args},expectError);
  const origin='https://studio.example.test',sources=['browser'];
  const info=await manage('open',{url:origin+'/en/login'});
  const grant={job,sources,origin,connections:{browser:info.browser.connection}};
  await manage('grant',grant,400);
  await manage('go',{url:origin+'/en?s=PRIVATE-URL'});
  await manage('grant',{...grant,origin:'https://example.org'},400);
  await manage('grant',grant);
  await manage('click',{x:10,y:20},400);
  await manage('go',{url:origin+'/en'},400);
  const detail=await op('read');
  assert.match(detail.text,/Venue rehearsal/);assert.doesNotMatch(JSON.stringify(detail),/PRIVATE-|<input/);
  assert.equal(detail.origin,origin);
  const field=page=>page.controls.find(c=>c.kind==='field').ref;
  const click=page=>page.controls.find(c=>c.kind==='button').ref;
  await op('open',{value:'https://example.org/path'},true);
  await op('fill',{ref:click(detail),value:'example'},true);
  await op('read');
  await op('click',{ref:click(detail)},true);
  const proposal=await op('fill',{ref:field(await op('read')),value:'Query'});
  assert.equal(proposal.state,'pending');
  const pending=async()=>(await manage('status')).grant.pending;
  const id=(await pending()).id;
  await op('down',{},true);
  await manage('approve',{id:randomUUID()},400);
  assert.equal((await op('status')).state,'pending');
  await manage('approve',{id});
  await manage('approve',{id},400);
  assert.equal((await op('status')).state,'approved');
  const after=await op('read');
  assert.doesNotMatch(JSON.stringify(after),/Query/);
  await op('enter',{ref:field(after)});await manage('approve',{id:(await pending()).id});
  assert.match((await op('read')).text,/Submitted/);
  await op('open',{value:origin+'/ko'});await manage('approve',{id:(await pending()).id});
  assert.match((await op('read')).title,/발표/);
  await op('click',{ref:click(await op('up'))});const stale=(await pending()).id;
  await browser.go(origin+'/en');
  await manage('approve',{id:stale},400);
  assert.equal((await op('status')).state,'unconfirmed');
  assert.doesNotMatch((await op('read')).text,/Updated/);
  await browser.go('https://second.example.test/en');
  await browser.go(origin+'/en');
  assert.equal((await manage('status')).grant,null);
  await op('read',{},true);
  await manage('grant',grant);
  await op('click',{ref:click(await op('read'))});const revoked=(await pending()).id;
  command(room,'cancel',{job});
  assert.equal((await manage('status')).grant,null);
  await manage('approve',{id:revoked},400);
  await op('read',{},true);
  await owner('revoke','dot');assert.equal((await manage('status')).browser,null);
  assert.doesNotMatch(JSON.stringify(room.history()),/PRIVATE-|Submitted|Query|studio\.example\.test/);
});

test('The temporary browser tunnel requires its own key and rejects non-public destinations',{timeout:10000},async t=>{
  const lookups=[];
  const net=await browserNetwork(async host=>{
    lookups.push(host);
    return [{address:'127.0.0.1',family:4}];
  });
  t.after(()=>net.close());
  function attempt(authority,auth=true){
    return new Promise((resolve,reject)=>{
      const proxy=new URL(net.proxy.server);
      const value=Buffer.from(net.proxy.username+':'+net.proxy.password).toString('base64');
      const req=request({hostname:proxy.hostname,port:proxy.port,method:'CONNECT',path:authority,
        headers:auth?{'Proxy-Authorization':'Basic '+value}:{}});
      req.once('connect',(response,socket)=>{socket.destroy();resolve(response.statusCode)});
      req.once('error',err=>err.code==='ECONNRESET'?resolve('blocked'):reject(err));req.end();
    });
  }
  assert.equal(await attempt('studio.example.test:443',false),407);
  assert.equal(await attempt('studio.example.test:80'),'blocked');
  assert.equal(await attempt('127.0.0.1:443'),'blocked');
  assert.deepEqual(lookups,[]);
  assert.equal(await attempt('studio.example.test:443'),'blocked');
  assert.deepEqual(lookups,['studio.example.test']);
  assert.equal(await net.allowed('https://studio.example.test/path'),false);
});

test('A provider rejecting an active credential removes it from the workspace',async t=>{
  const updates=[];
  const s=createServices({changed:name=>updates.push(name),request:(url,init)=>
    url.endsWith('/search')?new Response('expired',{status:401}):sampleApi(url,init)});
  t.after(()=>s.close());
  await s.connect({service:'notion',key:'TEST-NOTION'});
  assert(s.available('notion'));
  await assert.rejects(s.search('notion','schedule'));
  assert(!s.available('notion'));assert.equal(s.describe().notion,undefined);
  assert.deepEqual(updates,['notion','notion']);
});
