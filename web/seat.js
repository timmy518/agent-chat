import {T,en,translateStatic,localRoster} from './lang.js';
translateStatic(document);
import {draft,readReply} from './relay.js';
const $=q=>document.querySelector(q), key=location.hash.slice(1);
history.replaceState(null,'',location.pathname+location.search);
let actor,ws,last=0,job,names,expires,ended=false;
const pending=new Map();
const status=text=>$('#status').textContent=text;
function send(op,data,done){
  if(ws.readyState!==1)return status(T('연결이 끊어졌습니다.'));
  const message={id:crypto.randomUUID(),op,...data};
  pending.set(message.id,{message,done});
  ws.send(JSON.stringify(message));
}
function clear(){
  job=null;$('#answer').reset();$('#proposal').hidden=true;$('#answer').hidden=true;
  $('#title').textContent=T('호출 대기 중');$('#request').textContent=T('새 요청이 도착하면 여기에 표시됩니다.');
}
function show(m){
  if(job?.job!==m.job)clear();
  job=m;$('#next').disabled=m.probe;$('#answer button[value=progress]').hidden=m.probe;$('#parse').hidden=m.probe;
  $('#title').textContent=(names[m.from]||T('사용자'))+T(m.kind==='reflect'?'의 회신':'의 요청');
  $('#request').textContent=m.kind==='reflect'?[...new Set([m.request,m.question,m.prompt])].join('\n\n'):m.prompt;
  $('#answer').hidden=false;$('#sharing').hidden=(m.replyTo??m.from)==='user';
}
function update(roster){
  names=localRoster(roster);
  for(const [id,name] of Object.entries(names)){
    if(id===actor||[...$('#to').options].some(o=>o.value===id))continue;
    $('#next').add(new Option(name,id));$('#to').add(new Option(name,id));
  }
}
const task=()=>({id:job.job,target:actor,prompt:job.prompt});
$('#copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(job.probe?job.prompt:draft(task(),names));status(names[actor]+T(' 공식 앱에만 붙여 넣으세요.'))}
  catch{status(T('복사하지 못했습니다. 본문을 직접 옮겨 주세요.'))}
};
$('#parse').onclick=()=>{
  try{
    const parsed=readReply($('#result').value,task(),names);
    $('#result').value=parsed.text;$('#next').value=parsed.to;$('#handoff').value=parsed.prompt;
    $('#proposal').hidden=!parsed.to;
    status(T('호출 번호가 일치합니다. 다음 담당과 공유 내용을 확인하세요.'));
  }catch(e){status(e.message)}
};
$('#start').onsubmit=e=>{
  e.preventDefault();
  send('post',{to:[$('#to').value],text:$('#ask').value},()=>{$('#ask').value='';status(T('호출을 등록했습니다. 자율 협업 대상 외에는 승인을 기다립니다.'))});
};
$('#next').onchange=()=>$('#proposal').hidden=!$('#next').value;
$('#answer').onsubmit=e=>{
  e.preventDefault();
  const op=e.submitter.value, to=op==='finish'?$('#next').value:'';
  if(!job)return;
  if(/^ROOM\/1 /.test($('#result').value.trim()))return status(T('회신 형식 읽기에서 호출 번호를 확인하세요.'));
  if(to&&!$('#handoff').value.trim())return status(T('다음 담당에게 보낼 내용을 입력하세요.'));
  const id=job.job;
  send(op,{job:id,attempt:job.attempt,text:$('#result').value,share:$('#share').value,to:to?[to]:[],prompt:$('#handoff').value},()=>{
    if(job?.job!==id)return;
    if(op==='finish'){clear();status(T('결과를 제출했습니다.'))}
    else{$('#result').value='';$('#share').value='';status(T('진행 상황을 공유했습니다.'))}
  });
};
function connect(){
  ws=new WebSocket(location.origin.replace(/^http/,'ws')+'/ws');
  ws.onopen=()=>ws.send(JSON.stringify({type:'hello',key,after:last}));
  ws.onmessage=e=>{
    const m=JSON.parse(e.data);
    switch(m.type){
      case 'welcome':
        actor=m.actor;update(m.roster);expires=m.expires;
        $('#name').textContent=names[m.actor]+T(' · 참여자 연결');
        status(T('연결됨 · ')+new Date(expires).toLocaleTimeString(en?'en':'ko')+T('까지'));
        $('#panel').hidden=false;
        if(!job)clear();
        for(const {message} of pending.values())ws.send(JSON.stringify(message));
        break;
      case 'directory':update(m.roster);break;
      case 'offer':send('ack',{job:m.job,attempt:m.attempt},()=>show(m));break;
      case 'idle':clear();break;
      case 'resume':show(m);break;
      case 'cancel':if(m.job===job?.job){clear();status(T('이 호출은 중단되었습니다.'))}break;
      case 'return':{
        if(m.seq<=last)return;
        last=m.seq;
        const p=document.createElement('p');
        p.textContent=names[m.sender]+' · '+(m.stage==='finish'?T('완료'):T('진행'))+' · '+m.text;
        $('#returns').prepend(p);break;
      }
      case 'error':status(T(m.error));pending.delete(m.id);break;
      case 'ok':pending.get(m.id)?.done?.();pending.delete(m.id);break;
    }
  };
  ws.onclose=e=>{
    $('#panel').hidden=true;
    if(e.code===1008||!expires||Date.now()>=expires||ended){
      clear();$('#returns').replaceChildren();$('#start').reset();pending.clear();
      $('#name').textContent=T('참여 연결 종료');status(T('발급한 링크와 만료 시간, 중복 접속을 확인하세요.'));
    }else{status(T('다시 연결하는 중입니다.'));setTimeout(connect,1200)}
  };
}
window.addEventListener('pagehide',()=>{ended=true;ws.close()});
connect();
