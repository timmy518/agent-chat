// This page is a participant-only client for the same MCP tools as stdio.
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
  pending.clear();cursor=0;job=null;lastProposal=null;agent='';resetTools();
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
const appLabels={notion:'Notion',gmail:'Gmail',naver:L('네이버 검색','NAVER Search'),sheets:'Google Sheets',drive:'Google Drive',
  docs:'Google Docs',slides:'Google Slides',calendar:'Google Calendar',tasks:'Google Tasks',contacts:'Google Contacts'};
const appVerbs={create:L('새로 만들기','Create'),folder:L('폴더 생성','Create folder'),update:L('셀 수정','Update cells'),
  append:L('추가','Append'),draft:L('초안 저장','Save draft'),send:L('메일 발송','Send email'),add_slide:L('장표 추가','Add slide')};
let nextOffset,lastProposal,inputs=[],refs=new Map();
function resetActions(){
  $('actions').hidden=true;$('actions').open=false;
  $('pickTool').hidden=$('execute').hidden=$('toolStatus').hidden=true;
  $('rangeLabel').hidden=true;
  refs.clear();inputs=[];nextOffset=undefined;
  for(const id of ['appService','appOperation','toolInputs','toolSchema','toolRef'])$(id).replaceChildren();
}
function appChanged(){
  $('pickTool').hidden=$('execute').hidden=true;
  $('appOperation').replaceChildren();$('toolInputs').replaceChildren();
  nextOffset=undefined;
}
$('appService').onchange=appChanged;
$('appOperation').onchange=()=>{$('execute').hidden=true};
$('source').onchange=()=>{
  $('rangeLabel').hidden=$('source').value!=='sheets';$('matches').replaceChildren();
};
async function listActions(offset=0){
  if(!offset)appChanged();
  const service=$('appService').value;
  const data=await call('catalog',{service,job_id:job.job_id,offset});
  if($('appService').value!==service)return;
  for(const tool of data.tools){
    const label=data.kind==='native'?appVerbs[tool.name]||tool.name:tool.name;
    $('appOperation').add(new Option(label,tool.name));
  }
  nextOffset=data.next;$('moreTools').hidden=!nextOffset;
  $('pickTool').hidden=!$('appOperation').options.length;
}
action('listTools',()=>listActions(),true);
action('moreTools',()=>listActions(nextOffset));
function targets(){
  const prior=$('toolRef').value;
  $('toolRef').replaceChildren(new Option(L('위에서 검색한 항목 선택','Select a result from search above'),''));
  for(const item of refs.get($('appService').value)||[])if(item.ref)$('toolRef').add(new Option(item.title+' · '+(item.detail||''),item.ref));
  if(prior)$('toolRef').value=prior;
}
action('pickTool',async()=>{
  const service=$('appService').value,operation=$('appOperation').value;
  const {tool,kind}=await call('catalog',{job_id:job.job_id,service,operation});
  if($('appService').value!==service||$('appOperation').value!==operation)return;
  $('toolSchema').textContent=[tool.method?tool.method+' '+tool.path:operation,tool.description,
    tool.schema?JSON.stringify(tool.schema,null,2):''].filter(Boolean).join('\n');
  $('refField').hidden=!tool.requires_ref;$('toolRef').required=!!tool.requires_ref;targets();
  $('toolInputs').replaceChildren();inputs=[];
  const names={text:L('본문','Text'),subject:L('제목','Subject'),to:L('받는 사람','To'),title:L('제목','Title'),
    range:L('셀 범위','A1 range'),values:L('셀 값 · JSON 행 배열','Values · JSON rows'),notes:L('메모','Notes'),
    email:L('메일 주소','Email'),name:L('이름','Name'),start:L('시작','Start'),end:L('종료','End')};
  function field(key,label,example,json){
    const row=document.createElement('label'),title=document.createElement('span');
    title.textContent=label;
    const node=document.createElement(json||key==='text'?'textarea':'input');
    node.id='arg-'+key;node.required=true;node.spellcheck=false;
    if(json){node.rows=5;node.value=JSON.stringify(example??{},null,2)}
    else {node.placeholder=example;if(key==='to'||key==='email')node.type='email'}
    inputs.push({node,key,json});row.append(title,node);$('toolInputs').append(row);
  }
  if(kind==='native')for(const [key,v] of Object.entries(tool.example))field(key,names[key]||key,v,typeof v!=='string');
  else field('input',L('입력값 · JSON','Input · JSON'),tool.example,true);
  $('execute').hidden=false;
},true);
function showResult(data){
  const labels={pending:L('관리자 승인 대기','Awaiting approval'),approved:L('실행 완료','Executed'),running:L('처리 중','Running'),
    denied:L('거절됨','Denied'),expired:L('승인 시간 만료','Approval expired'),unconfirmed:L('실행 결과 미확인 · 재전송하지 마세요.','Unconfirmed. Do not resend.')};
  const created=data.result?.created;
  if(created?.ref&&lastProposal){
    const list=refs.get(lastProposal.service)||[];
    if(!list.some(r=>r.ref===created.ref))list.unshift(created);
    refs.set(lastProposal.service,list);targets();
  }
  $('dataOutput').textContent=[labels[data.state]||data.state,data.result?.text??(data.result?JSON.stringify(data.result):''),
    data.result?.partial?L('일부 내용만 표시됩니다.','Partial result.'):''].filter(Boolean).join('\n');
}
action('execute',async()=>{
  const service=$('appService').value,operation=$('appOperation').value;
  let input={};
  for(const {node,key,json} of inputs){
    const value=json?JSON.parse(node.value):node.value;
    if(key==='input')input=value;else input[key]=value;
  }
  const request_id=crypto.randomUUID();
  const proposal={service,job_id:job.job_id,request_id};
  const data=await call('propose',{...proposal,operation,input,...(!$('refField').hidden?{ref:$('toolRef').value}:{})});
  lastProposal=proposal;
  $('toolStatus').hidden=false;$('execute').hidden=true;$('toolInputs').replaceChildren();inputs=[];
  showResult(data);
},true);
action('toolStatus',async()=>showResult(await call('result',lastProposal)));
function resetTools(){
  resetActions();
  $('resources').hidden=true;$('resources').open=false;
  for(const id of ['matches','control','source','dataOutput'])$(id).replaceChildren();
  $('openPage').reset();$('openPage').hidden=true;
  $('findSource').reset();$('interact').reset();$('interact').hidden=$('valueLabel').hidden=true;
}
function showTools(task){
  resetTools();
  if(!task||task.job_id!==lastProposal?.job_id)lastProposal=null;
  const allowed=task?.resources??[];
  if(!allowed.length)return;
  $('resources').hidden=false;$('resources').open=true;
  for(const id of allowed)if(appLabels[id])$('source').add(new Option(appLabels[id],id));
  for(const app of task.apps??[])if(app.actions)$('appService').add(new Option(appLabels[app.service]||app.name+' · '+app.kind.toUpperCase(),app.service));
  $('findSource').hidden=!$('source').options.length;
  $('rangeLabel').hidden=$('source').value!=='sheets';
  $('actions').hidden=!$('appService').options.length;
  $('actions').open=!$('actions').hidden&&$('findSource').hidden;
  $('toolStatus').hidden=!lastProposal;
  $('webTools').hidden=!allowed.includes('browser');
}
action('findSource',async()=>{
  const service=$('source').value;
  $('matches').replaceChildren();$('dataOutput').textContent='';
  $('openPage').hidden=$('interact').hidden=true;
  const {results}=await call('search',{job_id:job.job_id,service,query:$('query').value});
  refs.set(service,results);if($('appService').value===service)targets();
  if(!results.length)$('dataOutput').textContent=L('검색 결과가 없습니다.','No results.');
  for(const item of results){
    const row=document.createElement('p');
    row.textContent=[item.title,item.detail,item.url].filter(Boolean).join(' · ');
    if(item.ref){
      const b=document.createElement('button');b.type='button';b.textContent=L('본문 읽기','Read text');
      b.onclick=async()=>{
        if(busy)return;
        lock(true);
        try{
          const data=await call('read',{job_id:job.job_id,service,ref:item.ref,...(service==='sheets'&&$('cellRange').value?{range:$('cellRange').value}:{})});
          $('dataOutput').textContent=data.text+(data.partial?L('\n일부 본문만 표시됩니다.','\nPartial text.'):'');
        }catch{status(L('권한과 작업을 확인하세요.','Check the grant and task.'))}finally{lock(false)}
      };
      row.append(b);
    }
    $('matches').append(row);
  }
},true);
function updateOperation(){
  const field=$('control').selectedOptions[0]?.dataset.kind==='field';
  for(const o of $('operation').options)o.disabled=!field&&o.value!=='click';
  if(!field)$('operation').value='click';
  $('valueLabel').hidden=$('operation').value!=='fill';
}
$('control').onchange=$('operation').onchange=updateOperation;
async function browserTool(action,args={}){
  const data=await call('browser',{job_id:job.job_id,action,...args});
  if(data.state){
    const labels={pending:L('관리자 승인 대기','Awaiting approval'),approved:L('승인됨 · 다시 읽어 주세요.','Approved. Read the page again.'),
      denied:L('거절됨','Denied'),expired:L('만료됨','Expired'),unconfirmed:L('결과를 확인하세요.','Check the result.'),idle:L('요청 없음','No request'),running:L('처리 중','Running')};
    $('dataOutput').textContent=labels[data.state]||data.state;return;
  }
  $('matches').replaceChildren();$('openPage').reset();
  $('openPage').hidden=false;$('targetURL').placeholder=data.origin+'/';
  $('dataOutput').textContent=[data.origin,data.title,data.text].join('\n');
  $('control').replaceChildren();$('interact').reset();
  for(const item of data.controls){
    const option=new Option(item.label||L('입력란','Field'),item.ref);option.dataset.kind=item.kind;
    $('control').add(option);
  }
  $('interact').hidden=!data.controls.length;updateOperation();
}
for(const [id,op] of [['observe','read'],['up','up'],['down','down'],['approval','status']])action(id,()=>browserTool(op));
action('openPage',async()=>{
  await browserTool('open',{value:$('targetURL').value});$('openPage').hidden=$('interact').hidden=true;
},true);
action('interact',async()=>{
  const op=$('operation').value;
  await browserTool(op,{ref:$('control').value,...(op==='fill'?{value:$('value').value}:{})});
  $('openPage').hidden=$('interact').hidden=true;$('value').value='';
},true);
function show(task){
  showTools(task);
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
