import {T,en} from './lang.js';
import {serviceOf} from './accounts.js';

export function connectorFormats({command,args}){
  const json=JSON.stringify({mcpServers:{agent_chat:{command,args}}},null,2);
  const toml=['[mcp_servers.agent_chat]','command = '+JSON.stringify(command),'args = '+JSON.stringify(args)].join('\n');
  return {json,toml};
}

// Only the issuing dialog holds the one-use values. Presence messages never
// transport a code, Bearer key, or previously copied prompt.
export function mcpPanel({agent,label,config,current,reminder,box,dialog,button,el,local,back}){
  const sheet=el('section','mcpSetup'),status=el('p','info'),body=el('div');
  sheet.id='mcpPairing';sheet.dataset.agent=agent;
  status.setAttribute('role','status');
  const head=el('div','bar'),mode=el('select');
  mode.setAttribute('aria-label',T('연결 방식'));
  if(config.local)mode.add(new Option(T('이 PC'),'local'));
  if(config.remote)mode.add(new Option(T('원격 HTTPS'),'remote'));
  head.append(el('strong','',label),el('span','spacer'),mode);
  sheet.append(head,body,status,button(T('계정 관리'),back));
  box.replaceChildren(sheet);
  const visible=()=>sheet.isConnected&&dialog.open;
  const valid=entry=>entry&&entry.expires>Date.now();
  function clear(){
    for(const input of sheet.querySelectorAll('input,textarea'))input.value='';
    body.replaceChildren();
  }
  function link(text,value,secret=false){
    const copy=button(T(text),async()=>{
      if(!copy.isConnected||!visible())return;
      try{
        await navigator.clipboard.writeText(value);
        if(copy.isConnected)status.textContent=T('복사했습니다.');
      }catch{
        if(!copy.isConnected||!visible())return;
        const field=el('textarea');field.readOnly=true;field.value=value;
        field.setAttribute('aria-label',T(text));field.autocomplete='off';field.spellcheck=false;
        copy.after(field);field.select();field.onblur=()=>{field.value='';field.remove()};
        status.textContent=T('Ctrl+C로 선택한 코드를 복사하세요.');
      }
    },secret?'primary':'');
    return copy;
  }
  function step(n,title,hint){
    const card=el('section','mcpStep'),bar=el('div','bar');
    const line=el('div','bar');line.append(el('b','',String(n)),el('strong','',T(title)));
    card.append(line,el('p','info',T(hint)),bar);body.append(card);
    return bar;
  }
  let wakeKey;
  function reminderStep(entry){
    const state=reminder();
    if(state!=='pairing')wakeKey=null;
    const hint={
      pairing:'로그인한 Duet 탭에서 Agent Chat for Duet 확장에 ACW1 코드를 넣으세요. 채팅으로 보내지 마세요.',
      waiting:'같은 듀엣 계정인지 확인하고 입력란을 비우세요. 알림을 켜야 문구가 전송됩니다.',
      enabled:'새 요청을 6초 동안 가져가지 않으면 탭에 수신함 확인 문구를 한 번 보냅니다. 요청 본문과 키는 보내지 않습니다.',
      sent:'수신함 확인 문구를 전송했습니다. 실제 수신 여부는 작업 상태에서 확인하세요. 알림은 켜져 있습니다.',
      error:'전송 결과를 확인할 수 없어 알림을 멈췄습니다. 탭을 확인하고 해제한 뒤 다시 연결하세요.'
    }[state]||'원하면 열려 있는 듀엣 탭에 수신함 확인 문구만 보냅니다. 확장 창과 탭을 열어 두세요.';
    const bar=step(3,'Chrome 알림 · 선택 사항',hint);
    function action(op,label,cls=''){
      const btn=button(T(label),async()=>{
        btn.disabled=true;
        try{
          const out=await local('/mcp-reminder',{agent,action:op,expires:entry.expires});
          if(!visible()||current()?.expires!==entry.expires)return;
          if(out.code){
            wakeKey=out.code;
            if(reminder()==='pairing')render();
          }
        }catch{btn.disabled=false;status.textContent=T('진행 중인 작업, 듀엣 탭과 빈 입력란을 확인하세요.')}
      },cls);
      btn.dataset.reminder=op;bar.append(btn);
    }
    if(!state)action('pair','알림 탭 연결');
    if(state==='pairing'&&wakeKey)bar.append(link('알림 코드 복사',wakeKey,true));
    if(state==='waiting')action('arm','알림 켜기','primary');
    if(state)action('unpair','알림 탭 해제','danger');
  }
  function render(invite){
    if(!visible())return;
    const entry=current();
    clear();status.textContent='';
    if(entry)mode.value=entry.local?'local':'remote';
    mode.disabled=!!entry||mode.options.length<2;
    const here=mode.value==='local';
    if(!entry?.joined){
      if(here){
        const bar=step(1,'앱에 로컬 MCP 서버 추가','지원 앱의 MCP 설정에 한 번 등록하세요. 이 PC의 실행 경로와 포트만 복사합니다.');
        const {json,toml}=connectorFormats(config.local);
        bar.append(link('Claude용 JSON 복사',json),link('Codex용 TOML 복사',toml));
      }else{
        const bar=step(1,'앱에 원격 MCP 서버 추가','커넥터에 HTTPS 주소를 넣으세요. 발급 후 Bearer 키는 해당 계정의 인증 칸에만 붙여 넣으세요.');
        bar.append(link('주소 복사',config.remote));
        if(invite?.token)bar.append(link('Bearer 키 복사',invite.token));
      }
      const bar=step(2,'개인 대화에서 참가','코드는 5분 동안 한 번만 쓸 수 있습니다. 참가하면 이 자리의 요청을 최대 1시간 동안 읽고 답할 수 있습니다.');
      if(!entry){
        const issue=button(T('참가 코드 발급'),async()=>{
          issue.disabled=true;mode.disabled=true;
          try{
            const next=await local('/mcp-seats',{agent,action:here?'issue-local':'issue'});
            if(visible())sheet.received(next);
          }catch{
            if(visible()&&issue.isConnected){
              issue.disabled=false;mode.disabled=mode.options.length<2;
              status.textContent=T('진행 중인 작업이나 기존 연결을 먼저 확인하세요.');
            }
          }
        },'primary');
        issue.id='issueMcp';bar.append(issue);
      }else if(invite&&invite.expires===entry.expires&&valid(entry)){
        const prefix=en?'Call agentchat_join once using this code, then check agentchat_inbox. Do not repeat the code. ':'이 코드로 agentchat_join을 한 번 호출하고 agentchat_inbox를 확인해 줘. 코드는 다시 쓰지 마. ';
        const prompt=link('참가 문구 복사',prefix+invite.code,true);prompt.id='copyMcpPrompt';
        bar.append(prompt,link('코드 복사',invite.code));
      }else bar.append(el('small','',T('코드를 다시 보려면 회수한 뒤 새로 발급하세요.')));
    }else{
      const bar=step('✓','MCP 참가 완료','연결된 앱이 수신함을 확인할 때 요청을 전달합니다.');
      bar.append(el('strong','','@'+agent));
      if(!here&&serviceOf(agent)==='duet')reminderStep(entry);
    }
    if(entry){
      const line=el('div','bar expiry');
      const time=new Date(entry.expires).toLocaleTimeString(en?'en-US':'ko-KR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
      const cancel=button(T('권한 회수'),async()=>{
        cancel.disabled=true;
        try{await local('/mcp-seats',{agent,action:'revoke',expires:entry.expires})}
        catch{cancel.disabled=false;status.textContent=T('연결 후 다시 시도하세요.')}
      },'danger');
      cancel.id='revokeMcp';
      line.append(el('small','',T(entry.joined?'참가 만료':'코드 만료')+' · '+time),el('span','spacer'),cancel);
      body.append(line);
    }
  }
  // The owner response and the WebSocket presence update can arrive in either order.
  let pending=null;
  sheet.received=invite=>{pending=invite;if(current())sheet.refresh()};
  sheet.refresh=()=>{
    const entry=current();
    if(!entry||entry.joined||entry.expires!==pending?.expires)pending=null;
    render(pending);
  };
  sheet.dispose=()=>{pending=null;wakeKey=null;clear();sheet.remove()};
  mode.onchange=()=>render();
  render();
}
