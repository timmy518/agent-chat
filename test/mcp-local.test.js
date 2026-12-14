import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import WebSocket from 'ws';
import {launch} from '../server.js';
import {setup,post} from './mcp-fixture.js';

const cmd=(room,op,args)=>room.command('user',{id:randomUUID(),op,...args});
const grant=(app,agent,action='issue-local',token=app.owner)=>fetch(app.url+'/mcp-seats',{
  method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
  body:JSON.stringify({agent,action})
});
async function issue(app,agent){
  const response=await grant(app,agent);
  assert.equal(response.status,200);
  const invite=await response.json();
  assert.deepEqual(Object.keys(invite).sort(),['agent','code','expires']);
  assert.match(invite.code,/^AC-JOIN-[\w-]{43}$/);
  return invite.code;
}
async function connect(t,app){
  const client=new Client({name:'local-test',version:'1'});
  const transport=new StdioClientTransport({command:process.execPath,
    args:[fileURLToPath(new URL('../mcp-stdio.js',import.meta.url)),new URL(app.url).port],stderr:'pipe'});
  let errors='';
  transport.stderr.on('data',c=>errors+=c);
  t.after(async()=>{await client.close();assert(!errors.includes('AC-JOIN-'))});
  await client.connect(transport);
  const call=async(name,args={},fail=false,signal=undefined)=>{
    const result=await client.callTool({name:'agentchat_'+name,arguments:args},undefined,{timeout:4000,signal});
    assert.equal(!!result.isError,fail,name);
    return result.structuredContent;
  };
  return {client,call};
}
async function denied(url,options={}){
  await new Promise((resolve,reject)=>{
    const ws=new WebSocket(url.replace('http:','ws:')+'/mcp-stdio',{handshakeTimeout:1500,...options});
    ws.once('open',()=>{ws.terminate();reject(Error('Unexpected local stdio bridge'))});
    ws.once('error',resolve);
  });
}
test('Local mode has no HTTP MCP or browser access and requires explicit opt-in',async t=>{
  await assert.rejects(launch({mode:'demo',mcpLocal:true}));
  const plain=await launch();t.after(()=>plain.close());
  assert(!plain.room.has('mcp'));
  assert.throws(()=>cmd(plain.room,'addAccount',{service:'mcp'}));
  await denied(plain.url);
  assert.equal((await grant(plain,'muse')).status,400);
  const app=await launch({mcpLocal:true});t.after(()=>app.close());
  await denied(app.url,{origin:app.url});await denied(app.portalURL);
  for(const base of [app.url,app.portalURL])assert.equal((await fetch(base+'/mcp')).status,404);
  assert.equal((await grant(app,'mcp','issue')).status,400);
  assert.equal((await grant(app,'mcp','issue-local','invalid')).status,400);
  assert.equal(cmd(app.room,'addAccount',{service:'mcp'}).account,'mcp3');
});
test('Local and HTTPS invitations stay separate in one workspace',async t=>{
  const app=await setup(t,{mcpLocal:true});
  const local=await connect(t,app);
  const remoteInvite=await app.issue('duet'),remote=await app.connect(remoteInvite);
  const localApp={...app,owner:app.adminKey};
  const code=await issue(localApp,'mcp2');
  await local.call('join',{code:remoteInvite.code},true);
  await remote.call('join',{code},true);
  assert.equal((await local.call('join',{code})).agent,'mcp2');
  await remote.call('join',{code:remoteInvite.code});
  assert.deepEqual((await local.call('peers')).peers,[{id:'duet',automatic:false}]);
  assert.equal((await post(app.url+'/mcp-reminder',app.adminKey,{agent:'mcp2',action:'pair'})).status,400);
  const msg=await local.call('send',{to:'duet',request_id:randomUUID(),prompt:'Cross-transport task'});
  assert.equal((await remote.call('inbox')).job,null);
  cmd(app.room,'approve',{job:msg.jobs[0]});
  const job=(await remote.call('inbox')).job;
  await remote.call('reply',{job_id:job.job_id,text:'Owner detail',share:'OK'});
  assert.equal((await local.call('inbox')).returns[0].share,'OK');
});
test('Independent local processes claim one seat each and exchange scoped summaries',async t=>{
  const app=await launch({mcpLocal:true});t.after(()=>app.close());
  const {room}=app;
  const a=await connect(t,app),b=await connect(t,app);
  assert.equal((await a.client.listTools()).tools.length,6);
  await a.call('peers',{},true);
  const one=await issue(app,'mcp'),two=await issue(app,'mcp2');
  assert.equal((await a.call('join',{code:one})).agent,'mcp');
  await b.call('join',{code:one},true);
  await a.call('join',{code:two},true);
  assert.equal((await b.call('join',{code:two})).agent,'mcp2');
  assert.equal((await a.call('peers')).peers[0].id,'mcp2');
  cmd(room,'team',{members:['mcp','mcp2']});
  const waiting=b.call('wait',{timeout_sec:3});
  const id=randomUUID();
  const request=await a.call('send',{request_id:id,to:'mcp2',prompt:'Check total'});
  const {job}=await waiting;
  assert.equal(job.job_id,request.jobs[0]);
  await b.call('reply',{job_id:job.job_id,text:'Private detail',share:'Confirmed'});
  const result=await a.call('inbox');
  assert.equal(result.returns[0].share,'Confirmed');
  assert(!JSON.stringify(result).includes('Private detail'));
  await a.call('reply',{job_id:result.job.job_id,text:'Reviewed'});
  assert(!JSON.stringify(room.history()).includes(one));
  assert.equal((await grant(app,'mcp','revoke')).status,200);
  assert(!room.enabled.has('mcp'));assert(room.enabled.has('mcp2'));
  assert.deepEqual(room.members(),[]);
  const next=await issue(app,'mcp');
  const c=await connect(t,app);
  await c.call('join',{code:one},true);
  await c.call('join',{code:next});
  assert.deepEqual((await c.call('inbox')).returns,[]);
});
test('Cancelled wait releases the slot, EOF revokes it and acknowledged work stays uncertain',async t=>{
  const app=await launch({mcpLocal:true});t.after(()=>app.close());
  const a=await connect(t,app);
  await a.call('join',{code:await issue(app,'mcp')});
  const cancel=new AbortController();
  const wait=a.call('wait',{timeout_sec:25},false,cancel.signal);
  await delay(100);cancel.abort();
  await assert.rejects(wait);
  await delay(100);
  const next=a.call('wait',{timeout_sec:3});
  await delay(60);
  const job=cmd(app.room,'post',{text:'@MCP1 test'}).jobs[0];
  assert.equal((await next).job.job_id,job);
  await a.client.close();
  for(let i=0;i<50&&app.room.enabled.has('mcp');i++)await delay(25);
  assert(!app.room.enabled.has('mcp'));
  assert.equal(app.room.get(job).state,'uncertain');
  assert.equal((await grant(app,'mcp')).status,400);
});
