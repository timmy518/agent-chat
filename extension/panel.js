import {parseCode,validAsk,validId,validLine} from './protocol.js';
import {label} from './labels.js';

const $=selector=>document.querySelector(selector);
const lang=$('#lang'),form=$('form'),code=$('#code'),stop=$('#stop');
const [tab,documentId,name]=location.hash.slice(1).split('/');
history.replaceState(null,'',location.pathname);
const tabId=Number(tab);
let state='loading',channel,ws,timer,agent,port,task;
let closed=false,paired=false,armed=false,wakeOnly=false;
const seen=new Set(),markers=new Set();

function render(next=state){
  state=next;
  const t=key=>label(key,lang.value);
  document.documentElement.lang=lang.value;
  lang.setAttribute('aria-label',t('lang'));
  $('#title').textContent=t(state);
  $('#detail').textContent=t(state+'Text');
  $('#target').hidden=closed||state==='loading';
  const pairing=parseCode(code.value);
  const target=agent||pairing?.agent;
  $('#destination').textContent=target?'→ @'+target+' · 127.0.0.1:'+(port||pairing.port):'';
  form.hidden=closed||!['enter','bad'].includes(state);
  $('label').textContent=t('label');
  $('#connect').textContent=t('connect');
  $('#connect').disabled=!pairing;
  stop.hidden=!closed&&!ws;
  stop.textContent=t(closed?'close':'disconnect');
  $('#note').textContent=closed?'':t(wakeOnly||pairing?.wakeOnly?'wakeNote':'note');
  $('#note').hidden=closed;
}
function end(reason='offline'){
  if(closed)return;
  closed=true;
  clearTimeout(timer);
  code.value='';
  channel?.disconnect();
  ws?.close();
  render(reason);
}
function send(frame){
  if(closed||ws?.readyState!==WebSocket.OPEN)return end();
  ws.send(JSON.stringify(frame));
}
function request(msg){
  if(!paired){
    if(msg?.type!=='paired'||msg.agent!==agent||wakeOnly!==(msg.wakeOnly===true))return end('rejected');
    paired=true;
    clearTimeout(timer);
    return render(wakeOnly?'wakePaired':'paired');
  }
  if(!validId(msg?.id))return end();
  const {type,id,marker,body}=msg;
  if(type==='cancel'){
    if(task?.id===id){
      channel.postMessage({type,id});
      task=null;
      render(wakeOnly?(armed?'wakeReady':'wakePaired'):(armed?'ready':'paired'));
    }
    return;
  }
  // A replay, concurrent request or reused frame must never produce a second click.
  if(seen.has(id)||task||seen.size>=10000)return end();
  seen.add(id);
  if(type==='check'){
    task={type,id};
    armed=false;
    channel.postMessage({type,id});
  }else if(type==='wake'&&armed&&wakeOnly&&Object.keys(msg).length===2){
    task={type,id};
    channel.postMessage({type,id});
  }else if(type==='ask'&&!wakeOnly&&armed&&validAsk(msg)&&!markers.has(marker)){
    markers.add(marker);
    task={type,id,marker};
    render('working');
    channel.postMessage({type,id,marker,body});
  }else send({type:'error',id});
}
function response(msg){
  if(closed)return;
  if(state==='loading'&&msg?.type==='attached'){
    clearTimeout(timer);
    render('enter');
    code.focus();
    return;
  }
  if(!task||task.id!==msg?.id)return;
  const {id,type,marker}=task;
  if((type==='ask'||type==='wake')&&msg.type==='prepared'&&!task.submitted){
    if(ws.readyState!==WebSocket.OPEN)return end();
    task.submitted=true;
    return channel.postMessage({type:'submit',id});
  }
  if(type==='check'&&msg.type==='ready'){
    armed=true;
    send({type:'ready',id});
    render(wakeOnly?'wakeReady':'ready');
  }else if(type==='wake'&&wakeOnly&&task.submitted&&msg.type==='notified'){
    send({type:'notified',id});
    render('wakeReady');
  }else if(type==='ask'&&task.submitted&&msg.type==='reply'&&validLine(msg.line,marker)){
    send({type:'reply',id,line:msg.line});
    render('ready');
  }else{
    armed=false;
    send({type:'error',id});
    render(type==='check'?'checkFailed':'failed');
  }
  task=null;
}

lang.value=navigator.language.toLowerCase().startsWith('ko')?'ko':'en';
lang.onchange=()=>render();
code.oninput=()=>render(code.value&&!parseCode(code.value)?'bad':'enter');
stop.onclick=()=>closed?window.close():end();
form.onsubmit=e=>{
  e.preventDefault();
  if(closed||ws||form.hidden)return;
  const pairing=parseCode(code.value);
  if(!pairing)return render('bad');
  code.value='';
  ({agent,port}=pairing);
  wakeOnly=!!pairing.wakeOnly;
  try{
    ws=new WebSocket('ws://127.0.0.1:'+port+'/chrome');
    render('connecting');
    timer=setTimeout(()=>end('rejected'),12000);
    ws.onopen=()=>{
      send({type:'hello',agent,token:pairing.token,...(wakeOnly?{wakeOnly:true}:{})});
      pairing.token='';
    };
    ws.onmessage=event=>{
      if(closed)return;
      if(typeof event.data!=='string'||event.data.length>650000)return end();
      try{request(JSON.parse(event.data))}catch{end()}
    };
    ws.onerror=ws.onclose=()=>end(paired?'offline':'rejected');
  }catch{end('rejected')}
};
addEventListener('pagehide',()=>end());
render();
if(!Number.isSafeInteger(tabId)||tabId<=0||!documentId||!/^[a-zA-Z0-9_-]{1,128}$/.test(documentId)||!validId(name)){
  end(tab==='busy'?'busy':'invalid');
}else{
  chrome.tabs.onUpdated.addListener((id,change)=>{
    if(id===tabId&&(change.status==='loading'||change.url!==undefined||change.discarded))end();
  });
  chrome.tabs.onRemoved.addListener(id=>{if(id===tabId)end()});
  chrome.tabs.onReplaced.addListener((_,id)=>{if(id===tabId)end()});
  timer=setTimeout(()=>end('invalid'),10000);
  try{
    channel=chrome.tabs.connect(tabId,{documentId,name});
    channel.onDisconnect.addListener(()=>{void chrome.runtime.lastError;end()});
    channel.onMessage.addListener(response);
  }catch{end('invalid')}
}
