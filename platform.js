import agentChatPackage from './package.json' with {type:'json'};
// Outbound platform adapters. Only owners can set endpoints or credentials.
// A tool call never takes an origin, method, header or credential from a peer.
import {request as https} from 'node:https';
import {Readable} from 'node:stream';
import {randomUUID} from 'node:crypto';
import {publicAddresses,publicSite} from './browser-network.js';
import {check} from './core.js';
export const record=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
const safeName=s=>typeof s==='string'&&/^[a-zA-Z0-9_.:-]{1,128}$/.test(s)&&!['__proto__','constructor','prototype'].includes(s);
const printable=s=>typeof s==='string'&&s.length>0&&s.length<=8192&&/^[\x20-\x7e]+$/.test(s);
const bytes=s=>Buffer.byteLength(s,'utf8');
export function endpoint(raw){
  const u=publicSite(raw);
  check(!u.search&&!u.hash&&!/[?#\\\s]/.test(raw)&&!u.hostname.endsWith('.')&&
    /^[a-z0-9.-]+$/i.test(u.hostname)&&!u.hostname.endsWith('.onion'));
  return u.href;
}
export async function publicRequest(raw,{headers,body,method='GET',signal},resolve){
  const url=publicSite(raw);
  const ips=await publicAddresses(url.hostname,resolve);
  signal.throwIfAborted();
  return new Promise((accept,reject)=>{
    const req=https(url,{headers:{'user-agent':'Agent-Chat/0.7',...headers},method,agent:false,signal,
      maxHeaderSize:16384,autoSelectFamily:true,lookup:(host,options,done)=>{
        if(host!==url.hostname)return done(Error('Unexpected host'));
        if(options.all)done(null,ips);else done(null,ips[0].address,ips[0].family);
      }},res=>{
        const code=res.statusCode;
        if(code<200||code>=300||Number(res.headers['content-length'])>2097152){
          res.destroy();accept(new Response(null,{status:code>=300&&code<=599?code:502}));return;
        }
        const empty=[204,205].includes(code);
        if(empty)res.resume();
        const h=new Headers();
        for(const k of ['content-type','mcp-session-id'])if(typeof res.headers[k]==='string')h.set(k,res.headers[k]);
        accept(new Response(empty?null:Readable.toWeb(res),{status:code,headers:h}));
      });
    req.once('error',reject);
    req.end(body instanceof URLSearchParams?body.toString():body);
  });
}
const MAX=2097152;
async function contents(res,match){
  const sse=res.headers.get('content-type')?.split(';')[0].trim()==='text/event-stream';
  check(!sse||match);
  if(!res.body)return '';
  let text='',total=0;
  const decoder=new TextDecoder();
  function event(chunk){
    const data=chunk.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');
    if(data&&JSON.parse(data)?.id===match)return data;
  }
  for await(const piece of res.body){
    total+=piece.byteLength;check(total<=MAX);
    text+=decoder.decode(piece,{stream:true});
    if(sse){
      const frames=text.split(/\r?\n\r?\n/);text=frames.pop();
      for(const frame of frames){const found=event(frame);if(found)return found}
    }
  }
  text+=decoder.decode();
  return sse?event(text):text;
}
// Discovery is read-only. Registration is a separate explicit owner action.
// Require an issuer match before using metadata. Never follow server redirects.
export async function discoverOAuth(raw,request=publicRequest){
  const u=new URL(endpoint(raw)),origin=u.origin;
  const signal=AbortSignal.timeout(14000);
  async function metadata(site,path){
    const url=endpoint(site+path);
    const res=await request(url,{headers:{Accept:'application/json'},redirect:'error',signal});
    if(!res.ok){await res.body?.cancel();return null}
    const value=JSON.parse(await contents(res));check(record(value));return value;
  }
  const suffix=u.pathname.replace(/\/$/,'');
  const protectedPath='/.well-known/oauth-protected-resource';
  const info=(suffix&&await metadata(origin,protectedPath+suffix))||await metadata(origin,protectedPath);
  let resource=u.href;
  if(info?.resource){
    const r=new URL(endpoint(info.resource));
    check(r.origin===origin&&(r.pathname==='/'||u.pathname===r.pathname||u.pathname.startsWith(r.pathname.replace(/\/$/,'')+'/')));
    resource=info.resource;
  }
  const issuer=new URL(endpoint(info?.authorization_servers?.[0]??origin));
  const path=issuer.pathname.replace(/\/$/,'');
  const at='/.well-known/oauth-authorization-server';
  const data=await metadata(issuer.origin,at+path)||await metadata(issuer.origin,path+'/.well-known/openid-configuration');
  check(data&&endpoint(data.issuer)===issuer.href&&(!data.code_challenge_methods_supported||data.code_challenge_methods_supported.includes('S256')));
  const methods=data.token_endpoint_auth_methods_supported||['none'];
  const clientAuth=issuer.href==='https://www.canva.com/'?'client_secret_basic':['none','client_secret_post','client_secret_basic'].find(t=>methods.includes(t));
  check(clientAuth);
  const login=endpoint(data.authorization_endpoint),token=endpoint(data.token_endpoint);
  const registration=data.registration_endpoint?endpoint(data.registration_endpoint):undefined;
  // Some providers publish their token endpoint on a different origin.
  // Limit exceptions to the exact verified issuer + resource + token tuple.
  const alternate=origin==='https://api.canva.com'&&issuer.href==='https://www.canva.com/'&&token==='https://api.canva.com/auth/v1/oauth/token'||
    origin==='https://mcp.slack.com'&&issuer.href==='https://mcp.slack.com/'&&token==='https://slack.com/api/oauth.v2.user.access';
  check((new URL(token).origin===issuer.origin||alternate)&&(!registration||new URL(registration).origin===issuer.origin));
  return {issuer:issuer.href,login,token,resource,registration,clientAuth};
}
export function credentials({auth='none',key,header,id}){
  if(auth==='none'){check(!key);return {}}
  check(printable(key)&&key.length>=5);
  if(auth==='bearer')return {Authorization:'Bearer '+key};
  if(auth==='basic'){
    check(printable(id)&&!id.includes(':'));
    return {Authorization:'Basic '+Buffer.from(id+':'+key).toString('base64')};
  }
  check(auth==='header'&&typeof header==='string'&&
    /^(?:Authorization|Private-Token|Api-Key|[a-z0-9-]+-(?:token|api-key|key|secret|authorization|subscription-key|auth))$/i.test(header)&&
    !/^(?:proxy-|sec-|access-control-)/i.test(header)&&header.length<=64);
  return {[header]:key};
}
export function redact(value,c){
  let s=String(value);
  for(const secret of [c.token,...Object.values(c.headers||{}),c.session]){
    if(secret)for(const part of [secret,secret.split(' ').at(-1)])if(part.length>=5)s=s.replaceAll(part,'[redacted]');
  }
  return s;
}
function cleanResult(raw,c){
  let data=raw;
  if(typeof raw==='string'){
    try{data=JSON.parse(raw)}catch{}
  }
  const text=redact(typeof data==='string'?data:JSON.stringify(data,(k,v)=>
    /^(?:authorization|cookie|set-cookie|api[_-]?key|access[_-]?token|refresh[_-]?token|password|client[_-]?secret)$/i.test(k)?'[redacted]':v),c);
  return {text:text.slice(0,16000),partial:text.length>16000};
}
export function parseRoutes(routes){
  check(Array.isArray(routes)&&routes.length>0&&routes.length<=100);
  const items=new Map();
  for(const {name,method,path,example={},description=''} of routes){
    check(safeName(name)&&!items.has(name)&&['GET','POST','PATCH','PUT','DELETE'].includes(method));
    check(typeof path==='string'&&path.length<=500&&/^\/[a-z0-9._~:@/{}$()-]*$/i.test(path)&&!path.includes('//')&&
      !path.split('/').some(p=>p==='.'||p==='..'));
    check(!/[{}]/.test(path.replace(/\{[a-zA-Z][\w.-]{0,63}\}/g,''))&&record(example));
    const parameters=[...new Set([...path.matchAll(/\{([\w.-]+)\}/g)].map(m=>m[1]))];
    check(parameters.every(safeName));
    const sample={...(parameters.length?{path:Object.fromEntries(parameters.map(p=>[p,'ID']))}:{}),
      ...(method==='GET'?{query:{}}:{body:{}}),...example};
    items.set(name,{name,method,path,parameters,example:sample,description:String(description).slice(0,250)});
  }
  return items;
}
function restPlan(c,tool,args){
  check(Object.keys(args).every(k=>['path','query','body'].includes(k)));
  const {path={},query={},body}=args;
  check(record(path)&&record(query)&&Object.keys(path).length===tool.parameters.length&&
    Object.keys(query).length<=60);
  const suffix=tool.path.replace(/\{([\w.-]+)\}/g,(_,p)=>{
    check(Object.hasOwn(path,p)&&typeof path[p]==='string'&&/^[\w.:@~-]{1,200}$/.test(path[p])&&!['.','..'].includes(path[p]));
    return encodeURIComponent(path[p]);
  });
  const url=new URL(c.url.replace(/\/$/,'')+suffix);
  check(url.origin===new URL(c.url).origin);
  for(const [k,v] of Object.entries(query)){
    check(/^[\w$.[\]-]{1,100}$/.test(k)&&['string','boolean','number'].includes(typeof v));
    url.searchParams.set(k,String(v));
  }
  check(url.href.length<=2048&&(body===undefined||tool.method!=='GET'&&(record(body)||Array.isArray(body))));
  return {method:tool.method,url:url.href,body:body===undefined?undefined:JSON.stringify(body)};
}
export function platformAdapter(c,request,disconnect,live){
  async function send(url,options,signal){
    check(live(c)&&new URL(url).origin===new URL(c.url).origin);
    const combined=AbortSignal.any([c.stop.signal,AbortSignal.timeout(18000),...(signal?[signal]:[])]);
    const res=await request(url,{redirect:'error',...options,signal:combined,
      headers:{...c.headers,...options.headers}});
    if(res.status===401&&live(c))disconnect(c.service);
    if(!res.ok){await res.body?.cancel();throw Error('Request rejected')}
    return res;
  }
  // A bounded Streamable HTTP tools client. Ignore unsolicited server requests,
  // never grant sampling/roots, follow redirects, or replay a failed mutation.
  async function rpc(method,params,signal){
    const id=method==='notifications/initialized'?undefined:randomUUID();
    const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream'};
    if(c.session)headers['Mcp-Session-Id']=c.session;
    if(c.version)headers['MCP-Protocol-Version']=c.version;
    const res=await send(c.url,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id,method,params})},signal);
    if(!id){await res.body?.cancel();return}
    if(method==='initialize'){
      c.session=res.headers.get('mcp-session-id');
      if(c.session)check(/^[\x21-\x7e]{1,1024}$/.test(c.session));
    }
    const msg=JSON.parse(await contents(res,id));
    check(msg.jsonrpc==='2.0'&&msg.id===id&&!msg.error&&record(msg.result));
    return msg.result;
  }
  async function discover(){
    const versions=['2025-11-25','2025-06-18','2025-03-26'];
    const init=await rpc('initialize',{protocolVersion:versions[0],capabilities:{},clientInfo:{name:'Agent Chat',version:agentChatPackage.version}});
    check(versions.includes(init.protocolVersion)&&init.capabilities?.tools);
    c.version=init.protocolVersion;
    await rpc('notifications/initialized',{});
    const map=new Map();
    let cursor;
    for(let page=0;page<10;page++){
      const list=await rpc('tools/list',cursor?{cursor}:{});
      check(Array.isArray(list.tools));
      for(const t of list.tools){
        if(!safeName(t.name)||!record(t.inputSchema)||map.has(t.name)||redact(t.name,c)!==t.name)continue;
        const schema=redact(JSON.stringify(t.inputSchema),c);
        if(bytes(schema)>24000)continue;
        map.set(t.name,{name:t.name,description:redact(t.description??'',c).slice(0,350),schema:JSON.parse(schema)});
        if(map.size>=300)break;
      }
      cursor=list.nextCursor;
      if(!cursor||map.size>=300)break;
      check(typeof cursor==='string'&&cursor.length<=4096);
    }
    check(map.size>0);c.tools=map;
  }
  function prepare(operation,args){
    const tool=c.tools.get(operation);
    check(tool&&record(args));
    if(c.kind==='mcp')return {operation,args,target:c.url};
    const plan=restPlan(c,tool,args);
    return {...plan,target:plan.method+' '+plan.url};
  }
  async function execute(plan,signal){
    if(c.kind==='mcp'){
      const result=await rpc('tools/call',{name:plan.operation,arguments:plan.args},signal);
      check(!result.isError);
      const content=result.structuredContent??(result.content??[]).filter(v=>v.type==='text').map(v=>v.text).join('\n');
      return cleanResult(content,c);
    }
    const res=await send(plan.url,{method:plan.method,body:plan.body,
      headers:{Accept:'application/json, text/plain',...(plan.body?{'Content-Type':'application/json'}:{})}},signal);
    const raw=await contents(res);
    let payload;try{payload=JSON.parse(raw)}catch{}
    check(payload?.ok!==false&&!payload?.error&&!(Array.isArray(payload?.errors)&&payload.errors.length));
    return {...cleanResult(raw,c),status:res.status};
  }
  return {discover,prepare,execute};
}
