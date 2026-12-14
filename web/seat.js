const $=q=>document.querySelector(q), key=location.hash.slice(1);
history.replaceState(null,'',location.pathname);
let ws,last=0,job,names,expires,ended=false;
const pending=new Map();
const status=text=>$('#status').textContent=text;
function send(op,data,done){
  if(ws.readyState!==1)return status('연결이 끊어졌습니다.');
  const message={id:crypto.randomUUID(),op,...data};
  pending.set(message.id,{message,done});
  ws.send(JSON.stringify(message));
}
function clear(){
  job=null;$('#answer').reset();$('#proposal').hidden=true;$('#answer').hidden=true;
  $('#title').textContent='호출 대기 중';$('#request').textContent='새 요청이 도착하면 여기에 표시됩니다.';
}
function show(m){
  if(job?.job!==m.job)clear();
  job=m;$('#title').textContent=(names[m.from]||'사용자')+'의 요청';
  $('#request').textContent=m.prompt;$('#answer').hidden=false;$('#sharing').hidden=m.from==='user';
}
$('#start').onsubmit=e=>{
  e.preventDefault();
  send('post',{to:[$('#to').value],text:$('#ask').value},()=>{$('#ask').value='';status('호출을 제안했습니다. 사용자 승인을 기다립니다.')});
};
$('#next').onchange=()=>$('#proposal').hidden=!$('#next').value;
$('#answer').onsubmit=e=>{
  e.preventDefault();
  const op=e.submitter.value, to=op==='finish'?$('#next').value:'';
  if(!job)return;
  if(to&&!$('#handoff').value.trim())return status('다음 담당에게 보낼 내용을 입력하세요.');
  const id=job.job;
  send(op,{job:id,attempt:job.attempt,text:$('#result').value,share:$('#share').value,to:to?[to]:[],prompt:$('#handoff').value},()=>{
    if(job?.job!==id)return;
    if(op==='finish'){clear();status('결과를 제출했습니다.')}
    else{$('#result').value='';$('#share').value='';status('진행 상황을 공유했습니다.')}
  });
};
function connect(){
  ws=new WebSocket(location.origin.replace(/^http/,'ws')+'/ws');
  ws.onopen=()=>ws.send(JSON.stringify({type:'hello',key,after:last}));
  ws.onmessage=e=>{
    const m=JSON.parse(e.data);
    switch(m.type){
      case 'welcome':
        names=m.roster;expires=m.expires;
        $('#name').textContent=names[m.actor]+' · 참여자 연결';
        if(!$('#to').options.length)for(const [id,name] of Object.entries(names))if(id!==m.actor){
          $('#next').add(new Option(name,id));$('#to').add(new Option(name,id));
        }
        status('연결됨 · '+new Date(expires).toLocaleTimeString('ko')+'까지');
        $('#panel').hidden=false;
        if(!job)clear();
        for(const {message} of pending.values())ws.send(JSON.stringify(message));
        break;
      case 'offer':send('ack',{job:m.job,attempt:m.attempt},()=>show(m));break;
      case 'idle':clear();break;
      case 'resume':show(m);break;
      case 'cancel':if(m.job===job?.job){clear();status('이 호출은 중단되었습니다.')}break;
      case 'return':{
        if(m.seq<=last)return;
        last=m.seq;
        const p=document.createElement('p');
        p.textContent=names[m.sender]+' · '+(m.stage==='finish'?'완료':'진행')+' · '+m.text;
        $('#returns').prepend(p);break;
      }
      case 'error':status(m.error);pending.delete(m.id);break;
      case 'ok':pending.get(m.id)?.done?.();pending.delete(m.id);break;
    }
  };
  ws.onclose=e=>{
    $('#panel').hidden=true;
    if(e.code===1008||!expires||Date.now()>=expires||ended){
      $('#name').textContent='참여 연결 종료';status('발급한 링크와 만료 시간, 중복 접속을 확인하세요.');
    }else{status('다시 연결하는 중입니다.');setTimeout(connect,1200)}
  };
}
window.addEventListener('pagehide',()=>{ended=true;ws.close()});
connect();
