// Connect one local client to one short-lived participant invitation. No owner key.
import {createInterface} from 'node:readline/promises';
import {randomUUID,createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import WebSocket from 'ws';
import {check} from './core.js';
import {openClient} from './clients.js';
import {decision,instruction} from './bridge.js';
import {serviceOf} from './web/accounts.js';

export function invitation(link){
  const u=new URL(link);
  check((u.protocol==='https:'||u.protocol==='http:'&&u.hostname==='127.0.0.1')&&!u.username&&!u.password&&
    u.pathname==='/seat.html'&&/^#[\w-]{43}$/.test(u.hash));
  return {key:u.hash.slice(1),socket:u.origin.replace(/^http/,'ws')+'/ws'};
}

// A guest must not claim a second account, handle an old job again or keep
// sending when its invitation expires. A fresh invitation starts a new session.
export function joinSeat(link,id,client,{onReady=()=>{}}={}){
  check(serviceOf(id));
  const {socket,key}=invitation(link);
  const ws=new WebSocket(socket,{maxPayload:131072,handshakeTimeout:8000});
  const pending=new Map();
  let active,accepted=false,error=false;
  const closed=new Promise(resolve=>{
    ws.once('close',()=>{
      active?.abort.abort();
      for(const entry of pending.values())entry.reject(Error('Disconnected'));
      pending.clear();resolve({error});
    });
  });
  const fail=()=>{error=true;ws.terminate()};
  const send=(op,body)=>new Promise((resolve,reject)=>{
    check(accepted&&ws.readyState===1);
    const id=randomUUID();pending.set(id,{resolve,reject});
    ws.send(JSON.stringify({op,...body,id}));
  });
  async function offer(d){
    check(accepted&&d.recipient===id&&!active);
    const abort=new AbortController(),ref={job:d.job,attempt:d.attempt};
    active={...ref,abort};
    try{
      await send('ack',ref);
      abort.signal.throwIfAborted();
      const response=await client.ask(d.probe?d.prompt:instruction(d),
        AbortSignal.any([abort.signal,AbortSignal.timeout(535000)]),d.probe);
      if(!abort.signal.aborted)await send('finish',{...ref,...(d.probe?{text:response}:decision(d,response))});
    }catch{
      if(!abort.signal.aborted)fail();
    }finally{active=null}
  }
  ws.on('open',()=>ws.send(JSON.stringify({type:'hello',key})));
  ws.on('error',fail);
  ws.on('message',raw=>{
    try{
      const m=JSON.parse(raw);
      if(m.type==='welcome'){
        check(!accepted&&m.actor===id&&m.expires>Date.now());
        accepted=true;onReady();return;
      }
      if(m.type==='resume')return fail();
      if(m.type==='offer'){offer(m).catch(fail);return}
      if(m.type==='cancel'&&active?.job===m.job)active.abort.abort();
      if(m.type==='ok'||m.type==='error'){
        const action=pending.get(m.id);pending.delete(m.id);
        if(m.type==='ok')action?.resolve(m.value);else action?.reject(Error('Command rejected'));
      }
    }catch{fail()}
  });
  return {closed,close:()=>ws.close(),post:(to,text)=>send('post',{to:[to],text})};
}

async function main(){
  const id=process.argv[2];
  check(serviceOf(id));
  // A pasted link is read on stdin, never stored in command history or argv.
  const rl=createInterface({input:process.stdin,output:process.stdout});
  let client,session;
  try{
    const link=(await rl.question('Private participant link / 참여 링크: ')).trim();
    const {socket}=invitation(link);
    const digest=createHash('sha256').update(socket).digest('hex');
    const room=[digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join('-');
    client=await openClient(room,id,'app',{},()=>session?.close());
    console.log(socket+' → '+id);
    const ok=await rl.question('Open the signed-in chat. Type YES to forward requests automatically.\n로그인된 채팅을 열고 자동 전송하려면 YES 입력: ');
    check(ok.trim()==='YES');
    await client.ready();
    session=joinSeat(link,id,client,{onReady:()=>console.log('Connected / 연결됨 · Ctrl+C')});
    rl.on('SIGINT',()=>session.close());
    const result=await session.closed;check(!result.error);
  }finally{
    rl.close();await client?.close?.();
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
  main().catch(()=>{console.error('Connection stopped. Check the link, account and chat. / 참여 링크, 계정, 채팅 창을 확인하세요.');process.exitCode=1});
