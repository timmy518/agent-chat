import {randomBytes,randomUUID} from 'node:crypto';
import {WebSocketServer} from 'ws';
import {serviceOf} from './web/accounts.js';
import {framed,matchReply} from './clients.js';
import {check} from './core.js';

// This socket has no access to the owner/worker command channel. Only an
// unexpired invitation can attach a tab, once, to its original Duet slot.
export function chromeTabs(changed,{ttl=300000}={}){
  const invitations=new Map();
  const sockets=new WebSocketServer({noServer:true,maxPayload:128*1024,perMessageDeflate:false});

  function open(agent,origin,closed,wakeOnly=false){
    check(serviceOf(agent)==='duet');
    const token=randomBytes(32).toString('base64url');
    const expires=Date.now()+ttl;
    let socket,pending,ended=false;
    const expiry=setTimeout(closeExpired,ttl);
    function closeExpired(){
      if(invitations.delete(token))closed();
    }
    function close(){
      ended=true;
      clearTimeout(expiry);invitations.delete(token);
      pending?.finish(new Error('Tab disconnected'));
      socket?.close();
    }
    function request(type,fields,signal){
      signal.throwIfAborted();
      check(!ended&&socket?.readyState===1&&!pending);
      const id=randomUUID();
      return new Promise((resolve,reject)=>{
        function finish(error,result){
          signal.removeEventListener('abort',abort);
          pending=null;
          if(error)reject(error);else resolve(result);
        }
        function abort(){
          finish(signal.reason);
          if(socket.readyState===1)socket.send(JSON.stringify({type:'cancel',id}));
        }
        pending={id,type,finish};
        signal.addEventListener('abort',abort,{once:true});
        socket.send(JSON.stringify({type,id,...fields}));
      });
    }
    invitations.set(token,{agent,expires,wakeOnly,attach(s){
      clearTimeout(expiry);invitations.delete(token);
      socket=s;
      s.on('close',()=>{if(!ended)closed()});
      s.send(JSON.stringify({type:'paired',agent,...(wakeOnly?{wakeOnly:true}:{})}));
      changed();
      return m=>{
        // A late response after cancellation cannot complete the next request.
        if(!pending||m.id!==pending.id)return;
        if(m.type==='error')return pending.finish(new Error('Tab unavailable'));
        if(pending.type==='check'){
          check(m.type==='ready');pending.finish();
        }else if(pending.type==='wake'){
          check(m.type==='notified');pending.finish();
        }else{
          check(m.type==='reply'&&typeof m.line==='string');
          pending.finish(null,m.line);
        }
      };
    }});
    return {
      get paired(){return !!socket},
      invitation:()=>({code:[wakeOnly?'ACW1':'AC1',new URL(origin).port||'80',agent,token].join(':'),expires}),
      ready:()=>request('check',{},AbortSignal.timeout(10000)),
      wake(signal){check(wakeOnly);return request('wake',{},signal)},
      async ask(text,signal){
        check(!wakeOnly);
        const frame=framed(text);
        check(frame.body.length<=100000);
        const line=await request('ask',frame,signal);
        const result=matchReply(line,frame.marker);
        check(result);return result;
      },
      close
    };
  }
  function upgrade(req,socket,head,origin){
    if(req.headers.host!==new URL(origin).host||!/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin||'')||
      (!invitations.size)||sockets.clients.size>=128){socket.destroy();return}
    sockets.handleUpgrade(req,socket,head,s=>{
      let receive;
      const timeout=setTimeout(()=>s.terminate(),4000);
      s.alive=true;
      s.on('pong',()=>{s.alive=true});
      s.on('close',()=>clearTimeout(timeout));
      s.on('error',()=>s.terminate());
      s.on('message',(raw,binary)=>{
        if(s.readyState!==1)return;
        try{
          check(!binary);
          const m=JSON.parse(raw);
          if(receive)return receive(m);
          const invite=invitations.get(m.token);
          check(m.type==='hello'&&invite&&invite.agent===m.agent&&invite.expires>Date.now()&&invite.wakeOnly===(m.wakeOnly===true));
          clearTimeout(timeout);
          receive=invite.attach(s);
        }catch{s.close(1008)}
      });
    });
  }
  return {open,upgrade,sockets};
}
