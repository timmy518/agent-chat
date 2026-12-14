import {T,en,translateStatic,localRoster} from './lang.js';
translateStatic(document);
const $=q=>document.querySelector(q), secret=location.hash.slice(1);
history.replaceState(null,'','/');
const error=e=>$('#status').textContent=T(e.message);
const request=async(path,data)=>{
  const res=await fetch(path,{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(data)});
  const v=await res.json();
  if(!res.ok)throw Error(v.error);
  return v;
};
try{
  const task=await request('/task',{});task.roster=localRoster(task.roster);
  $('h1').textContent=(task.roster[task.from]||T('사용자'))+' → '+task.roster[task.recipient];
  $('#request').textContent=task.prompt;
  $('#status').textContent=T('이 호출에만 답할 수 있습니다. 만료 시각 ')+new Date(task.deadline).toLocaleTimeString(en?'en':'ko');
  for(const [id,name] of Object.entries(task.roster))if(id!==task.recipient)$('#to').add(new Option(name,id));
  $('#to').disabled=task.probe;$('button[value=progress]').hidden=task.probe;
  $('#to').onchange=()=>$('#next').hidden=!$('#to').value;
  $('#summary').hidden=task.from==='user';
  $('form').hidden=false;
  $('form').onsubmit=async e=>{
    e.preventDefault();
    const op=e.submitter.value, to=$('#to').value;
    if(op==='finish'&&to&&!$('#handoff').value.trim())return error(Error(T('다음 담당에게 보낼 요청을 작성하세요.')));
    const buttons=[...document.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
    try{
      await request('/reply',{op,id:crypto.randomUUID(),text:$('#answer').value,share:$('#share').value,to:op==='finish'&&to?[to]:[],prompt:$('#handoff').value});
      if(op==='finish'){
        $('form').hidden=true;$('#request').textContent='';$('#status').textContent=T('결과를 전달했습니다.');
      }else{$('#answer').value='';$('#status').textContent=T('진행 상황을 공유했습니다.')}
    }catch(e){error(e)}
    finally{buttons.forEach(b=>b.disabled=false)}
  };
}catch(e){$('h1').textContent=T('회신 페이지를 열 수 없습니다');error(e)}
