// Chrome serializes this function into the top document's isolated world.
// It receives no pairing token and has no network or storage responsibilities.
export function attach(url,name){
  if(location.href!==url||window!==top)return 'invalid';
  if(globalThis.agentChatDuet)return 'busy';
  globalThis.agentChatDuet=true;
  let port,job,closed=false;
  const timer=setTimeout(close,15000);
  const moved=()=>{if(location.href!==url)close()};
  addEventListener('pagehide',close);
  navigation.addEventListener('currententrychange',moved);
  chrome.runtime.onConnect.addListener(connect);

  function close(){
    if(closed)return;
    closed=true;
    clearTimeout(timer);
    stop();
    chrome.runtime.onConnect.removeListener(connect);
    removeEventListener('pagehide',close);
    navigation.removeEventListener('currententrychange',moved);
    delete globalThis.agentChatDuet;
    port?.disconnect();
  }
  function connect(channel){
    if(channel.name!==name||channel.sender?.id!==chrome.runtime.id)return;
    if(location.href!==url)return close();
    clearTimeout(timer);
    chrome.runtime.onConnect.removeListener(connect);
    port=channel;
    port.onDisconnect.addListener(close);
    port.onMessage.addListener(receive);
    port.postMessage({type:'attached'});
  }
  function stop(){
    clearTimeout(job?.timer);
    job=null;
  }
  function finish(type,line){
    const {id}=job;
    stop();
    port.postMessage(line?{type,id,line}:{type,id});
  }
  function check(ok){
    if(!ok)throw Error();
  }
  function visible(e){
    const rect=e.getBoundingClientRect();
    return rect.width>0&&rect.height>0&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&
      !e.closest('[inert],[aria-hidden="true"]');
  }
  function editor(){
    const fields=[...document.querySelectorAll('textarea,[contenteditable="true"],[contenteditable="plaintext-only"],[contenteditable=""]')].filter(visible);
    const e=fields[0];
    check(fields.length===1&&!e.matches(':disabled,[readonly],[aria-disabled="true"],[aria-readonly="true"]'));
    check(e instanceof HTMLTextAreaElement||e.isContentEditable);
    return e;
  }
  const value=e=>e.isContentEditable?e.innerText:e.value;
  function empty(){
    const e=editor();
    check(e.isContentEditable?!e.textContent&&!e.querySelector('img,video,audio,svg,[contenteditable="false"]'):!e.value);
    return e;
  }
  function sendButton(field){
    const buttons=[...document.querySelectorAll('button,[role="button"]')].filter(b=>{
      const label=(b.getAttribute('aria-label')||b.innerText||b.title||'').trim();
      return /^(send( message)?|전송|보내기|메시지 (보내기|전송))$/i.test(label)&&visible(b);
    });
    check(buttons.length<=1);
    const b=buttons[0];
    if(!b)return;
    if(field.closest('form'))check(b.closest('form')===field.closest('form'));
    if(!b.matches(':disabled,[aria-disabled="true"]')&&getComputedStyle(b).pointerEvents!=='none')return b;
  }
  function fill(field,body){
    field.focus({preventScroll:true});
    check(empty()===field&&document.activeElement===field&&location.href===url);
    if(field.isContentEditable){
      const selection=getSelection();
      selection.collapse(field,0);
      check(document.execCommand('insertText',false,body));
    }else{
      const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;
      set.call(field,body);
      field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:body}));
    }
    check(value(field)===body);
  }
  function later(fn,ms){
    const current=job;
    job.timer=setTimeout(()=>{
      if(!current||job!==current)return;
      if(location.href!==url)return close();
      try{fn()}catch{if(job===current)finish('error')}
    },ms);
  }
  function prepare(){
    const {field,body}=job;
    check(editor()===field&&value(field)===body&&Date.now()<job.until);
    const button=sendButton(field);
    if(!button)return later(prepare,100);
    job.button=button;
    // Let the panel verify the request is still live right before submission.
    port.postMessage({type:'prepared',id:job.id});
  }
  function submit(){
    const {field,button,body}=job;
    check(button&&editor()===field&&value(field)===body&&sendButton(field)===button&&location.href===url);
    delete job.button;
    delete job.body;
    delete job.field;
    job.until=Date.now()+540000;
    button.click();
    if(job?.wake)return finish('notified');
    if(job)later(read,400);
  }
  function read(){
    const {marker,until}=job;
    check(Date.now()<until);
    const start=marker+' ',end=' END'+marker;
    const lines=document.body.innerText.split(/\r?\n/).map(s=>s.trim())
      .filter(s=>s.startsWith(start)&&s.endsWith(end));
    check(lines.length<=1);
    const line=lines[0];
    if(line){
      check(line.length<25000&&!!line.slice(start.length,-end.length).trim());
      if(job.last===line)return finish('reply',line);
    }
    job.last=line;
    later(read,500);
  }
  function receive(msg){
    if(location.href!==url)return close();
    if(msg.type==='cancel'){
      if(job?.id===msg.id)stop();
      return;
    }
    try{
      if(msg.type==='submit'){
        if(job?.id===msg.id)submit();
        return;
      }
      if(job)return close();
      job={id:msg.id};
      const field=empty();
      if(msg.type==='check')return finish('ready');
      const wake=msg.type==='wake';
      check(wake||msg.type==='ask'&&!document.body.innerText.includes(msg.marker));
      sendButton(field); // Refuse multiple candidate buttons before touching the draft.
      const body=wake?'Check agentchat_inbox once. If there is no pending request, stop.':msg.body;
      Object.assign(job,{field,body,marker:msg.marker,wake,until:Date.now()+4000});
      fill(field,body);
      if(job)later(prepare,80);
    }catch{if(job)finish('error')}
  }
  return 'ok';
}
