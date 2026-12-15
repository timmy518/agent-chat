// The owner configures the three providers on loopback. No service token,
// OAuth verifier or raw provider response belongs in a job or presence event.
import {createServer} from 'node:http';
import {randomBytes,createHash,randomUUID} from 'node:crypto';
import {check} from './core.js';

export const providers=['notion','gmail','naver'];
const scope='https://www.googleapis.com/auth/gmail.readonly';
const random=()=>randomBytes(32).toString('base64url');
const clean=(s,n=400)=>String(s??'').replace(/\0/g,'').trim().slice(0,n);
const secret=s=>typeof s==='string'&&/^[\x21-\x7e]{5,4096}$/.test(s);
const strip=s=>clean(s,300000).replace(/<[^<>]*>/g,' ').replace(/&(amp|lt|gt|quot|#39|nbsp);/g,
  (_,k)=>({amp:'&',lt:'<',gt:'>',quot:'"','#39':"'",nbsp:' '})[k]).replace(/\s+/g,' ').trim();
const rich=a=>a?.map(x=>x.plain_text??'').join('')??'';
const notionTitle=p=>rich(Object.values(p.properties??{}).find(x=>x.type==='title')?.title);
const gmail='https://gmail.googleapis.com/gmail/v1/users/me';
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
async function limitedJson(response){
  if(!response.ok){await response.body?.cancel();throw Error('Provider declined request')}
  const parts=[];let size=0;
  for await(const chunk of response.body){
    size+=chunk.length;check(size<=6*1024*1024);
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
export function createServices({request=fetch,now=Date.now,changed=()=>{}}={}){
  const connections=new Map();
  const live=c=>connections.get(c.service)===c&&!c.stop.signal.aborted&&c.expires>now();
  function disconnect(service){
    const c=connections.get(service);
    if(!c)return;
    connections.delete(service);clearTimeout(c.timer);c.stop.abort();c.listener?.close();
    changed(service);
  }
  async function api(c,url,options={},signal){
    check(live(c));
    const combined=AbortSignal.any([c.stop.signal,AbortSignal.timeout(12000),...(signal?[signal]:[])]);
    const response=await request(url,{redirect:'error',...options,signal:combined});
    if(response.status===401&&live(c))disconnect(c.service);
    const result=await limitedJson(response);
    check(live(c)&&!combined.aborted);return result;
  }
  async function google(c,id,clientSecret){
    check(typeof id==='string'&&/^[a-zA-Z0-9_-]{5,200}\.apps\.googleusercontent\.com$/.test(id));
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
        const data=await api(c,'https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({
          client_id:id,...(clientSecret?{client_secret:clientSecret}:{}),redirect_uri:redirect,code,code_verifier:verifier,grant_type:'authorization_code'
        })});
        check(secret(data.access_token)&&data.scope?.split(' ').includes(scope)&&Number(data.expires_in)>10);
        c.headers={Authorization:'Bearer '+data.access_token};
        const profile=await api(c,gmail+'/profile',{headers:c.headers});
        check(live(c)&&profile.emailAddress);
        c.label=clean(profile.emailAddress,150);
        c.expires=now()+Math.min(3600,Math.floor(Number(data.expires_in)-10))*1000;
        clearTimeout(c.timer);c.timer=setTimeout(()=>{if(connections.get('gmail')===c)disconnect('gmail')},c.expires-now());
        c.ready=true;changed('gmail');
        res.end('Gmail connected. Return to Agent Chat. / Gmail 연결이 완료되었습니다. Agent Chat으로 돌아가세요.');
      }catch{
        if(claimed&&connections.get('gmail')===c)disconnect('gmail');
        deny();
      }
    });
    await new Promise((resolve,reject)=>{
      listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);
    });
    if(!live(c)){listener.close();throw Error('Cancelled')}
    redirect='http://127.0.0.1:'+listener.address().port+'/';
    c.timer=setTimeout(()=>{if(connections.get('gmail')===c)disconnect('gmail')},300000);
    return 'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({
      client_id:id,redirect_uri:redirect,response_type:'code',scope,access_type:'online',prompt:'select_account',
      code_challenge:challenge,code_challenge_method:'S256',state
    });
  }
  async function connect({service,id,key}){
    check(providers.includes(service)&&!connections.has(service));
    const c={service,connection:randomUUID(),stop:new AbortController(),expires:Infinity,ready:false};
    connections.set(service,c);
    try{
      if(service==='gmail')return {authorize:await google(c,id,key)};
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
      [service,{connection:c.connection,ready:c.ready,label:c.label,expires:Number.isFinite(c.expires)?c.expires:undefined}]));
  }
  async function search(service,query,signal){
    check(available(service)&&typeof query==='string'&&query.trim().length>0&&query.length<=300);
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
    const list=await api(c,gmail+'/messages?'+new URLSearchParams({q:query.trim(),maxResults:6}),{headers},signal);
    return Promise.all((list.messages??[]).slice(0,6).map(async({id})=>{
      check(/^[a-zA-Z0-9_-]{1,100}$/.test(id));
      const m=await api(c,gmail+'/messages/'+id+'?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date',{headers},signal);
      return {id,title:textHeader(m,'subject'),detail:[textHeader(m,'from'),textHeader(m,'date')].join(' · ')};
    }));
  }
  async function read(service,id,signal){
    check(available(service)&&typeof id==='string'&&/^[\w-]{1,100}$/.test(id));
    const c=connections.get(service),{headers}=c;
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
  return {connect,disconnect,available,describe,search,read,close(){for(const k of connections.keys())disconnect(k)}};
}
