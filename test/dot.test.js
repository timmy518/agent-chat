import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import WebSocket from 'ws';
import {launch} from '../server.js';
import {Room,parseMention} from '../core.js';
import {createParticipants} from '../mcp.js';
import {command,post,setup} from './mcp-fixture.js';

const socket=(base,origin,path='/dot/socket')=>new WebSocket(base.replace(/^http/,'ws')+path,{origin,handshakeTimeout:3000});
async function access(t,base,origin,path){
  const ws=socket(base,origin,path);
  t.after(()=>ws.terminate());
  await once(ws,'open');
  let id=0;
  async function rpc(method,params){
    const response=once(ws,'message',{signal:AbortSignal.timeout(4000)});
    ws.send(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
    const reply=JSON.parse((await response)[0].toString());
    assert.equal(reply.id,id);assert(!reply.error);
    return reply.result;
  }
  await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'dot-test',version:'1'}});
  ws.send(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  const call=async(name,args={},failure=false)=>{
    const result=await rpc('tools/call',{name:'agentchat_'+name,arguments:args});
    assert.equal(!!result.isError,failure,name);
    return result.structuredContent;
  };
  return {ws,call};
}
test('Dot seats require MCP, have distinct aliases and retain numbered account IDs',async t=>{
  await assert.rejects(launch({dotWeb:true}));
  await assert.rejects(launch({dotWeb:true,mcpLocal:true,portalOrigin:'https://host.test',portalPort:46810}));
  assert.throws(()=>new Room(':memory:',{enabled:['dot']}));
  const plain=await launch();t.after(()=>plain.close());
  assert(!plain.room.has('dot'));
  assert.throws(()=>command(plain.room,'addAccount',{service:'dot'}));
  const app=await launch({mcpLocal:true});t.after(()=>app.close());
  const {room}=app;
  assert.equal(command(room,'addAccount',{service:'dot'}).account,'dot3');
  for(const name of ['dot','닷','지피티닷','지피티 닷','GPT닷','GPT Dot','챗지피티 닷','ChatGPT Dot','ChatGPTDot']){
    assert.deepEqual(parseMention('@'+name+' @'+name+'1, @'+name+'3 review',room.roster),{targets:['dot','dot3'],text:'review'});
  }
  for(const name of ['dot0','dot01','dot4','dot100','dotx','ChatGPT'])assert.throws(()=>parseMention('@'+name+' ask',room.roster));
  assert.equal((await fetch(app.portalURL+'/dot/')).status,404);
  for(const path of ['seat','bridge','profile','mcp-seats']){
    assert.equal((await post(app.url+'/'+path,app.owner,{agent:'dot',action:path==='bridge'?'connect':'issue-dot',driver:'app'})).status,400);
  }
});
test('Dot browser and stdio codes cannot cross transports. Only the participant origin can open the socket',async t=>{
  const app=await launch({mcpLocal:true,dotWeb:true});t.after(()=>app.close());
  const {url,owner,room,portalURL}=app;
  assert.equal((await fetch(url+'/dot/')).status,404);
  assert.equal((await fetch(portalURL+'/dot/?code=abc')).status,404);
  assert.equal((await fetch(portalURL+'/dot/mcp-stdio')).status,404);
  for(const [base,origin] of [[url,url],[portalURL,url],[portalURL,undefined],[portalURL,'null']]){
    const ws=socket(base,origin);await assert.rejects(once(ws,'open'));ws.terminate();
  }
  const issue=(agent,action='issue-dot',auth=owner)=>post(url+'/mcp-seats',auth,{agent,action});
  assert.equal((await issue('mcp')).status,400);
  assert.equal((await issue('dot','issue-dot','wrong')).status,400);
  const page=await (await issue('dot')).json(),local=await (await issue('dot2','issue-local')).json();
  assert.deepEqual(Object.keys(page).sort(),['agent','code','expires','url']);
  assert.equal(page.url,portalURL+'/dot/');
  const a=await access(t,portalURL,portalURL),b=await access(t,url,undefined,'/mcp-stdio');
  await a.call('peers',{},true);
  await a.call('join',{code:local.code},true);
  await b.call('join',{code:page.code},true);
  assert.equal((await b.call('join',{code:local.code})).agent,'dot2');
  assert.equal((await a.call('join',{code:page.code})).agent,'dot');
  await a.call('join',{code:page.code},true);
  assert.equal((await issue('dot','issue-local')).status,400);
  const task=command(room,'post',{text:'@지피티닷 do not replay'}).jobs[0];
  assert.equal((await a.call('inbox')).job.job_id,task);
  a.ws.close();await once(a.ws,'close');
  for(let i=0;i<60&&room.enabled.has('dot');i++)await delay(20);
  assert(!room.enabled.has('dot'));assert(room.enabled.has('dot2'));
  assert.equal(room.get(task).state,'uncertain');assert.equal((await issue('dot')).status,400);
});
test('HTTPS Dot page and secure WebSocket use the same restricted tools as a remote MCP teammate',async t=>{
  const {publicURL,owner,room,issue,connect}=await setup(t,{dotWeb:true});
  const origin='https://mcp.example.test';
  for(const uri of ['/dot/','/dot/?lang=en','/dot/client.js','/dot/style.css']){
    const page=await fetch(publicURL+uri);
    assert.equal(page.status,200);
    assert.equal(page.headers.get('cache-control'),'no-store');
    assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  }
  const invitation=await (await owner('issue-dot','dot2')).json();
  assert.equal(invitation.url,origin+'/dot/');
  const dot=await access(t,publicURL,origin);
  const partner=await issue('dot'),peer=await connect(partner);
  await dot.call('join',{code:partner.code},true);
  await peer.call('join',{code:invitation.code},true);
  await peer.call('join',{code:partner.code});
  assert.equal((await dot.call('join',{code:invitation.code})).agent,'dot2');
  const task=(await dot.call('send',{request_id:randomUUID(),to:'dot',prompt:'Review'})).jobs[0];
  assert.equal(room.get(task).state,'review');assert.equal((await peer.call('inbox')).job,null);
  command(room,'approve',{job:task});
  assert.equal((await peer.call('inbox')).job.job_id,task);
  await peer.call('reply',{job_id:task,text:'Owner only',share:'Reviewed'});
  const data=await dot.call('inbox');
  assert.equal(data.returns[0].share,'Reviewed');assert(!JSON.stringify(data).includes('Owner only'));
  const closed=once(dot.ws,'close',{signal:AbortSignal.timeout(4000)});
  assert.equal((await owner('revoke','dot2')).status,200);
  await closed;assert(!room.enabled.has('dot2'));
});
test('Dot browser codes expire after five minutes and are absent from presence',()=>{
  const room=new Room(':memory:',{mcp:true});
  let now=0;
  const p=createParticipants(room,()=>{},{now:()=>now});
  try{
    const x=p.issue('dot','dot');
    assert.equal(x.expires,300000);
    assert.deepEqual(p.describe().dot,{dotWeb:true,local:false,joined:false,expires:x.expires});
    now=x.expires;p.tick();assert(!p.has('dot'));
  }finally{p.close();room.close()}
});
