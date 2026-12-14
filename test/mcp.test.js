import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createServer as https} from 'node:https';
import {createServer,request} from 'node:http';
import {getCACertificates,setDefaultCACertificates} from 'node:tls';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {launch} from '../server.js';
import {Room} from '../core.js';
import {createParticipants} from '../mcp.js';

const origin='https://mcp.example.test';
const listen=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port};
const openPort=async()=>{const s=createServer(),port=await listen(s);await new Promise(resolve=>s.close(resolve));return port};
const command=(r,op,params)=>r.command('user',{op,id:randomUUID(),...params});
const post=(url,token,body,extra={})=>fetch(url,{method:'POST',headers:{
  'Content-Type':'application/json',Authorization:'Bearer '+token,Accept:'application/json, text/event-stream',...extra
},body:JSON.stringify(body)});
async function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'ac-mcp-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const win='C:\\Program Files\\Git\\usr\\bin\\openssl.exe';
  const openssl=existsSync(win)?win:'openssl';
  execFileSync(openssl,['req','-x509','-nodes','-newkey','rsa:2048','-keyout','key.pem','-out','crt.pem','-days','1',
    '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{cwd:dir,stdio:'pipe',windowsHide:true});
  const cert=readFileSync(join(dir,'crt.pem'),'utf8'),orig=getCACertificates();
  setDefaultCACertificates([...orig,cert]);t.after(()=>setDefaultCACertificates(orig));
  const portalPort=await openPort();
  const app=await launch({mcp:true,portalOrigin:origin,portalPort});
  t.after(()=>app.close());
  const proxy=https({key:readFileSync(join(dir,'key.pem')),cert},(req,res)=>{
    if(req.url!=='/mcp'){res.writeHead(404);res.end();return}
    const upstream=request({hostname:'127.0.0.1',port:portalPort,path:req.url,method:req.method,
      headers:{...req.headers,host:new URL(origin).host}},incoming=>{
      res.writeHead(incoming.statusCode,incoming.headers);incoming.pipe(res);
    });
    upstream.on('error',()=>res.destroy());
    res.on('close',()=>upstream.destroy());
    req.pipe(upstream);
  });
  const publicURL='https://127.0.0.1:'+await listen(proxy);
  t.after(()=>{proxy.closeAllConnections();proxy.close()});
  const endpoint=publicURL+'/mcp';
  const owner=(action,agent,auth=app.owner)=>post(app.url+'/mcp-seats',auth,{action,agent});
  async function issue(agent){
    const res=await owner('issue',agent);
    assert.equal(res.status,200);const result=await res.json();
    assert.equal(result.url,origin+'/mcp');
    assert.match(result.code,/^AC-JOIN-[a-zA-Z0-9_-]{43}$/);
    return result;
  }
  async function connect(invite){
    const client=new Client({name:'agent-chat-test',version:'1.0.0'});
    const transport=new StreamableHTTPClientTransport(new URL(endpoint),{
      requestInit:{headers:{Authorization:'Bearer '+invite.token}}
    });
    await client.connect(transport);
    t.after(()=>client.close());
    return {client,call:async(name,args={},failure=false)=>{
      const result=await client.callTool({name:'agentchat_'+name,arguments:args});
      assert.equal(!!result.isError,failure,name+' '+JSON.stringify(result.content).slice(0,120));
      return result.structuredContent;
    }};
  }
  return {...app,adminKey:app.owner,publicURL,endpoint,owner,issue,connect};
}
test('Spike off by default. Explicit HTTPS origin and fixed private participant port required',async t=>{
  const app=await launch();t.after(()=>app.close());
  assert.equal((await post(app.url+'/mcp-seats',app.owner,{action:'issue',agent:'duet'})).status,400);
  assert.equal((await fetch(app.portalURL+'/mcp')).status,404);
  for(const portalOrigin of [undefined,'http://local.test','https://host.test:8123'])
    await assert.rejects(launch({mcp:true,portalOrigin,portalPort:45678}));
});
test('Official MCP client through local TLS proxy: scope, one-use join, GET preview, in-flight revocation and isolation',async t=>{
  const {room,issue,endpoint,owner,publicURL,connect,url}=await setup(t);
  const a=await issue('duet'),b=await issue('duet2');
  assert.equal((await owner('issue','duet')).status,400);
  assert.equal((await owner('issue','muse',a.token)).status,400);
  assert.equal((await post(url+'/seat',a.token,{agent:'duet'})).status,400);
  assert.equal((await fetch(publicURL+'/mcp-seats')).status,404);
  assert.equal((await fetch(publicURL+'/health')).status,404);
  assert.equal((await fetch(endpoint)).status,405);
  assert.equal((await post(endpoint,'wrong',{})).status,401);
  assert.equal((await post(endpoint,a.token,{},{Origin:'https://other.test'})).status,403);
  assert.equal((await post(endpoint,a.token,[])).status,400);
  const x=await connect(a),y=await connect(b);
  const names=(await x.client.listTools()).tools.map(v=>v.name).sort();
  assert.deepEqual(names,['inbox','join','peers','reply','send','wait'].map(n=>'agentchat_'+n));
  await x.call('inbox',{},true);
  await x.call('join',{code:b.code},true);
  assert.equal((await x.call('join',{code:a.code})).agent,'duet');
  await x.call('join',{code:a.code},true);
  await y.call('join',{code:b.code});
  const withoutJoin=(await x.call('peers')).peers;assert.deepEqual(withoutJoin,[{id:'duet2',automatic:false}]);
  const waiting=x.call('wait',{timeout_sec:5});
  await delay(150);
  const id=command(room,'post',{text:'@duet synthetic owner task'}).jobs[0];
  const d=(await waiting).job;
  assert.equal(d.prompt,'synthetic owner task');assert.equal(d.job_id,id);
  assert.equal((await x.call('inbox')).job.job_id,id);
  assert.equal((await y.call('inbox')).job,null);
  await y.call('reply',{job_id:id,text:'wrong'},true);
  await x.call('reply',{job_id:id,text:'done'});
  await x.call('reply',{job_id:id,text:'done'});
  assert.equal(room.history().filter(e=>e.type==='result').length,1);
  const request_id=randomUUID();
  const msg={request_id,to:'duet2',prompt:'question',share:'approved context'};
  const first=await x.call('send',msg);
  const duplicate=await x.call('send',msg);assert.deepEqual(duplicate,first);
  assert.equal(room.get(first.jobs[0]).state,'review');
  assert.equal((await y.call('inbox')).job,null);
  command(room,'approve',{job:first.jobs[0]});
  const task=(await y.call('inbox')).job;
  await y.call('reply',{job_id:task.job_id,text:'private detail',share:'shared'});
  const result=await x.call('inbox');
  assert.equal(result.returns[0].share,'shared');
  assert(!JSON.stringify(result).includes('private detail'));
  assert.equal((await x.call('inbox',{cursor:result.cursor})).returns.length,0);
  const waiting2=x.call('wait',{cursor:result.cursor,timeout_sec:5},true);
  await delay(150);await owner('revoke','duet');await waiting2;
  assert.equal((await post(endpoint,a.token,{})).status,401);
  assert(!room.enabled.has('duet'));assert(room.enabled.has('duet2'));
  const newInvite=await issue('duet'),z=await connect(newInvite);
  await z.call('join',{code:newInvite.code});assert.equal((await z.call('inbox')).returns.length,0);
  const history=JSON.stringify(room.history());
  for(const secret of [a.code,b.code,a.token,b.token])assert(!history.includes(secret));
});
test('Two remote connectors use one endpoint for autonomous delegation and a review',async t=>{
  const {room,connect,issue,owner}=await setup(t);
  const agents={};
  for(const id of ['muse','duet']){
    const invitation=await issue(id);agents[id]=await connect(invitation);
    await agents[id].call('join',{code:invitation.code});
  }
  command(room,'team',{members:Object.keys(agents)});
  command(room,'post',{text:'@duet summarize'});
  const d=(await agents.duet.call('inbox')).job;
  await agents.duet.call('reply',{job_id:d.job_id,text:'not forwarded',next_to:'muse',next_prompt:'verify'});
  const m=(await agents.muse.call('inbox')).job;
  assert.equal(m.prompt,'verify');assert(!JSON.stringify(m).includes('not forwarded'));
  await agents.muse.call('reply',{job_id:m.job_id,text:'private',share:'verified'});
  const back=(await agents.duet.call('inbox')).job;
  assert.equal(back.kind,'reflect');assert.equal(back.prompt,'verified');assert.equal(back.request,'summarize');
  await agents.duet.call('reply',{job_id:back.job_id,text:'finished'});
  assert.equal(room.history().filter(e=>e.type==='result').length,3);
  await owner('revoke','muse');assert.deepEqual(room.members(),[]);
});
test('Revoking an occupied seat leaves acknowledged work uncertain and blocks reassignment',async t=>{
  const {room,url,adminKey,issue,connect,endpoint,owner:manage}=await setup(t);
  const entry=await issue('muse');
  const a=await connect(entry);
  const privateOwner=await fetch(url+'/mcp');
  assert.equal(privateOwner.status,404);
  assert.equal((await manage('issue','muse',entry.token)).status,400);
  assert.equal((await post(url+'/seat',adminKey,{agent:'muse'})).status,400);
  assert.equal((await post(url+'/bridge',adminKey,{agent:'muse',action:'connect',driver:'app'})).status,400);
  await a.call('join',{code:entry.code});
  const wait=await a.call('wait',{timeout_sec:1});assert.equal(wait.job,null);
  const {jobs:[job]}=command(room,'post',{text:'@muse do not retry'});
  assert.equal((await a.call('inbox')).job.job_id,job);
  await manage('revoke','muse');
  assert.equal(room.get(job).state,'uncertain');
  assert.equal((await manage('issue','muse')).status,400);
  assert.equal((await post(endpoint,entry.token,{})).status,401);
  command(room,'cancel',{job});
  await issue('muse');
});
test('Unused invitations expire and cannot allocate a seat',()=>{
  let at=0;const room=new Room(),p=createParticipants(room,()=>{},{now:()=>at});
  try{
    const invite=p.issue('muse');at=invite.expires;p.tick();assert(!p.has('muse'));assert(!room.enabled.has('muse'));
  }finally{p.close();room.close()}
});
