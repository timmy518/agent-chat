// This page is a participant-only client for the same six MCP tools as stdio.
// It keeps one socket and no persistent credentials. Never replay a write.
const $=id=>document.getElementById(id);
const en=new URLSearchParams(location.search).get('lang')==='en';
const L=(ko,english)=>en?english:ko;
document.documentElement.lang=en?'en':'ko';
if(en)for(const node of document.querySelectorAll('[data-en]'))node.textContent=node.dataset.en;
const status=text=>$('status').textContent=text;
const time=ms=>new Date(ms).toLocaleTimeString(en?'en-US':'ko-KR');
let ws,seq=0,cursor=0,job,agent='',busy=false;
const pending=new Map();
function reset(){
  ws?.close();ws=null;
  for(const entry of pending.values())entry.reject(Error('closed'));
  pending.clear();cursor=0;job=null;agent='';
  $('join').hidden=false;$('desk').hidden=$('leave').hidden=true;
  for(const form of document.forms)form.reset();
  for(const id of ['returns','request','title','expiry','next','to'])$(id).replaceChildren();
  $('summaries').hidden=true;document.querySelector('h1').textContent='ChatGPT Dot';
  status(L('연결이 끝났습니다. 코드와 접속 상태를 확인하세요. 이미 참가했다면 새 코드가 필요합니다.','Disconnected. Check the code and connection. If you already joined, ask for a new code.'));
}
function rpc(method,params){
  return new Promise((resolve,reject)=>{
    const id=++seq;
    ws.send(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
    pending.set(id,{resolve,reject});
  });
}
async function call(name,args={}){
  const res=await rpc('tools/call',{name:'agentchat_'+name,arguments:args});
  if(res.isError||!res.structuredContent)throw Error('unavailable');
  return res.structuredContent;
}
async function connect(code){
  const socket=ws=new WebSocket(location.origin.replace(/^http/,'ws')+'/dot/socket');
  socket.binaryType='arraybuffer';
  socket.onmessage=event=>{
    if(socket!==ws)return;
    const reply=JSON.parse(typeof event.data==='string'?event.data:new TextDecoder().decode(event.data));
    const entry=pending.get(reply.id);
    if(!entry)return;
    pending.delete(reply.id);
    if(reply.error)entry.reject(Error('rpc'));else entry.resolve(reply.result);
  };
  await new Promise((resolve,reject)=>{
    socket.onopen=resolve;
    socket.onclose=()=>{reject(Error('closed'));if(ws===socket)reset()};
  });
  await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'agent-chat-dot',version:'1'}});
  socket.send(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  const joined=await call('join',{code});
  agent=joined.agent;cursor=joined.cursor;
  document.querySelector('h1').textContent='ChatGPT Dot · @'+agent;
  $('expiry').textContent=L('참가 만료 ','Access expires ')+time(joined.expires);
  $('desk').hidden=$('leave').hidden=false;$('join').hidden=true;
}
function lock(value){
  busy=value;
  for(const button of document.querySelectorAll('button:not(#leave)'))button.disabled=value;
}
function action(id,fn,submit=false){
  $(id).addEventListener(submit?'submit':'click',async event=>{
    event.preventDefault();
    if(busy)return;
    lock(true);
    try{await fn()}
    catch{
      if(!agent)reset();
      else status(L('처리를 확인하지 못했습니다. 수신함과 입력 내용을 확인하세요. 자동 재전송하지 않습니다.','Not confirmed. Check your inbox and inputs. Nothing will be resent automatically.'));
    }finally{lock(false)}
  });
}
function chooseNext(){
  $('question').hidden=!$('next').value;
  $('prompt').required=!!$('next').value;
}
function updatePeers(peers){
  for(const id of ['next','to']){
    const select=$(id),before=select.value;
    select.replaceChildren(new Option(id==='next'?L('답변만 제출','Reply only'):L('계정 선택','Choose a seat'),''));
    for(const {id,automatic} of peers){
      select.add(new Option('@'+id+(automatic?L(' · 자율 협업',' · Team'):L(' · 승인 필요',' · Needs approval')),id));
    }
    if(peers.some(p=>p.id===before))select.value=before;
  }
  $('alone').hidden=!!peers.length;$('send').hidden=!peers.length;
  $('handoff').hidden=!peers.length||job?.probe||job?.remaining===0;
  if($('handoff').hidden)$('next').value='';
  chooseNext();
}
function show(task){
  if(task?.job_id!==job?.job_id)$('answer').reset();
  job=task;$('answer').hidden=!job;$('wait').hidden=!!job;
  $('sharing').hidden=!job||(job.replyTo??job.from)==='user';
  $('title').textContent=job?(job.from==='user'?L('관리자','Owner'):'@'+job.from)+' · '+L('회신 기한 ','Reply by ')+time(job.deadline):L('수신함','Inbox');
  $('request').textContent=!job?L('현재 배정된 요청이 없습니다.','No task assigned.'):job.kind==='reflect'?
    [L('내 과제','My assignment')+'\n'+job.request,L('보낸 질문','My question')+'\n'+job.question,L('받은 요약','Shared reply')+'\n'+job.prompt].join('\n\n'):job.prompt;
}
async function read(wait=false){
  status(wait?L('최대 25초 대기 중…','Waiting up to 25 seconds…'):L('확인 중…','Checking…'));
  const data=await call(wait?'wait':'inbox',wait?{cursor,timeout_sec:25}:{cursor});
  cursor=data.cursor;
  for(const item of data.returns){
    const p=document.createElement('p');p.textContent='@'+item.from+' · '+item.share;
    $('returns').prepend(p);$('summaries').hidden=false;
  }
  show(data.job);updatePeers((await call('peers')).peers);
  status(L('수신함 확인 완료','Inbox checked'));
}
action('join',async()=>{
  const code=$('code').value.trim();$('code').value='';
  if(!/^AC-JOIN-[\w-]{43}$/.test(code)){status(L('참가 코드를 확인하세요.','Check your join code.'));return}
  status(L('참가 중…','Joining…'));await connect(code);await read();
},true);
action('refresh',()=>read());
action('wait',()=>read(true));
$('next').onchange=chooseNext;
action('answer',async()=>{
  const next=$('next').value,share=$('share').value.trim();
  const result=await call('reply',{job_id:job.job_id,text:$('text').value,
    ...(!$('sharing').hidden&&share?{share}:{}),...(next?{next_to:next,next_prompt:$('prompt').value}:{})});
  show(null);chooseNext();
  status(next&&!result.jobs.length?L('답변을 제출했습니다. 호출 한도로 다음 질문은 보류됐습니다.','Reply submitted. Call limit reached, question held.'):L('답변을 제출했습니다.','Reply submitted.'));
},true);
action('send',async()=>{
  await call('send',{to:$('to').value,prompt:$('ask').value,request_id:crypto.randomUUID()});
  $('send').reset();status(L('질문을 등록했습니다. 팀 외부로 보내려면 관리자 승인이 필요합니다.','Request recorded. Delivery outside your team needs owner approval.'));
},true);
$('leave').onclick=reset;
window.addEventListener('pagehide',reset);
