import agentChatPackage from '../package.json' with {type:'json'};
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServices} from '../services.js';
import {googleScopes,googleServices,googleSearch,googleRead,nativeOps,prepareNative,needsRef,sheetRange} from '../google.js';
import {credentials,discoverOAuth,publicRequest,endpoint,parseRoutes} from '../platform.js';
import {presets,servers,importRoutes} from '../web/platforms.js';

const signal=()=>new AbortController().signal;
const config={id:'studio-demo.apps.googleusercontent.com',key:'test-desktop'};
const app={service:'app_testing',kind:'rest',label:'Public data',url:'https://example.test/v1',auth:'bearer',key:'SAMPLE-SECRET',
  routes:[{name:'change',path:'/records/{id}',method:'PATCH'}]};
const mockReply=async(url,ok=true)=>{
  const addr=new URL(url);
  const callback=new URL(addr.searchParams.get('redirect_uri'));
  assert.equal(callback.hostname,'127.0.0.1');
  assert(+callback.port>=49152&&+callback.port<=65535);
  const res=await fetch(callback.href+'?code=test-code&state='+addr.searchParams.get('state'));
  assert.equal(res.status,ok?200:400);
};
test('Each Google service has separate consent. Read-only tokens cannot write, partial consents fail',async t=>{
  let scope,omit=false;
  const s=createServices({request:async(url,opts)=>{
    if(url==='https://oauth2.googleapis.com/token')return Response.json({access_token:'SAMPLE-TOKEN',scope:omit?'openid':scope,expires_in:3600});
    if(url.endsWith('/userinfo')||url.endsWith('/profile'))return Response.json({email:'team@example.test'});
    throw Error('unexpected request '+url);
  }});
  t.after(()=>s.close());
  for(const service of googleServices){
    for(const write of [false,true]){
      const {authorize}=await s.connect({...config,service,write});
      scope=new URL(authorize).searchParams.get('scope');
      assert.deepEqual(scope.split(' ').filter(v=>!v.endsWith('userinfo.email')),googleScopes(service,write));
      if(!write)assert(scope.split(' ').every(v=>v.endsWith('.readonly')||v.endsWith('userinfo.email')));
      if(service==='sheets')assert(!scope.includes('gmail')&&scope.includes('drive.metadata.readonly'));
      if(service==='gmail'&&write)assert(scope.includes('gmail.compose'));
      await mockReply(authorize);
      assert.equal(s.describe()[service].label,'team@example.test');
      assert.equal(s.catalog(service).total,write?Object.keys(nativeOps[service]).length:0);
      if(!write)assert.throws(()=>s.prepare(service,'create',{title:'No'}));
      s.disconnect(service);
    }
  }
  omit=true;
  await mockReply((await s.connect({...config,service:'sheets',write:true})).authorize,false);
  assert(!s.available('sheets'));
});
test('Every native action prepares a single fixed endpoint. Text and header handling and RAW A1 ranges',()=>{
  for(const [service,ops] of Object.entries(nativeOps))for(const [op,example] of Object.entries(ops)){
    const id=needsRef(service,op)?'result-1':undefined;
    const plan=prepareNative(service,op,example,id);
    assert.match(plan.url,/^https:\/\/(?:[\w.]+\.googleapis\.com|api\.notion\.com)\//);
    assert(['POST','PATCH','PUT'].includes(plan.method));
    assert.throws(()=>prepareNative(service,op,{...example,url:'https://untrusted.test/'},id));
    if(id)assert.throws(()=>prepareNative(service,op,example));
  }
  const mail={to:'person@example.test',subject:'공유 일정',text:'본문'};
  const draft=prepareNative('gmail','draft',mail);
  assert.match(draft.url,/\/drafts$/);
  const raw=Buffer.from(draft.body.message.raw,'base64url').toString();
  assert.match(raw,/^To: person@example.test\r\nSubject: =\?UTF-8\?B\?/);
  assert(raw.includes(Buffer.from(mail.text).toString('base64')));
  for(const field of ['to','subject'])assert.throws(()=>prepareNative('gmail','send',{...mail,[field]:'x\r\nBcc: test@example.test'}));
  for(const bad of ['A1/../../','A:C','A1?fields=x','A1:','B0','A1#B2'])assert.throws(()=>sheetRange(bad));
  const rows={range:"'팀 현황'!A1:B2",values:[['=1+1',42],[false,3]]};
  const update=prepareNative('sheets','update',rows,'result');
  assert.equal(update.method,'PUT');assert.match(update.url,/valueInputOption=RAW/);
  assert.equal(update.body.values[0][0],'=1+1');
  assert.throws(()=>prepareNative('sheets','append',{...rows,values:[[{}]]},'result'));
  assert.throws(()=>prepareNative('calendar','create',{title:'test',start:'2030-01-02T11:00:00Z',end:'2030-01-01T11:00:00Z'}));
});
test('Google search and reads use product filters, typed cells, calendar, contacts, tasks and text export',async()=>{
  const files=async raw=>{
    const u=new URL(raw);
    assert(u.searchParams.get('q').includes("name contains 'it\\'s'"));
    assert(u.searchParams.get('q').includes('trashed = false'));
    return {files:[{id:'test',name:'Demo'}]};
  };
  for(const s of ['sheets','slides','drive','docs'])assert.equal((await googleSearch(s,"it's",files))[0].id,'test');
  const sheet=await googleRead('sheets','test','Plan!B2:C4',async url=>{
    if(url.includes('/values/')){assert(url.includes('Plan!B2%3AC4'));return {values:[['Blue',12]]}}
    return {sheets:[{properties:{title:'Plan'}}]};
  });
  assert.deepEqual(JSON.parse(sheet.text),{tabs:['Plan'],values:[['Blue',12]],range:'Plan!B2:C4'});
  const body={content:[{paragraph:{elements:[{textRun:{content:'Hello'}}]}}]};
  assert.equal((await googleRead('docs','test',null,async()=>({tabs:[{documentTab:{body}}]}))).text,'Hello');
  assert.equal((await googleRead('slides','test',null,async()=>({slides:[{pageElements:[body]}]}))).text,'[1] Hello');
  assert.match((await googleRead('drive','test',null,async(u,text)=>text?'A,B':{mimeType:'application/vnd.google-apps.spreadsheet'})).text,/A,B/);
  const task={id:'a1',title:'Launch',summary:'Launch',notes:'Customer call'};
  for(const s of ['calendar','tasks']){
    assert.equal((await googleSearch(s,'launch',async()=>({items:[task]})))[0].id,'a1');
    assert.match((await googleRead(s,'a1',null,async()=>task)).text,/Launch/);
  }
  const person={resourceName:'people/c1',names:[{displayName:'Alex'}],emailAddresses:[{value:'a@example.test'}]};
  assert.equal((await googleSearch('contacts','Alex',async()=>({results:[{person}]})))[0].id,'c1');
  assert.match((await googleRead('contacts','c1',null,async()=>person)).text,/a@example/);
});
test('All platform templates generate allowed calls. OpenAPI imports routes only and ignores supplied servers and secrets',async t=>{
  const s=createServices({externalRequest:async()=>{throw Error('No network during configuration')}});
  t.after(()=>s.close());
  for(const [name,p] of Object.entries(presets)){
    const service='app_'+name;
    await s.connect({...p,service,kind:'rest',auth:'none'});
    const list=s.catalog(service);
    assert.equal(list.total,p.routes.length);
    for(const {name:op} of list.tools){
      const {tool}=s.catalog(service,0,op);
      const {summary}=s.prepare(service,op,tool.example);
      assert(summary.target.startsWith(tool.method+' '+new URL(p.url).href.replace(/\/$/,'')+'/'));
    }
  }
  for(const p of Object.values(servers))assert(endpoint(p.url));
  const doc={openapi:'3.1.0',servers:[{url:'http://127.0.0.1'}],components:{schemas:{Item:{type:'object',properties:{name:{type:'string',example:'PRIVATE'}}}}},
    paths:{'/v1/items/{id}':{patch:{operationId:'update',requestBody:{content:{'application/json':{schema:{$ref:'#/components/schemas/Item'}}}}}}}};
  const routes=importRoutes(doc);
  assert.equal(routes[0].name,'update');assert.deepEqual(routes[0].example.body,{name:''});
  assert(!JSON.stringify(routes).match(/PRIVATE|127\.0\.0\.1/));
  assert(parseRoutes(routes).has('update'));
  assert.throws(()=>importRoutes({openapi:'2.0'}));
  const bulk={openapi:'3.1.0',paths:Object.fromEntries(Array.from({length:130},(_,i)=>['/records/'+i,{get:{}}]))};
  assert.throws(()=>importRoutes(bulk));
  assert.equal(importRoutes(bulk,'records/129').length,1);
});
test('HTTPS transport refuses unsafe hosts, DNS, headers, route escapes and unapproved request options',async t=>{
  for(const raw of ['http://example.test','https://127.1','https://x:y@example.test/','https://site.test/?access=1','https://site.test/#key',
    'https://[::1]/','https://example.test:9443','https://demo.internal'])assert.throws(()=>endpoint(raw));
  await assert.rejects(publicRequest('https://example.test',{signal:signal()},async()=>[{address:'1.1.1.1',family:4},{address:'127.0.0.1',family:4}]));
  for(const header of ['Host','Cookie','Proxy-Authorization','Content-Type','X\r\nKey','Connection'])assert.throws(()=>credentials({auth:'header',header,key:'no-headers'}));
  assert.throws(()=>credentials({auth:'bearer',key:'12345\r\nx'}));
  assert.equal(credentials({auth:'basic',id:'alice',key:'secret'}).Authorization,'Basic '+Buffer.from('alice:secret').toString('base64'));
  for(const path of ['//example.test','/../test','/%2e%2e/path','/bad?key=1','/no#id','/x\\test'])assert.throws(()=>parseRoutes([{name:'test',path,method:'GET'}]));
  const s=createServices({externalRequest:async()=>{throw Error('unreachable')}});t.after(()=>s.close());
  await s.connect(app);
  for(const id of ['..','.','a/b','//bad','x?y','x#y','%252f'])assert.throws(()=>s.prepare(app.service,'change',{path:{id}}));
  for(const k of ['url','method','headers','auth'])assert.throws(()=>s.prepare(app.service,'change',{path:{id:'ok'},[k]:'bad'}));
  assert.throws(()=>s.prepare(app.service,'missing',{}));
});
test('Remote MCP discovers paginated tools over JSON and SSE, filters credential echoes and matches call ids',async t=>{
  let called=0;
  const s=createServices({externalRequest:async(url,{headers,body,redirect})=>{
    assert.equal(url,'https://example.test/v1');assert.equal(redirect,'error');
    assert.equal(headers.Authorization,'Bearer SAMPLE-SECRET');
    const {id,method,params}=JSON.parse(body);
    const reply=result=>({jsonrpc:'2.0',id,result});
    if(method==='initialize')assert.equal(params.clientInfo.version,agentChatPackage.version);
    if(method==='initialize')return Response.json(reply({protocolVersion:'2025-06-18',capabilities:{tools:{}}}),{headers:{'Mcp-Session-Id':'session-abc'}});
    assert.equal(headers['Mcp-Session-Id'],'session-abc');
    assert.equal(headers['MCP-Protocol-Version'],'2025-06-18');
    if(method==='notifications/initialized')return new Response(null,{status:202});
    if(method==='tools/list'){
      if(params.cursor)return Response.json(reply({tools:[{name:'second',inputSchema:{type:'object'}}]}));
      return Response.json(reply({tools:[{name:'find',description:'SAMPLE-SECRET',inputSchema:{type:'object'}}],nextCursor:'more'}));
    }
    assert.equal(method,'tools/call');assert.equal(params.name,'find');called++;
    const msg=reply({content:[{type:'text',text:'ok SAMPLE-SECRET session-abc'}]});
    return new Response('event: message\r\ndata: {"id":"wrong"}\r\n\r\ndata: '+JSON.stringify(msg)+'\n\n',{headers:{'Content-Type':'text/event-stream; charset=utf-8'}});
  }});
  t.after(()=>s.close());await s.connect({...app,kind:'mcp'});
  const catalog=s.catalog(app.service);assert.equal(catalog.total,2);assert.equal(called,0);
  assert(!JSON.stringify(catalog).includes('SAMPLE-SECRET'));
  const plan=s.prepare(app.service,'find',{term:'hello'});
  assert.equal(called,0);const result=await plan.run(signal());
  assert.equal(called,1);assert.equal(result.text,'ok [redacted] [redacted]');
  assert.throws(()=>s.prepare(app.service,'unknown',{}));
});
test('Optional OAuth discovery checks issuer. One explicit registration binds the PKCE callback and token to this service',async t=>{
  const issuer='https://login.example.test',resource=app.url;
  let issued=0,callback,challenge;
  const request=async(url,opts)=>{
    if(url.includes('oauth-protected-resource'))return Response.json({authorization_servers:[issuer],resource});
    if(url.includes('oauth-authorization-server'))return Response.json({issuer,authorization_endpoint:issuer+'/auth',
      token_endpoint:issuer+'/token',registration_endpoint:issuer+'/register',code_challenge_methods_supported:['S256']});
    if(url.endsWith('/register')){
      issued++;const body=JSON.parse(opts.body);callback=body.redirect_uris[0];
      assert.equal(body.token_endpoint_auth_method,'none');return Response.json({client_id:'test-app'});
    }
    if(url.endsWith('/token')){
      const body=opts.body;
      assert.equal(body.get('client_id'),'test-app');assert.equal(body.get('redirect_uri'),callback);
      assert.equal(body.get('resource'),resource);
      assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'),challenge);
      return Response.json({access_token:'OAUTH-TEST-TOKEN',token_type:'Bearer',expires_in:300});
    }
    const {id,method}=JSON.parse(opts.body);
    assert.equal(opts.headers.Authorization,'Bearer OAUTH-TEST-TOKEN');
    if(!id)return new Response(null,{status:202});
    return Response.json({jsonrpc:'2.0',id,result:method==='initialize'?{protocolVersion:'2025-11-25',capabilities:{tools:{}}}:
      {tools:[{name:'get',inputSchema:{type:'object'}}]}});
  };
  const s=createServices({externalRequest:request});t.after(()=>s.close());
  const metadata=await s.discover(resource);assert.equal(issued,0);
  const oauth={...metadata,scope:'',metadata,register:true,resource:true};
  const args={...app,key:'',auth:'oauth',kind:'mcp',oauth};
  await assert.rejects(s.connect({...args,oauth:{...oauth,token:issuer+'/wrong'}}));assert.equal(issued,0);
  const {authorize}=await s.connect(args);assert.equal(issued,1);
  challenge=new URL(authorize).searchParams.get('code_challenge');
  await mockReply(authorize);assert(s.available(app.service));
  assert(!JSON.stringify(s.describe()).includes('OAUTH-TEST-TOKEN'));
  await assert.rejects(discoverOAuth(resource,async(u,o)=>u.includes('authorization-server')?
    Response.json({issuer:'https://wrong.test'}):request(u,o)));
});
