import agentChatPackage from '../package.json' with {type:'json'};
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer as https} from 'node:https';
import {createServer,request} from 'node:http';
import {getCACertificates,setDefaultCACertificates} from 'node:tls';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {launch} from '../server.js';

const origin='https://mcp.example.test';
const listen=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port};
const openPort=async()=>{const s=createServer(),port=await listen(s);await new Promise(resolve=>s.close(resolve));return port};
const command=(r,op,params)=>r.command('user',{op,id:randomUUID(),...params});
const post=(url,token,body,extra={})=>fetch(url,{method:'POST',headers:{
  'Content-Type':'application/json',Authorization:'Bearer '+token,Accept:'application/json, text/event-stream',...extra
},body:JSON.stringify(body)});
async function setup(t,options={}){
  const dir=mkdtempSync(join(tmpdir(),'ac-mcp-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}));
  const win='C:\\Program Files\\Git\\usr\\bin\\openssl.exe';
  const openssl=existsSync(win)?win:'openssl';
  execFileSync(openssl,['req','-x509','-nodes','-newkey','rsa:2048','-keyout','key.pem','-out','crt.pem','-days','1',
    '-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{cwd:dir,stdio:'pipe',windowsHide:true});
  const cert=readFileSync(join(dir,'crt.pem'),'utf8'),orig=getCACertificates();
  setDefaultCACertificates([...orig,cert]);t.after(()=>setDefaultCACertificates(orig));
  const portalPort=await openPort();
  const app=await launch({...options,mcp:true,portalOrigin:origin,portalPort});
  t.after(()=>app.close());
  const proxy=https({key:readFileSync(join(dir,'key.pem')),cert},(req,res)=>{
    if(req.url!=='/mcp'&&!(options.dotWeb&&req.url.startsWith('/dot/'))){res.writeHead(404);res.end();return}
    const upstream=request({hostname:'127.0.0.1',port:portalPort,path:req.url,method:req.method,
      headers:{...req.headers,host:new URL(origin).host}},incoming=>{
      res.writeHead(incoming.statusCode,incoming.headers);incoming.pipe(res);
    });
    upstream.on('error',()=>res.destroy());
    res.on('close',()=>upstream.destroy());
    req.pipe(upstream);
  });
  if(options.dotWeb)proxy.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/dot/socket')return socket.destroy();
    const upstream=request({hostname:'127.0.0.1',port:portalPort,path:req.url,headers:{...req.headers,host:new URL(origin).host}});
    upstream.on('upgrade',(res,stream,rest)=>{
      socket.write('HTTP/1.1 101 Switching Protocols\r\n'+Object.entries(res.headers)
        .map(([name,value])=>name+': '+value).join('\r\n')+'\r\n\r\n');
      if(rest.length)socket.write(rest);
      if(head.length)stream.write(head);
      stream.on('error',()=>socket.destroy());socket.on('error',()=>stream.destroy());
      socket.pipe(stream).pipe(socket);
    });
    upstream.on('error',()=>socket.destroy());upstream.end();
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
    assert.equal(client.getServerVersion().version,agentChatPackage.version);
    return {client,call:async(name,args={},failure=false)=>{
      const result=await client.callTool({name:'agentchat_'+name,arguments:args});
      assert.equal(!!result.isError,failure,name+' '+JSON.stringify(result.content).slice(0,120));
      return result.structuredContent;
    }};
  }
  return {...app,adminKey:app.owner,publicURL,endpoint,owner,issue,connect};
}
export {setup,command,post};
