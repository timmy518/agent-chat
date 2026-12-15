import agentChatPackage from './package.json' with {type:'json'};
import http from 'node:http';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {mcpOnly} from './web/accounts.js';
import {randomBytes,randomInt} from 'node:crypto';
import {WebSocketServer} from 'ws';
import {Room,check} from './core.js';
import {openProfile} from './profiles.js';
import {createBridges} from './bridge.js';
import {openClient} from './clients.js';
import {chromeTabs} from './chrome.js';
import {createReminders} from './wake.js';

const key=()=>randomBytes(32).toString('base64url');
const dotPages=new Map([
  ['/dot/','/dot.html'],['/dot/?lang=en','/dot.html'],['/dot/?lang=ko','/dot.html'],
  ['/dot/client.js','/dot.js'],['/dot/style.css','/chat.css']
]);

// An OS-assigned port on Windows can be rejected by Chrome and fetch (e.g.
// 10080). For automatic allocation choose from the dynamic/private range.
async function bind(server,port){
  for(let i=0;;i++){
    try{
      await new Promise((resolve,reject)=>{
        const done=()=>{server.off('error',fail);resolve()};
        const fail=error=>{server.off('listening',done);reject(error)};
        server.once('error',fail);
        server.listen(port===0?randomInt(49152,65536):port,'127.0.0.1',done);
      });
      return 'http://127.0.0.1:'+server.address().port;
    }catch(error){
      if(port!==0||i>=9||!['EACCES','EADDRINUSE'].includes(error.code))throw error;
    }
  }
}
function reply(res,body,status=200,type='application/json'){
  res.writeHead(status,{'Content-Type':type+'; charset=utf-8'});
  res.end(type==='application/json'?JSON.stringify(body):body);
}
function guard(req,res,origin){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self' "+(origin.startsWith('https:')?'wss':'ws')+"://"+new URL(origin).host+"; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
  check(req.headers.host===new URL(origin).host && (!req.headers.origin||req.headers.origin===origin));
}
async function body(req){
  check(req.method==='POST'&&req.headers['content-type']?.split(';')[0]==='application/json');
  const parts=[];let n=0;
  for await(const chunk of req){n+=chunk.length;check(n<=32768);parts.push(chunk)}
  return JSON.parse(Buffer.concat(parts).toString());
}
function serve(res,path,allowed){
  if(/^\/(?:index\.html|seat\.html|task\.html)?\?lang=(en|ko)$/.test(path))path=path.split('?')[0];
  if(!allowed.includes(path))return reply(res,{},404);
  const type=path.endsWith('js')?'text/javascript':path.endsWith('css')?'text/css':'text/html';
  reply(res,readFileSync(new URL('./web'+path,import.meta.url)),200,type);
}
function bearer(req){check(req.headers.authorization?.startsWith('Bearer '));return req.headers.authorization.slice(7)}
function send(s,p){
  if(s.readyState!==1)return;
  if(s.bufferedAmount>4*1024*1024){s.terminate();return}
  s.send(JSON.stringify(p));
}
export async function launch({port=0,portalPort=0,file=':memory:',mode='manual',enabled=[],limit=8,onStop,portalOrigin,profileLauncher=openProfile,connectors={},clientFactory=openClient,mcp=false,mcpLocal=false,dotWeb=false,agentTools=false,toolOptions={}}={}){
  if(agentTools)check((mcpLocal||mcp)&&mode==='manual','Agent tools require an MCP workspace');
  if(dotWeb)check(portalOrigin?mcp:mcpLocal,'Dot browser access requires local MCP or an HTTPS MCP portal');
  if(mcpLocal)check(mode==='manual','Local MCP is unavailable in demo mode');
  if(mcp)check(mode==='manual'&&portalOrigin&&new URL(portalOrigin).protocol==='https:'&&!new URL(portalOrigin).port,
    'MCP requires an HTTPS participant origin on port 443');
  const createParticipants=mcp||mcpLocal?(await import('./mcp.js')).createParticipants:null;
  if(portalOrigin){
    const origin=new URL(portalOrigin);
    check(mode==='manual'&&origin.protocol==='https:'&&origin.origin===portalOrigin&&Number.isInteger(portalPort)&&portalPort>0,
      '전용 HTTPS 주소와 고정 참여 포트를 함께 지정하세요.');
  }
  const room=new Room(file,{mode,enabled,limit,mcp:mcp||mcpLocal});
  const owner=key(), keys=Object.fromEntries([...room.enabled].map(id=>[id,key()]));
  const workers=new Map(),screens=new Set(),drafts=new Map(),wss=new WebSocketServer({noServer:true,maxPayload:32768});
  const broadcast=msg=>{for(const s of screens)send(s,msg)};
  const seats=new Map();
  const presence=()=>running&&broadcast({type:'presence',connected:[...workers.keys(),...bridges.connected(),...(participants?.connected()??[])],seats:[...seats.keys()],
    enabled:[...room.enabled],team:room.members(),bridges:bridges.describe(),mcp:participants?.describe(),reminders:reminders?.describe(),endpoints:Object.keys(connectors).filter(id=>connectors[id]?.url)});
  const chrome=chromeTabs(presence);
  const workspace=agentTools?(await import('./workspace.js')).createWorkspace(room,{
    ...toolOptions,joined:id=>!!participants?.connected().includes(id),
    notify:pending=>broadcast({type:'tool-state',pending})
  }):null;
  const participants=createParticipants?.(room,()=>{reminders?.refresh();presence()},{workspace});
  const reminders=mcp?createReminders(room,chrome,participants,presence):null;
  const dotSockets=dotWeb?new WebSocketServer({noServer:true,maxPayload:65536}):null;
  const localSockets=mcpLocal?new WebSocketServer({noServer:true,maxPayload:65536}):null;
  const bridges=createBridges(room,{changed:presence,open:(id,driver,closed)=>driver==='chrome'?
    chrome.open(id,url,closed):clientFactory(room.id,id,driver,connectors[id],closed)});
  function revoke(id){
    if(!seats.delete(id))return;
    if(room.members().includes(id))room.change(()=>{
      room.endTeam();room.event({type:'team',members:[]});
    });
    room.enabled.delete(id);
    const old=workers.get(id);
    if(old){workers.delete(id);old.close(1008)}
    const current=room.one("SELECT * FROM jobs WHERE target=? AND channel IN ('worker','seat') AND state IN ('offered','working')",id);
    if(current)room.change(()=>room.set(current,current.state==='working'?'uncertain':'queued','참여 링크가 종료되었습니다.'));
    presence();
  }
  const dispatch=()=>{
    bridges.dispatch();
    for(const [id,s] of workers){
      if(s.readyState!==1||seats.get(id)?.expires<=Date.now())continue;
      const offer=room.offer(id,seats.has(id)?'seat':'worker');
      if(offer)send(s,{type:'offer',...offer});
    }
  };
  let running=true,scheduled=false;
  room.notify=events=>{
    workspace?.sweep();participants?.notify();
    reminders?.refresh();
    for(const event of events){
      if(event.type==='team')presence();
      if(event.type==='account'){
        const update={type:'directory',roster:room.roster};
        broadcast(update);
        for(const worker of workers.values())send(worker,update);
      }
      broadcast({type:'event',event});
      if(event.type==='return'&&workers.has(event.recipient)&&!(seats.get(event.recipient)?.expires<=Date.now())&&event.assignedSeq>(seats.get(event.recipient)?.after??-1))
        send(workers.get(event.recipient),event);
      const j=event.job;
      if(j&&['cancelled','uncertain','done','expired'].includes(j.state)){
        if(j.state!=='done')bridges.cancel(j);
        drafts.delete(j.id);
        if(j.state!=='done'&&workers.has(j.target))send(workers.get(j.target),{type:'cancel',job:j.id});
      }
    }
    if(!scheduled){
      scheduled=true;
      queueMicrotask(()=>{scheduled=false;if(running)dispatch()});
    }
  };
  const portal=http.createServer(async(req,res)=>{
    try{
      if(req.url==='/mcp'&&mcp)return await participants.handle(req,res,portalURL,body);
      guard(req,res,portalURL);
      if(dotWeb&&req.method==='GET'&&req.url.startsWith('/dot/')){
        return serve(res,dotPages.get(req.url),['/dot.html','/dot.js','/chat.css']);
      }
      if(req.method==='GET')return serve(res,req.url.replace(/^\/(?=\?|$)/,'/task.html'),['/task.html','/task.js','/seat.html','/seat.js','/relay.js','/accounts.js','/lang.js','/chat.css']);
      const data=await body(req), j=room.ticket(bearer(req));
      check(!data?.to||data.to.length<=1);
      if(req.url==='/task')return reply(res,{...room.delivery(j),roster:room.roster,deadline:j.deadline});
      check(req.url==='/reply'&&['progress','finish'].includes(data.op));
      room.command(j.target,{...data,job:j.id},'ticket');
      reply(res,{ok:true});
    }catch{if(!res.headersSent)reply(res,{error:'회신할 수 없습니다. 링크 만료·취소·입력 내용을 확인하세요.'},400)}
  });
  const server=http.createServer(async(req,res)=>{
    try{
      guard(req,res,url);
      if(req.method==='GET'){
        if(req.url==='/qr.mjs')return reply(res,readFileSync(new URL('./node_modules/qrcode-generator/dist/qrcode.mjs',import.meta.url)),200,'text/javascript');
        if(req.url==='/health')return reply(res,{ok:true,version:agentChatPackage.version,mode,connected:workers.size+bridges.connected().length+(participants?.connected().length??0)});
        return serve(res,req.url.replace(/^\/(?=\?|$)/,'/index.html'),['/index.html','/chat.js','/studio.js','/accounts.js','/relay.js','/lang.js','/chat.css','/mcp-panel.js','/workbench.js','/connect-app.js','/platforms.js']);
      }
      const token=bearer(req),data=await body(req);
      if(token===owner){
        if(req.url==='/workspace-tools'&&workspace)return reply(res,await workspace.owner(data));
        if(req.url==='/mcp-reminder'&&reminders){
          check(participants.describe()[data.agent]?.expires===data.expires);
          return reply(res,await reminders.command(data.agent,data.action,url));
        }
        if(req.url==='/mcp-seats'&&participants){
          const {agent,action}=data;
          check(room.has(agent)&&!keys[agent]&&!seats.has(agent)&&!bridges.has(agent));
          if(action==='revoke'){
            if(data.expires!==undefined)check(participants.describe()[agent]?.expires===data.expires);
            participants.revoke(agent);return reply(res,{ok:true});
          }
          if(action==='issue-dot'&&dotWeb)return reply(res,{url:portalURL+'/dot/',...participants.issue(agent,'dot')});
          if(action==='issue-local'&&mcpLocal)return reply(res,participants.issue(agent,'local'));
          check(action==='issue'&&mcp);
          return reply(res,{url:portalURL+'/mcp',...participants.issue(agent)});
        }
        if(req.url==='/bridge'){
          const {agent,action,driver}=data;
          check(mode==='manual'&&room.has(agent)&&!mcpOnly(agent)&&!keys[agent]&&!seats.has(agent)&&!participants?.has(agent));
          if(action==='connect'){
            check(['app','endpoint','chrome'].includes(driver));
            const invitation=await bridges.connect(agent,driver);
            return reply(res,{ok:true,...invitation});
          }else if(action==='arm')await bridges.arm(agent);
          else if(action==='disconnect')await bridges.disconnect(agent);
          else check(false);
          return reply(res,{ok:true});
        }
        if(req.url==='/stop'){reply(res,{ok:true});setImmediate(()=>close());return}
        if(req.url==='/profile'){
          check(mode==='manual'&&room.has(data.agent)&&!mcpOnly(data.agent));
          await profileLauncher(room.id,data.agent);
          return reply(res,{ok:true});
        }
        if(req.url==='/seat'){
          const id=data.agent;
          check(mode==='manual'&&room.has(id)&&!mcpOnly(id)&&!keys[id]&&!bridges.has(id)&&!participants?.has(id));
          if(data.revoke===true){revoke(id);return reply(res,{ok:true})}
          check(!seats.has(id)&&!room.one("SELECT 1 FROM jobs WHERE target=? AND state IN ('queued','offered','working','uncertain')",id));
          const token=key(),expires=Date.now()+1800000;
          seats.set(id,{token,expires,after:room.one('SELECT coalesce(max(seq),0) n FROM log').n});
          room.enabled.add(id);presence();
          return reply(res,{url:portalURL+'/seat.html#'+token,expires});
        }
        check(req.url==='/issue'&&typeof data.job==='string');
        return reply(res,{url:portalURL+'/#'+room.issue(data.job)});
      }
      const agent=Object.keys(keys).find(id=>keys[id]===token);
      check(agent);
      if(req.url==='/v1/returns')return reply(res,room.returns(agent,data.after));
      if(req.url==='/v1/inbox'){
        check(!workers.has(agent));
        const j=room.one("SELECT * FROM jobs WHERE target=? AND channel='http' AND state IN ('offered','working')",agent);
        return reply(res,j?{...room.delivery(j),state:j.state}:room.offer(agent,'http')||null);
      }
      check(req.url==='/v1/action'&&!workers.has(agent));
      reply(res,room.command(agent,data,'http'));
    }catch{reply(res,{error:'요청 또는 인증 정보를 확인하세요.'},400)}
  });
  let url,portalURL;
  try{
    url=await bind(server,port);
    const portalLocal=await bind(portal,portalPort);
    portalURL=portalOrigin||portalLocal;
  }catch(e){server.close();portal.close();room.close();throw e}
  const mcpConfig=participants?{
    agentTools:!!workspace,
    local:mcpLocal?{command:process.execPath,args:[fileURLToPath(new URL('./mcp-stdio.js',import.meta.url)),new URL(url).port]}:undefined,
    dotWeb:dotWeb?portalURL+'/dot/':undefined,
    remote:mcp?portalURL+'/mcp':undefined
  }:undefined;
  for(const listener of [server,portal])listener.on('upgrade',(req,socket,head)=>{
    const guest=listener===portal;
    if(guest&&running&&dotSockets&&req.url==='/dot/socket'){
      if(req.headers.origin!==portalURL||req.headers.host!==new URL(portalURL).host||dotSockets.clients.size>=32){
        socket.destroy();return;
      }
      return dotSockets.handleUpgrade(req,socket,head,s=>{
        s.alive=true;s.on('pong',()=>{s.alive=true});participants.attach(s,'dot');
      });
    }
    if(!guest&&running&&localSockets&&req.url==='/mcp-stdio'){
      if(req.headers.origin!==undefined||req.headers.host!==new URL(url).host||localSockets.clients.size>=32){
        socket.destroy();return;
      }
      return localSockets.handleUpgrade(req,socket,head,s=>{
        s.alive=true;s.on('pong',()=>{s.alive=true});participants.attach(s);
      });
    }
    if(!guest&&running&&req.url==='/chrome')return chrome.upgrade(req,socket,head,url);
    const origin=guest?portalURL:url;
    if(req.url!=='/ws'||req.headers.host!==new URL(origin).host||(req.headers.origin&&req.headers.origin!==origin)){
      socket.destroy();return;
    }
    wss.handleUpgrade(req,socket,head,s=>{
      let actor='',start=Date.now(),count=0;
      s.alive=true;
      s.on('pong',()=>{s.alive=true});
      const authTimer=setTimeout(()=>s.terminate(),4000);
      s.on('error',()=>s.terminate());
      s.on('close',()=>{
        clearTimeout(authTimer);screens.delete(s);
        if(workers.get(actor)===s){workers.delete(actor);presence()}
      });
      s.on('message',raw=>{
        let m;
        try{
          if(Date.now()-start>1000){start=Date.now();count=0}
          if(++count>100){s.close(1008);return}
          m=JSON.parse(raw);
          if(!actor){
            check(m.type==='hello'&&typeof m.key==='string');
            actor=guest?[...seats.keys()].find(id=>seats.get(id)?.token===m.key&&seats.get(id).expires>Date.now()):
                m.key===owner?'user':Object.keys(keys).find(id=>keys[id]===m.key);
            check(actor);
            clearTimeout(authTimer);
            if(actor==='user'){
              screens.add(s);
              send(s,{type:'welcome',mode,roster:room.roster,remotePortal:!!portalOrigin,limit,room:room.id,enabled:[...room.enabled],mcpConfig,toolApprovals:workspace?.pending()});
              let after=m.room===room.id&&Number.isSafeInteger(m.after)&&m.after>=0?m.after:0;
              for(;;){
                const events=room.history(after,100);
                if(!events.length)break;
                send(s,{type:'history',events});after=events.at(-1).seq;
              }
              for(const [job,text] of drafts)send(s,{type:'draft',job,text});
              presence();send(s,{type:'ready'});
            }else{
              if(workers.has(actor)){s.close(1008);return}
              if(room.one("SELECT 1 FROM jobs WHERE target=? AND channel='http' AND state IN ('offered','working')",actor)){s.close(1008);return}
              workers.set(actor,s);send(s,{type:'welcome',actor,mode,roster:room.roster,expires:seats.get(actor)?.expires});presence();
              if(m.after!=null){
                let cursor=guest?Math.max(seats.get(actor).after,Number.isSafeInteger(m.after)?m.after:0):m.after;
                for(;;){
                  const batch=room.returns(actor,cursor,seats.get(actor)?.after??-1);
                  for(const notice of batch)send(s,notice);
                  if(batch.length<100)break;
                  cursor=batch.at(-1).seq;
                }
              }
              const j=room.one("SELECT * FROM jobs WHERE target=? AND channel IN ('worker','seat') AND state IN ('offered','working')",actor);
              if(j)send(s,{type:j.state==='working'?'resume':'offer',...room.delivery(j)});
              else if(guest)send(s,{type:'idle'});
              dispatch();
            }
            return;
          }
          if(actor!=='user')check(workers.get(actor)===s && (!guest||seats.get(actor)?.expires>Date.now()));
          if(guest&&m.to!=null)check(Array.isArray(m.to)&&m.to.length<=1);
          if(m.op==='draft'){
            const j=room.get(m.job);
            check(j&&j.target===actor&&j.state==='working'&&j.channel===(guest?'seat':'worker')&&m.attempt===j.attempts&&
              typeof m.text==='string'&&m.text.length<=4000&&j.deadline>Date.now());
            drafts.set(j.id,m.text);broadcast({type:'draft',job:j.id,text:m.text});return;
          }
          const value=room.command(actor,m,guest?'seat':'worker');
          send(s,{type:'ok',id:m.id,value});
        }catch(e){
          if(!actor||(!screens.has(s)&&workers.get(actor)!==s)){s.close(1008);return}
          send(s,{type:'error',id:m?.id,error:e.message});
        }
      });
    });
  });
  const timer=setInterval(()=>{
    participants?.tick();workspace?.sweep();
    room.tick();
    for(const [id,x] of seats)if(x.expires<=Date.now())revoke(id);
  },250);
  const sockets=()=>[...wss.clients,...chrome.sockets.clients,...(dotSockets?.clients??[]),...(localSockets?.clients??[])];
  const ping=setInterval(()=>{for(const s of sockets()){
    if(!s.alive)s.terminate();else{s.alive=false;s.ping()}
  }},15000);
  async function close(){
    if(!running)return;
    running=false;
    clearInterval(timer);clearInterval(ping);
    reminders?.close();
    participants?.close();
    for(const s of sockets())s.terminate();
    wss.close();dotSockets?.close();chrome.sockets.close();localSockets?.close();
    await Promise.all([bridges.close(),workspace?.close()]);
    await Promise.all([server,portal].map(v=>new Promise(resolve=>{v.close(resolve);v.closeAllConnections()})));
    room.close();onStop?.();
  }
  return {url,portalURL,owner,keys,room,close};
}
