// The owner configures providers on loopback. No service token,
// OAuth verifier or raw provider response belongs in a job or presence event.
import {createServer} from 'node:http';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {check} from './core.js';

import {gmail,googleServices,googleScopes,googleSearch,googleRead,nativeOps,needsRef,prepareNative} from './google.js';
import {discoverOAuth,credentials,endpoint,parseRoutes,platformAdapter,publicRequest,record} from './platform.js';
export const providers=['notion','naver',...googleServices];
export const appId=s=>typeof s==='string'&&/^app_[a-z0-9][a-z0-9_-]{0,44}$/.test(s);
const random=()=>randomBytes(32).toString('base64url');
const clean=(s,n=400)=>String(s??'').replace(/\0/g,'').trim().slice(0,n);
const secret=s=>typeof s==='string'&&/^[\x21-\x7e]{5,4096}$/.test(s);
const strip=s=>clean(s,300000).replace(/<[^<>]*>/g,' ').replace(/&(amp|lt|gt|quot|#39|nbsp);/g,
  (_,k)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'",nbsp:' '})[k]).replace(/\s+/g,' ').trim();
const rich=a=>a?.map(x=>x.plain_text??'').join('')??'';
const notionTitle=p=>rich(Object.values(p.properties??{}).find(x=>x.type==='title')?.title);
const notion='https://api.notion.com/v1';
const naver='https://openapi.naver.com/v1/search/webkr.json';
const textHeader=(m,name)=>clean(m.payload?.headers?.find(h=>h.name.toLowerCase()===name)?.value,240);
function mailText(m){
  const plain=[],html=[];
  function visit(part,depth){
    if(!part||depth>14||part.filename||part.body?.attachmentId)return;
    if(part.body?.data&&['text/plain','text/html'].includes(part.mimeType)){
      const value=Buffer.from(part.body.data,'base64url').toString('utf8');
      if(part.mimeType==='text/plain')plain.push(value);
      else html.push(strip(value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')));
    }
    for(const sub of part.parts??[])visit(sub,depth+1);
  }
  visit(m.payload,0);
  return (plain.length?plain:html).join('\n')||m.snippet||'';
}
async function limitedJson(response,plain=false){
  if(!response.ok){await response.body?.cancel();throw Error('Provider declined request')}
  const parts=[];let size=0;
  for await(const chunk of response.body){
    size+=chunk.length;check(size<=6*1024*1024);
    parts.push(chunk);
  }
  const body=Buffer.concat(parts).toString('utf8');
  return plain?body:JSON.parse(body);
}
export function createServices({request=fetch,externalRequest=publicRequest,now=Date.now,changed=()=>{}}={}){
  const connections=new Map();
  const live=c=>connections.get(c.service)===c&&!c.stop.signal.aborted&&c.expires>now();
  function disconnect(service){
    const c=connections.get(service);
    if(!c)return;
    connections.delete(service);clearTimeout(c.timer);c.stop.abort();c.listener?.close();
    changed(service);
  }
  async function api(c,url,options={},signal,plain=false){
    check(live(c));
    const combined=AbortSignal.any([c.stop.signal,AbortSignal.timeout(12000),...(signal?[signal]:[])]);
    const response=await request(url,{redirect:'error',...options,signal:combined});
    if(response.status===401&&live(c))disconnect(c.service);
    const result=await limitedJson(response,plain);
    check(live(c)&&!combined.aborted);return result;
  }
  async function oauth(c,id,clientSecret,config){
    const google=!config;
    const {service}=c;
    let scopes,login,token,resource,registration,clientAuth;
    if(google){
      check(typeof id==='string'&&/^[a-zA-Z0-9_-]{5,200}\.apps\.googleusercontent\.com$/.test(id));
      scopes=googleScopes(service,c.write);
      if(service!=='gmail')scopes.push('https://www.googleapis.com/auth/userinfo.email');
      login='https://accounts.google.com/o/oauth2/v2/auth';token='https://oauth2.googleapis.com/token';
    }else{
      check((config.register===true||typeof id==='string'&&/^[\x21-\x7e]{1,4096}$/.test(id))&&typeof config.scope==='string'&&config.scope.length<=1200&&/^[\x20-\x7e]*$/.test(config.scope));
      scopes=config.scope.trim().split(/\s+/).filter(Boolean);
      login=endpoint(config.login);token=endpoint(config.token);
      if(config.resource===true)resource=c.url;
      if(config.metadata){
        check(c.kind==='mcp');
        const m=await discoverOAuth(c.url,externalRequest);
        check(live(c)&&m.login===login&&m.token===token&&m.issuer===config.metadata.issuer&&
          m.registration===config.metadata.registration&&m.resource===config.metadata.resource&&m.clientAuth===config.metadata.clientAuth);
        if(config.resource)resource=m.resource;
        if(clientSecret&&m.clientAuth==='client_secret_basic')clientAuth=m.clientAuth;
        if(config.register===true){
          check(m.registration&&!id&&!clientSecret);
          registration=m.registration;clientAuth=m.clientAuth;
        }
      }
      check(!config.register||registration);
    }
    check(!clientSecret||secret(clientSecret));
    const state=random(),verifier=random();
    const challenge=createHash('sha256').update(verifier).digest('base64url');
    let redirect,claimed=false;
    const listener=c.listener=createServer(async(req,res)=>{
      res.setHeader('Content-Type','text/plain; charset=utf-8');
      res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
      res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
      const deny=()=>{res.statusCode=400;res.end('Connection failed. Return to Agent Chat.')};
      try{
        const u=new URL(req.url,redirect);
        if(!live(c)||claimed||req.method!=='GET'||req.headers.host!==new URL(redirect).host||
           u.origin!==new URL(redirect).origin||u.pathname!=='/'||u.searchParams.get('state')!==state)return deny();
        claimed=true;listener.close();
        const code=u.searchParams.get('code');check(code&&!u.searchParams.has('error')&&code.length<4096);
        const params=new URLSearchParams({
          client_id:id,...(clientSecret?{client_secret:clientSecret}:{}),redirect_uri:redirect,code,code_verifier:verifier,
          grant_type:'authorization_code',...(resource?{resource}:{})
        });
        const options={method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},body:params};
        if(clientAuth==='client_secret_basic'){
          params.delete('client_secret');params.delete('client_id');
          options.headers.Authorization='Basic '+Buffer.from(encodeURIComponent(id)+':'+encodeURIComponent(clientSecret)).toString('base64');
        }
        const data=google?await api(c,token,options):await limitedJson(await externalRequest(token,{
          ...options,redirect:'error',signal:AbortSignal.any([c.stop.signal,AbortSignal.timeout(15000)])
        }));
        check(live(c)&&secret(data.access_token)&&(!data.token_type||data.token_type.toLowerCase()==='bearer'));
        const granted=String(data.scope||'').split(' ');
        if(google||data.scope)check(scopes.every(s=>granted.includes(s)));
        const lifetime=Number(data.expires_in??(google?0:3600));
        check(Number.isFinite(lifetime)&&lifetime>10);
        c.headers={Authorization:'Bearer '+data.access_token};
        c.expires=now()+Math.min(3600,Math.floor(lifetime-10))*1000;
        if(google){
          const profile=await api(c,service==='gmail'?gmail+'/profile':'https://www.googleapis.com/oauth2/v2/userinfo',{headers:c.headers});
          const email=profile.emailAddress||profile.email;
          check(email);c.label=clean(email,150);
        }else if(c.kind==='mcp')await c.adapter.discover();
        check(live(c));
        clearTimeout(c.timer);c.timer=setTimeout(()=>{if(connections.get(service)===c)disconnect(service)},c.expires-now());
        c.ready=true;changed(service);
        res.end('Connected. Return to Agent Chat. / 연결이 완료되었습니다. Agent Chat으로 돌아가세요.');
      }catch{
        if(claimed&&connections.get(service)===c)disconnect(service);
        deny();
      }
    });
    await new Promise((resolve,reject)=>{
      listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);
    });
    if(!live(c)){listener.close();throw Error('Cancelled')}
    redirect='http://127.0.0.1:'+listener.address().port+'/';
    if(registration){
      const reply=await externalRequest(registration,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
        body:JSON.stringify({client_name:'Agent Chat',redirect_uris:[redirect],token_endpoint_auth_method:clientAuth,
          grant_types:['authorization_code'],response_types:['code'],...(scopes.length?{scope:scopes.join(' ')}:{})}),
        signal:AbortSignal.any([c.stop.signal,AbortSignal.timeout(15000)]),redirect:'error'});
      const registered=await limitedJson(reply);
      check(live(c)&&typeof registered.client_id==='string'&&registered.client_id.length>0&&registered.client_id.length<4096);
      id=registered.client_id;
      if(clientAuth!=='none'){check(secret(registered.client_secret));clientSecret=registered.client_secret}
    }
    c.timer=setTimeout(()=>{if(connections.get(service)===c)disconnect(service)},300000);
    return login+'?'+new URLSearchParams({
      client_id:id,redirect_uri:redirect,response_type:'code',...(scopes.length?{scope:scopes.join(' ')}:{}),
      ...(google?{access_type:'online',prompt:'select_account'}:{}),...(resource?{resource}:{}),
      code_challenge:challenge,code_challenge_method:'S256',state
    });
  }
  async function connect(input){
    const {service,id,key,kind}=input;
    check((providers.includes(service)||appId(service))&&!connections.has(service)&&connections.size<80);
    const c={service,connection:randomUUID(),stop:new AbortController(),expires:Infinity,ready:false,
      write:input.write===true&&Object.hasOwn(nativeOps,service)};
    connections.set(service,c);
    try{
      if(googleServices.includes(service))return {authorize:await oauth(c,id,key)};
      if(appId(service)){
        check(['rest','mcp'].includes(kind)&&typeof input.label==='string'&&/^[\p{L}\p{N} ._&()+-]{1,60}$/u.test(input.label)&&input.label.trim());
        c.label=input.label.trim();c.kind=kind;c.url=endpoint(input.url);
        c.adapter=platformAdapter(c,externalRequest,disconnect,live);
        if(kind==='rest')c.tools=parseRoutes(input.routes);
        if(input.auth==='oauth'){
          check(record(input.oauth));
          return {authorize:await oauth(c,id,key,input.oauth)};
        }
        c.headers=credentials(input);c.token=key;
        if(kind==='mcp')await c.adapter.discover();
        check(live(c));c.ready=true;changed(service);return {ok:true};
      }
      check(secret(key));
      if(service==='notion'){
        c.headers={Authorization:'Bearer '+key,'Notion-Version':'2026-12-01'};
        const me=await api(c,notion+'/users/me',{headers:c.headers});
        check(me.id);c.label=clean(me.name||'Notion',120);
      }else{
        check(secret(id));c.headers={'X-Naver-Client-Id':id,'X-Naver-Client-Secret':key};
        const sample=await api(c,naver+'?query=NAVER&display=1',{headers:c.headers});
        check(Array.isArray(sample.items));c.label='NAVER';
      }
      check(live(c));c.ready=true;changed(service);return {ok:true};
    }catch(err){
      if(connections.get(service)===c)disconnect(service);
      throw err;
    }
  }
  const available=service=>{const c=connections.get(service);return !!(c?.ready&&live(c))};
  function describe(){
    return Object.fromEntries([...connections].filter(([,c])=>live(c)).map(([service,c])=>
      [service,{connection:c.connection,ready:c.ready,label:c.label,write:c.write,
        ...(c.kind?{kind:c.kind,endpoint:c.url,count:c.tools?.size}:{}),expires:Number.isFinite(c.expires)?c.expires:undefined}]));
  }
  async function search(service,query,signal){
    check(providers.includes(service)&&available(service)&&typeof query==='string'&&query.trim().length>0&&query.length<=300);
    const c=connections.get(service),{headers}=c;
    if(service==='notion'){
      const data=await api(c,notion+'/search',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
        body:JSON.stringify({query:query.trim(),filter:{property:'object',value:'page'},page_size:8})},signal);
      return data.results.filter(p=>p.object==='page'&&!p.in_trash).slice(0,8).map(p=>({
        id:p.id,title:clean(notionTitle(p)||'Untitled'),detail:clean(p.last_edited_time,40)
      }));
    }
    if(service==='naver'){
      const data=await api(c,naver+'?'+new URLSearchParams({query:query.trim(),display:8}),{headers},signal);
      return data.items.slice(0,8).map(item=>({
        title:clean(strip(item.title)),detail:clean(strip(item.description),600),
        url:/^https?:\/\//i.test(item.link)?clean(item.link,1000):''
      }));
    }
    if(service!=='gmail')return googleSearch(service,query.trim(),url=>api(c,url,{headers},signal));
    const list=await api(c,gmail+'/messages?'+new URLSearchParams({q:query.trim(),maxResults:6}),{headers},signal);
    return Promise.all((list.messages??[]).slice(0,6).map(async({id})=>{
      check(/^[a-zA-Z0-9_-]{1,100}$/.test(id));
      const m=await api(c,gmail+'/messages/'+id+'?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date',{headers},signal);
      return {id,title:textHeader(m,'subject'),detail:[textHeader(m,'from'),textHeader(m,'date')].join(' · ')};
    }));
  }
  async function read(service,id,signal,range){
    check(providers.includes(service)&&available(service)&&typeof id==='string'&&/^[\w-]{1,200}$/.test(id));
    check(range===undefined||service==='sheets');
    const c=connections.get(service),{headers}=c;
    if(service!=='notion'&&service!=='gmail')return googleRead(service,id,range,(url,plain)=>api(c,url,{headers},signal,plain));
    let body,more=false;
    if(service==='gmail'){
      const m=await api(c,gmail+'/messages/'+id+'?format=full',{headers},signal);
      body=mailText(m);
    }else{
      check(service==='notion');
      const data=await api(c,notion+'/blocks/'+id+'/children?page_size=100',{headers},signal);
      more=!!data.has_more;
      body=data.results.map(b=>{
        const content=b[b.type];
        if(b.has_children)more=true;
        return rich(content?.rich_text)||content?.title||rich(content?.caption);
      }).filter(Boolean).join('\n');
    }
    return {text:clean(body,10000),partial:more||body.length>10000};
  }
  function catalog(service,offset=0,operation){
    check(available(service));
    const c=connections.get(service);
    const list=c.kind?[...c.tools.values()]:c.write?Object.entries(nativeOps[service]).map(([name,example])=>
      ({name,example,requires_ref:needsRef(service,name)})):[];
    const item=operation&&list.find(t=>t.name===operation);
    check(!operation||item);
    const page=list.slice(offset,offset+20);
    return {service,kind:c.kind||'native',label:c.kind?c.label:service,total:list.length,
      ...(item?{tool:{name:item.name,description:item.description,schema:item.schema,example:item.example,
        requires_ref:item.requires_ref,method:item.method,path:item.path}}:
        {tools:page.map(({name,description,requires_ref})=>({name,description,requires_ref})),
        ...(offset+page.length<list.length?{next:offset+page.length}:{})})};
  }
  function prepare(service,operation,input,item){
    check(available(service)&&record(input)&&JSON.stringify(input).length<=12000);
    const c=connections.get(service);
    check(!item||item.source===service);
    const args=structuredClone(input);
    const summary={service,operation,label:c.label,args};
    if(c.kind){
      check(!item);
      const plan=c.adapter.prepare(operation,args);
      return {summary:{...summary,target:plan.target,kind:c.kind},run:async signal=>{
        check(live(c));const result=await c.adapter.execute(plan,signal);
        check(live(c)&&!signal.aborted);return result;
      }};
    }
    check(c.write);
    const plan=prepareNative(service,operation,args,item?.id);
    const target=plan.method+' '+plan.url;
    if(item)summary.title=item.title;
    return {summary:{...summary,target,kind:'native'},run:async signal=>{
      const data=await api(c,plan.url,{method:plan.method,headers:{...c.headers,'Content-Type':'application/json'},
        body:JSON.stringify(plan.body)},signal);
      const newId=operation==='create'&&['notion','sheets','docs','slides'].includes(service)?
        data.spreadsheetId||data.documentId||data.presentationId||data.id:undefined;
      return {ok:true,...(newId?{created:{id:newId,title:args.title}}:{}),...(data.updatedRange||data.updates?.updatedRange?{range:data.updatedRange||data.updates.updatedRange}:{}),
        ...(data.spreadsheetUrl||data.url||data.htmlLink?{url:clean(data.spreadsheetUrl||data.url||data.htmlLink,1000)}:{})};
    }};
  }
  return {discover:url=>discoverOAuth(url,externalRequest),connect,disconnect,available,describe,search,read,prepare,catalog,close(){for(const k of connections.keys())disconnect(k)}};
}
