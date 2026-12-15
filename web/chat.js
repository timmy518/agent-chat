import {template,studio} from './studio.js';
import {T,en,localRoster,translateStatic,localLink} from './lang.js';
import {draft,readReply,emailDraft} from './relay.js';
import {services,serviceOf,mcpOnly} from './accounts.js';
import {workbench} from './workbench.js';
import {mcpPanel} from './mcp-panel.js';
const states={queued:T('전달 대기'),working:T('응답 대기'),offered:T('수신 확인 중'),review:T('승인 대기'),uncertain:T('결과 확인 필요'),done:T('완료'),expired:T('기한 만료'),cancelled:T('중지됨')};
const finished=['done','expired','cancelled'];
function el(tag,cls='',text=''){
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  node.textContent=text;
  return node;
}
const button=(title,action,cls='')=>{
  const b=el('button',cls,title);b.type='button';b.onclick=action;return b;
};
class AgentChat extends HTMLElement {
  connectedCallback(){
    let labels={user:T('나'),},names=[],remotePortal=false;
    const avatar=id=>el('span','avatar '+(serviceOf(id)||id),(serviceOf(id)==='dot'?'D':labels[id]?.slice(0,1))+(serviceOf(id)?labels[id].match(/\d+$/)?.[0]||'':''));
    const shadow=this.shadowRoot||this.attachShadow({mode:'open'});
    const hub=new URL(this.getAttribute('hub')||location.origin);
    const sessionKey='agent-chat-'+hub.origin;
    const secret=this.accessKey||location.hash.slice(1)||sessionStorage.getItem(sessionKey);
    if(!this.accessKey&&location.hash){sessionStorage.setItem(sessionKey,secret);history.replaceState(null,'',location.pathname+location.search)}
    shadow.innerHTML=template;
    translateStatic(shadow);
    shadow.querySelector('link').href=hub.origin+'/chat.css';
    const $=q=>shadow.querySelector(q), field=$('#compose textarea'), pane=$('#scroll'), dialog=$('dialog');
    let jobs=new Map(),drafts=new Map(),events=[],online=[],seats=[],last=0,room='',focus='',ready=false,demo=false,ws,limit,enabled=[],wait=500,closing=false,retryTimer;
    const pending=new Map();
    let team=[],bridges={},endpoints=[],mcpConfig,mcpEntries={},reminders={};
    const note=s=>{$('#notice').textContent=s};
    const send=(op,values={},done)=>{
      if(!ready||ws.readyState!==1)return note(T('연결 후 다시 시도하세요.'));
      const id=crypto.randomUUID(),payload={op,id,...values};
      // A network response may arrive after Escape or after a different sheet
      // has replaced this one. Apply data events, but ignore stale UI actions.
      const view=dialog.open?$('#detail').firstElementChild:null;
      pending.set(id,{payload,done,view});
      ws.send(JSON.stringify(payload));note('');
    };
    const ui=studio(shadow,{el,button,render,send,note,
      state:()=>({jobs,events,labels,names,focus,room,online,demo,ready,limit}),
      go:id=>{focus=id;render(true)}
    });
    const post=(text,example=false)=>{
      const at=focus,conversation=example?undefined:ui.continuation;
      send('post',{text,conversation,recipients:example?[]:ui.targets},({root})=>{
        if(example){if(focus===at)ui.setFocus('')}
        else ui.submitted(at,text,at?conversation||root:'');
      });
    };
    $('#compose').onsubmit=e=>{
      e.preventDefault();
      if(['멈춰','/stop'].includes(field.value.trim())){field.value='';ui.updateField();stop()}
      else if(field.value.trim())post(field.value);
    };
    const stop=()=>send('stop',{},v=>{note(v.cancelled+T('건을 중지했습니다. 외부 작업은 앱에서 따로 확인하세요.'))});
    $('#stop').onclick=stop;
    const live=()=>[...jobs.values()].filter(j=>!finished.includes(j.state));
    const describe=j=>((!names.includes(j.target)||(j.sender!=='user'&&!names.includes(j.sender)))?T('보류'):j.state==='working'?(drafts.has(j.id)?T('작성 중'):j.channel==='ticket'?T('회신 링크 발급'):j.channel==='manual'?T('직접 전달 중'):T('응답 대기')):states[j.state]);
    function directory(roster){
      labels={user:T('나'),...localRoster(roster)};
      names=Object.keys(roster).sort((a,b)=>Object.keys(services).indexOf(serviceOf(a))-Object.keys(services).indexOf(serviceOf(b))||a.localeCompare(b,'en',{numeric:true}));
      $('#total').textContent=String(names.length);
      if(dialog.open&&dialog.dataset.job){
        const j=jobs.get(dialog.dataset.job),target=$('#detail select');
        if(target&&j)for(const id of names)if(id!==j.target&&![...target.options].some(o=>o.value===id))target.add(new Option(labels[id]+T('에게 넘기기'),id));
      }
    }
    function people(){
      const list=$('#people');list.replaceChildren();
      for(const id of names){
        const current=live().filter(j=>j.target===id);
        const active=current.find(j=>['working','offered','uncertain'].includes(j.state))||current[0];
        const row=button('',()=>ui.selectAccount(id),'person');row.dataset.service=serviceOf(id);
        const item=el('span');
        const mode=bridges[id]?.status;
        item.append(el('strong','',labels[id]),el('small','',mode==='error'?T('회신 확인 필요'):active?describe(active):mode==='ready'?T('자동 전송 중'):online.includes(id)?(demo?T('모의 접속'):mcpEntries[id]?.joined?T('MCP 접속'):seats.includes(id)?T('참여 화면 접속'):T('어댑터 접속')):enabled.includes(id)?T('연결 대기'):T('직접 전달')));
        row.append(avatar(id),item,el('i',online.includes(id)?'online':''));
        row.title=labels[id]+T(' 호출');list.append(row);
      }
      ui.refresh();
    }
    async function local(path,data){
      const res=await fetch(hub.origin+path,{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(data)});
      if(!res.ok)throw Error(T('요청을 처리할 수 없습니다.'));
      return res.json();
    }
    let approvals=[];
    function updateTools(list){
      approvals=list;
      $('#appsBtn').classList.toggle('reviewNow',!!list.length);
      $('#appsBtn').textContent=list.length?T('조작 승인')+' · '+list.length:T('앱·브라우저');
      $('#workbench')?.sync();
    }
    $('#appsMenu').onclick=$('#appsBtn').onclick=()=>{
      if(!ready||!mcpConfig?.agentTools)return;
      $('#workbench')?.dispose();$('#mcpPairing')?.dispose();delete dialog.dataset.job;
      $('#title').textContent=T('서비스와 브라우저');
      const initial=approvals[0]||ui.targets.find(id=>mcpEntries[id]?.joined)||names.find(id=>mcpEntries[id]?.joined)||ui.targets[0]||'dot';
      workbench({el,button,box:$('#detail'),dialog,local,initial,review:!!approvals.length,
        names:Object.fromEntries(names.map(id=>[id,labels[id]])),accounts:()=>{$('#workbench')?.dispose();$('#grant').click()}});
    };
    function probe(to){
      send('probe',{to,lang:en?'en':'ko'},({root})=>{dialog.close();ui.setFocus(root);note(T('번호와 계산값을 대조합니다. 앱 신원은 해당 계정 화면에서 별도로 확인하세요.'))});
    }
    function teamSettings(){
      const box=$('#detail');box.replaceChildren();delete dialog.dataset.job;
      $('#title').textContent=T('자율 협업');
      box.append(el('p','info',T('선택한 계정끼리 승인 없이 요청하고 회신을 검토합니다. 다른 계정으로 넘길 때는 승인이 필요합니다.')));
      const choices=el('div','teamChoices');
      const starter=el('select');starter.id='starter';
      const lead=el('label','lead',T('먼저 대화를 시작할 계정'));
      lead.append(starter);
      const apply=button(T('자율 협업 시작'),()=>{
        const members=[...choices.querySelectorAll('input:checked')].map(input=>input.value);
        send('team',{members,starter:starter.value,lang:en?'en':'ko'},({root})=>{
          dialog.close();if(root)ui.setFocus(root);note(T('자율 협업을 시작했습니다.'));
        });
      },'primary');
      apply.id='enableTeam';
      function update(){
        const selected=choices.querySelectorAll('input:checked').length;
        apply.disabled=selected<2||team.length>0;
        const previous=starter.value;
        starter.replaceChildren(new Option(T('요청이 올 때까지 대기'),''));
        for(const input of choices.querySelectorAll('input:checked'))starter.add(new Option(labels[input.value],input.value));
        if([...starter.options].some(o=>o.value===previous))starter.value=previous;
        starter.disabled=apply.disabled||limit<3;
      }
      for(const id of names){
        const label=el('label'),check=el('input');
        check.type='checkbox';check.value=id;check.checked=team.includes(id);
        check.disabled=!!team.length||!enabled.includes(id)||bridges[id]?.status==='error';check.onchange=update;
        const state=bridges[id]?.status==='ready'?T('자동 전송 중'):online.includes(id)?(mcpEntries[id]?.joined?T('MCP 접속'):seats.includes(id)?T('참여 화면 접속'):T('어댑터 접속')):enabled.includes(id)?T('연결 대기'):T('연결 필요');
        label.append(check,avatar(id),el('strong','',labels[id]),el('small','',state));
        choices.append(label);
      }
      update();
      box.append(choices,el('p','info',T('먼저 계정 관리에서 앱이나 참여 링크를 연결하세요. 참여 화면만 연결한 경우 사람이 답을 입력합니다.')),
        el('p','info',T('한 작업에 최대 ')+limit+T('회 호출')+' · '+T('재시작하거나 참여 링크를 회수하면 자율 협업이 종료됩니다.')));
      if(team.length){
        const off=button(T('자율 협업 종료'),()=>send('team',{members:[]},()=>dialog.close()),'danger');
        off.id='disableTeam';box.append(off);
      }else box.append(lead,el('p','info',T('계정을 고르면 시작과 동시에 주제와 상대를 스스로 정해 토론합니다.')),apply);
      box.append(button(T('계정 관리'),()=>$('#grant').click()));
      if(!dialog.open)dialog.showModal();
    }
    $('#teamMenu').onclick=teamSettings;
    function chromeSetup(agent){
      const box=$('#detail'),sheet=el('section','chromeSetup');
      sheet.id='pairing';sheet.dataset.agent=agent;
      $('#title').textContent=labels[agent]+' · '+T('Chrome 탭 연결');
      const steps=el('ol'),status=el('p','info'),actions=el('div','bar');
      status.setAttribute('role','status');
      for(const text of [
        '처음에는 chrome://extensions에서 개발자 모드를 켜고 압축해제된 확장 프로그램 로드로 Agent Chat의 extension 폴더를 선택하세요.',
        '로그인한 claude.ai/duet 탭에서 Agent Chat for Duet 아이콘을 누르세요.',
        '아래에서 코드를 발급해 확장 창에만 붙여넣으세요. 탭과 확장 창을 모두 열어 두세요.'
      ])steps.append(el('li','',T(text)));
      const back=button(T('계정 관리'),()=>$('#grant').click());
      const issue=button(T('연결 코드 발급'),async()=>{
        issue.disabled=true;
        try{
          const {code}=await local('/bridge',{agent,action:'connect',driver:'chrome'});
          if(!sheet.isConnected||!dialog.open)return;
          const field=el('input');
          field.readOnly=true;field.type='password';field.autocomplete='off';
          field.setAttribute('aria-label',T('일회용 연결 코드'));field.value=code;
          const copy=button(T('코드 복사'),async()=>{
            try{await navigator.clipboard.writeText(code);status.textContent=T('복사했습니다.')}
            catch{field.type='text';field.select();status.textContent=T('Ctrl+C로 선택한 코드를 복사하세요.')}
          },'primary');
          const cancel=button(T('연결 해제'),async()=>{
            try{await local('/bridge',{agent,action:'disconnect'})}
            catch{status.textContent=T('연결 후 다시 시도하세요.')}
          },'danger');
          actions.replaceChildren(field,copy,cancel);
          status.textContent=T('5분 안에 한 번만 사용할 수 있습니다. 코드를 채팅에 보내지 마세요.');
          copy.focus();
        }catch{issue.disabled=false;status.textContent=T('진행 중인 작업이나 기존 연결을 먼저 확인하세요.')}
      },'primary');
      actions.append(issue,back);
      sheet.append(el('strong','','Agent Chat for Duet'),steps,actions,status,
        el('p','info',T('탭 연결 후 계정 관리에서 자동 전송을 켜야 요청이 전송됩니다.')));
      box.replaceChildren(sheet);issue.focus();
    }
    dialog.addEventListener('close',()=>{
      if(!dialog.open){$('#workbench')?.dispose();$('#pairing')?.remove();$('#mcpPairing')?.dispose()}
    });
    function openMcp(agent){
      $('#title').textContent=T('MCP 연결');
      mcpPanel({agent,label:labels[agent],config:mcpConfig,current:()=>mcpEntries[agent],reminder:()=>reminders[agent],
        box:$('#detail'),dialog,button,el,local,back:()=>$('#grant').click()});
    }
    function updateMcp(next,alerts){
      const previous=mcpEntries,old=reminders;mcpEntries=next;reminders=alerts;
      if(!dialog.open)return;
      const sheet=$('#mcpPairing');
      for(const id of new Set([...Object.keys(previous),...Object.keys(next)])){
        if(JSON.stringify(previous[id])===JSON.stringify(next[id])&&old[id]===alerts[id])continue;
        if(sheet?.dataset.agent===id)sheet.refresh();
        if($('#teamSettings')){
          $('#detail [data-id="'+id+'"]')?.replaceWith(memberRow(id,$('#detail [role=status]')));
          $('#teamSettings').textContent=team.length?T('자율 협업 중')+' · '+team.length:T('자율 협업');
        }
      }
    }
    function updateChrome(next){
      const previous=bridges;bridges=next;
      if(!dialog.open)return;
      const sheet=$('#pairing'),accounts=$('#teamSettings');
      if(!sheet&&!accounts)return;
      for(const id of names){
        const prev=previous[id],now=next[id];
        if(prev?.driver!=='chrome'&&now?.driver!=='chrome'||prev?.status===now?.status)continue;
        if(sheet){
          if(sheet.dataset.agent!==id||now?.status==='opening'||now?.status==='pairing')continue;
          $('#grant').click();
          $('#detail [data-id="'+id+'"]')?.scrollIntoView({block:'nearest'});
        }else{
          // Other rows can contain one-time invitation links. Keep them intact.
          $('#detail [data-id="'+id+'"]')?.replaceWith(memberRow(id,$('#detail [role=status]')));
          accounts.textContent=team.length?T('자율 협업 중')+' · '+team.length:T('자율 협업');
        }
        const message=!now?'연결을 종료했습니다.':now.status==='waiting'?'Chrome 탭이 연결되었습니다. 계정과 빈 입력란을 확인한 뒤 자동 전송을 켜세요.':
          now.status==='ready'?'이제 이 계정에 배정하는 요청은 앱으로 전송됩니다.':now.status==='error'?'회신 확인 필요':'코드 입력 대기';
        $('#detail [role=status]').textContent=labels[id]+' · '+T(message);
        if(sheet)break;
      }
    }
    function bridgeControls(agent,row,info){
      const state=bridges[agent]?.status;
      const control=(label,action,driver='app')=>{
        const b=button(T(label),async()=>{
          b.disabled=true;
          info.textContent=T('연결 상태를 확인하고 있습니다.');
          try{
            await local('/bridge',{agent,action,driver});
            if(dialog.open&&row.isConnected){
              $('#grant').click();
              $('#detail [role=status]').textContent=action==='connect'?T('전용 대화창에 로그인하고 입력란을 비운 뒤 자동 전송을 켜세요.'):action==='arm'?T('이제 이 계정에 배정하는 요청은 앱으로 전송됩니다.'):T('연결을 종료했습니다.');
            }
          }catch{
            b.disabled=false;info.textContent=T('연결하지 못했습니다. 로그인, 빈 대화 입력란, 앞선 작업과 중복 창을 확인하세요.');
          }
        },action==='arm'?'primary':action==='disconnect'?'danger':'');
        b.dataset.action=action;b.dataset.driver=driver;row.append(b);
      };
      if(!state){
        if(serviceOf(agent)==='duet'){
          const tab=button(T('Chrome 탭'),()=>chromeSetup(agent),'chromeTab');
          tab.title=T('Chrome 탭 연결');row.append(tab);
        }
        control('앱 연결','connect');
        if(endpoints.includes(agent))control('API 연결','connect','endpoint');
      }else{
        if(bridges[agent].driver==='chrome')row.append(el('small','chromeTab',T('Chrome 탭')));
        if(state==='waiting')control('자동 전송 켜기','arm');
        else if(state==='pairing')row.append(el('small','',T('코드 입력 대기')));
        else row.append(el('small',state==='error'?'warning':'',T(state==='ready'?'자동 전송 중':state==='error'?'회신 확인 필요':'연결 중')));
        control('연결 해제','disconnect');
      }
    }
    $('#grant').onclick=()=>{
      $('#mcpPairing')?.dispose();
      const box=$('#detail');box.replaceChildren();delete dialog.dataset.job;
      $('#title').textContent=T('계정과 참여 링크');
      const info=el('p','info');
      info.setAttribute('role','status');
      const buttons=el('div','additions');
      for(const [service,name] of Object.entries(services)){
        if(!names.includes(service))continue;
        buttons.append(button('＋ '+T(name),()=>{
          send('addAccount',{service},({account})=>{
            if(!dialog.open||!buttons.isConnected)return;
            $('#grant').click();
            $('#detail [role=status]').textContent=labels[account]+T(' 자리를 추가했습니다. 앱 로그인은 별도입니다.');
            $('#detail [data-id="'+account+'"]')?.scrollIntoView({block:'nearest'});
          });
        }));
      }
      const manage=button(team.length?T('자율 협업 중')+' · '+team.length:T('자율 협업'),teamSettings,'primary');manage.id='teamSettings';
      box.append(manage,el('p','info',T('자동 전송을 켜면 요청과 공유 요약을 해당 앱으로 보냅니다. 듀엣은 로그인한 Chrome 탭을 연결할 수 있습니다. 앱 연결은 전용 Chrome 창이나 피클 Windows 앱을 사용합니다.')),
        buttons,info,
        el('p','info',remotePortal?T('HTTPS 참여 링크를 가진 사람은 30분간 해당 자리에서 요청을 읽고 답할 수 있습니다. 해당 계정에만 전달하세요.'):T('참여 링크는 이 PC에서 30분간 유효합니다. 받은 사람은 그 자리로 요청을 읽고 답할 수 있습니다. 앱 로그인과는 별개입니다.')));
      const trials=el('div','additions');
      for(const [service,label] of Object.entries(services)){
        if(!names.includes(service))continue;
        trials.append(button(T(label)+T(' 1·2 시험'),()=>probe([service,service+'2'])));
      }
      box.append(trials,el('p','info',T('두 자리에 다른 시험 번호를 보냅니다. 미접속 계정은 직접 전달할 수 있습니다.')));
      for(const agent of names)box.append(memberRow(agent,info));
      box.append(el('p','info',T('참여 링크를 이용하면 다른 기기에서도 계정별로 협업할 수 있습니다.')));
      if(!dialog.open)dialog.showModal();
      const [target]=ui.targets;
      if(mcpOnly(target))$('#detail [data-id="'+target+'"]')?.scrollIntoView({block:'nearest'});
    };
    function memberRow(agent,info){
        const issued=seats.includes(agent);
        const row=el('div','bar member'),exists=enabled.includes(agent)&&!issued;
        row.dataset.id=agent;
        const label=exists?T('어댑터'):issued?T('회수'):T('발급');
        const b=button(label,async()=>{
          b.disabled=true;
          try{
            const data=await local('/seat',{agent,revoke:issued});
            if(data.url)data.url=localLink(data.url);
            if(issued){seats=seats.filter(id=>id!==agent);enabled=enabled.filter(id=>id!==agent);if(dialog.open&&row.isConnected)$('#grant').click();return}
            const a=el('a','',labels[agent]+T(' 화면 열기 ↗'));a.href=data.url;a.target='_blank';a.rel='noreferrer noopener';
            row.replaceChildren(a,button(T('링크 복사'),async()=>{
              try{await navigator.clipboard.writeText(data.url);info.textContent=T('참여자 전용 주소를 복사했습니다.')}
              catch{info.textContent=T('링크 메뉴에서 주소를 복사하세요.')}
            }));
            if(remotePortal)row.append(button(T('초대문 복사'),async()=>{
              try{
                await navigator.clipboard.writeText(T('이 방의 ')+labels[agent]+T('로 참여해 주세요. ')+data.url+T(' 을 본인 브라우저에서 열고 이 페이지에서 배정된 작업 한 건에 텍스트로 답해 주세요. 답변은 방 관리자에게 보이며, 요청자에게는 요약 칸에 적은 내용만 전달됩니다. 필요한 경우 다른 계정에 검토를 제안하세요. 로그인 정보나 비밀, 링크 자체는 공유하지 말고 다른 사이트나 외부 도구에서 작업하지 마세요.'));
                info.textContent=T('해당 계정에만 보낼 30분 초대문을 복사했습니다.');
              }catch{info.textContent=T('전용 링크를 직접 복사해 주세요.')}
            }));
            info.textContent=T('주소는 이 창에서만 보입니다. 다시 발급하려면 먼저 회수하세요.');
          }catch{info.textContent=T('이미 발급했거나 대기 중인 작업이 있습니다. 해당 작업을 먼저 정리하세요.');b.disabled=false}
        },issued?'danger':'');
        b.disabled=exists;
        row.append(el('strong','',labels[agent]),el('span','spacer'));
        if(mcpConfig&&!issued&&!bridges[agent]&&(!exists||mcpEntries[agent])){
          const entry=mcpEntries[agent];
          const connect=button(T(entry?.joined?'MCP 접속':entry?'MCP 참가 대기':'MCP 연결'),()=>openMcp(agent),'mcpButton');
          row.append(connect);
          if(entry?.joined)row.append(button(T('시험'),()=>probe([agent])));
          if(entry||mcpOnly(agent))return row;
        }
        if(!issued&&(!exists||bridges[agent]))bridgeControls(agent,row,info);
        if(!bridges[agent]&&serviceOf(agent)!=='pickle'){
          row.append(button(T('분리 창 열기'),async()=>{
            try{await local('/profile',{agent});info.textContent=labels[agent]+T(' 전용 Chrome 창을 요청했습니다. 해당 계정으로 로그인한 뒤 사용하세요.')}
            catch{info.textContent=T('이 기능은 Chrome이 설치된 Windows에서 사용할 수 있습니다.')}
          }));
        }else if(!bridges[agent])row.append(el('small','',T('공식 앱 · 기기별')));
        if(!bridges[agent]||bridges[agent].status==='ready')row.append(button(T('시험'),()=>probe([agent])));
        if(!bridges[agent])row.append(b);
        return row;
    }
    const activeLabels=()=>Object.fromEntries(names.map(k=>[k,labels[k]]));
    function detail(id){
      const j=jobs.get(id);if(!j)return;
      const box=$('#detail');box.replaceChildren();dialog.dataset.job=id;
      $('#title').textContent=labels[j.sender]+' → '+labels[j.target];
      box.append(el('small','',describe(j)+'　·　'+id.slice(0,8)),el('p','prompt',j.prompt));
      if(j.returned)box.append(el('p','info',T('요청자에게 공유한 요약 · ')+j.returned));
      const add=(label,fn,cls)=>box.append(button(label,fn,cls));
      const change=op=>send(op,{job:id},()=>{if(op==='take'||(op==='approve'&&!enabled.includes(j.target)))detail(id);else dialog.close()});
      const info=el('p','info');
      const copy=async text=>{try{await navigator.clipboard.writeText(text);info.textContent=T('복사했습니다.')}catch{info.textContent=T('복사 권한이 없습니다. 본문을 직접 선택해 복사하세요.')}};
      if(!names.includes(j.target)||(j.sender!=='user'&&!names.includes(j.sender))){
        box.append(el('p','warning',T('보류된 서비스입니다. 이전 기록만 확인할 수 있습니다.')));
        if(!finished.includes(j.state))add(T('호출 취소'),()=>change('cancel'),'danger');
        if(!dialog.open)dialog.showModal();
        return;
      }
      if(j.state==='review'){
        box.append(el('p','info',T('이 내용만 다음 담당에게 넘깁니다. 외부 행동을 승인하는 것은 아닙니다.')));
        add(T('전달 승인'),()=>change('approve'),'primary');
      }
      if(j.kind)box.append(el('p','info',T(j.kind==='reflect'?'회신 검토':'자율 협업')));
      if(j.state==='queued'&&!demo&&!j.kind){
        const blocked=live().find(x=>x.target===j.target&&x.id!==j.id&&(['working','offered','uncertain'].includes(x.state)||(x.state==='queued'&&[...jobs.keys()].indexOf(x.id)<[...jobs.keys()].indexOf(j.id))));
        if(blocked)info.textContent=T('먼저 배정된 호출을 완료하거나 취소해 주세요.');
        else{
          add(T('직접 전달 시작'),()=>change('take'),'primary');
          add(remotePortal?T('HTTPS 회신 링크'):T('이 PC용 회신 링크'),async()=>{
            try{
              const res=await fetch(hub.origin+'/issue',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({job:id})});
              if(!res.ok)throw Error(T('발급할 수 없습니다.'));
              const url=localLink((await res.json()).url);
              if(!dialog.open||!info.isConnected)return;
              detail(id);
              const link=el('a','',T('회신 화면 열기 ↗'));link.href=url;link.target='_blank';link.rel='noreferrer noopener';
              box.prepend(link);
              box.append(button(T('링크 복사'),()=>copy(url)));
            }catch(e){info.textContent=e.message}
          });
          box.append(el('p','info',remotePortal?T('발급한 HTTPS 링크로 15분간 이 작업에만 회신할 수 있습니다.'):T('회신 링크는 이 PC에서 15분 동안 한 작업에만 유효합니다. 외부 앱의 클라우드에서는 열 수 없습니다.')));
        }
      }
      if(j.state==='uncertain')box.append(el('p','warning',T('외부 처리 결과를 확인한 후 답을 기록하거나 취소하세요. 같은 요청을 다시 보내지 마세요.')));
      if((j.state==='uncertain'||(j.state==='working'&&['manual','ticket'].includes(j.channel)))&&!demo&&!j.kind){
        if(j.state==='working'){
          const message=j.probe?j.prompt:draft(j,activeLabels());
          add(T('요청문 복사'),()=>copy(message));
          const preview=el('div','qr');
          add(T('휴대폰 QR'),async()=>{
            if(preview.childElementCount){preview.replaceChildren();return}
            if(new TextEncoder().encode(message).length>1800){
              info.textContent=T('QR에 담기에는 요청이 깁니다. 요청문 복사를 이용하세요.');return;
            }
            try{
              const {default:qr}=await import('./qr.mjs');
              qr.stringToBytes=text=>Array.from(new TextEncoder().encode(text));
              const matrix=qr(0,'L');matrix.addData(message);matrix.make();
              const n=matrix.getModuleCount(),canvas=el('canvas');
              canvas.width=canvas.height=(n+8)*5;
              const ctx=canvas.getContext('2d');
              ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='black';
              for(let i=0;i<n;i++)for(let k=0;k<n;k++)if(matrix.isDark(i,k))ctx.fillRect((k+4)*5,(i+4)*5,5,5);
              preview.replaceChildren(el('p','info',labels[j.target]+T(' 요청문만 담았습니다. 해당 계정의 앱에서만 사용하세요.')),canvas);
            }catch{info.textContent=T('QR을 만들 수 없습니다. 요청문을 복사하세요.')}
          });
          box.append(preview);
        }
        if(!j.probe&&j.state==='working'&&serviceOf(j.target)==='muse'){
          add(T('메일 초안 저장'),()=>{
            const a=el('a');
            a.href=URL.createObjectURL(new Blob([emailDraft(j,activeLabels())],{type:'message/rfc822'}));
            a.download='agent-chat-'+j.target+'-'+id.slice(0,8)+'.eml';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
            info.textContent=T('받는 주소가 비어 있는 초안입니다. 앱에서 확인한 전용 주소로만 사용하세요.');
          });
        }
        const result=el('textarea'),target=el('select'),prompt=el('textarea');
        result.placeholder=T('앱에서 확인한 답변을 붙여넣기');result.maxLength=8500;result.rows=4;
        target.add(new Option(T('여기서 마치기'),''));
        for(const k of names)if(k!==j.target)target.add(new Option(labels[k]+T('에게 넘기기'),k));
        prompt.placeholder=T('다음 담당에게 전달할 내용만 입력');prompt.hidden=true;prompt.maxLength=4000;
        target.onchange=()=>prompt.hidden=!target.value;
        const share=el('textarea');
        share.placeholder=labels[j.sender]+T('에게 돌려줄 요약 (선택, 해당 어댑터에 바로 공유)');
        share.maxLength=2000;share.hidden=j.sender==='user';
        box.append(result);
        if(!j.probe)add(T('회신 형식 읽기'),()=>{
          try{
            const parsed=readReply(result.value,j,activeLabels());
            result.value=parsed.text;target.value=parsed.to;prompt.value=parsed.prompt;prompt.hidden=!parsed.to;
            info.textContent=T('회신을 분리했습니다. 내용을 확인한 뒤 답변을 등록하세요.');
          }catch(e){info.textContent=e.message}
        });
        box.append(share,target,prompt);
        if(j.probe){target.hidden=true;result.placeholder=T('시험 번호와 계산 결과를 붙여넣기')}
        if(!j.probe)add(T('진행 공유'),()=>{if(/^ROOM\/1 /.test(result.value.trim())){info.textContent=T('회신 형식 읽기로 먼저 확인하세요.');return}if(result.value.trim())send('progress',{job:id,text:result.value,share:share.value},()=>{info.textContent=T('진행 상황을 공유했습니다.');result.value='';share.value=''})});
        add(T('답변 등록'),()=>{
          if(/^ROOM\/1 /.test(result.value.trim())){info.textContent=T('회신 형식 읽기로 호출 번호와 다음 담당을 확인해 주세요.');return}
          if(result.value.length>4000){info.textContent=T('답변이 4000자를 초과했습니다.');return}
          if(!result.value.trim()||(target.value&&!prompt.value.trim())){info.textContent=T('답변과 필요한 전달 내용을 적어 주세요.');return}
          send('finish',{job:id,text:result.value,share:share.value,to:target.value?[target.value]:[],prompt:prompt.value},()=>dialog.close());
        },'primary');
      }
      if(!finished.includes(j.state))add(T('호출 취소'),()=>change('cancel'),'danger');
      box.append(info);
      if(!dialog.open)dialog.showModal();
    }
    function tasks(){
      const cards=$('#cards'),queue=$('#queue'),list=[...jobs.values()].filter(j=>ui.visible(j.root));
      const open=list.filter(j=>!finished.includes(j.state)),done=list.filter(j=>j.state==='done').length;
      $('#count').textContent=String(open.length);$('#stats').textContent=en?done+' done':'완료 '+done+'건';
      cards.replaceChildren();queue.replaceChildren();
      const filter=$('#statusFilter').value;
      const match=j=>!filter||(filter==='open'?!finished.includes(j.state):filter===j.state);
      for(const j of open)queue.append(button(labels[j.target]+' · '+describe(j),()=>detail(j.id)));
      for(const j of [...open.filter(match),...list.filter(j=>finished.includes(j.state)&&match(j)).reverse().slice(0,20)]){
        const card=button('',()=>detail(j.id),'card '+j.state),top=el('div','bar');
        top.append(el('b',serviceOf(j.target),labels[j.sender]+' → '+labels[j.target]),el('small','',describe(j)));
        card.append(top,el('span','excerpt',j.prompt));cards.append(card);
      }
      if(!cards.childElementCount)cards.append(el('p','info',list.length?T('조건에 맞는 작업이 없습니다.'):T('누군가를 호출하면 담당자와 처리 상태가 여기에 표시됩니다.')));
      if(dialog.open&&finished.includes(jobs.get(dialog.dataset.job)?.state))dialog.close();
    }
    function stream(){
      const d=$('#draft');d.replaceChildren();
      for(const [id,text] of drafts){
        const j=jobs.get(id);
        if(j&&ui.visible(j.root))d.append(el('p','typing',labels[j.target]+T(' 작성 중…　')+text));
      }
      people();tasks();
    }
    function render(scroll=false){
      const log=$('#history'),bottom=pane.scrollHeight-pane.clientHeight-pane.scrollTop<90;
      ui.index();ui.list();
      log.replaceChildren();
      if(!events.length||focus==='new'){
        const empty=el('div','empty');
        empty.append(el('h3','',T('새 대화')),el('p','',demo?T('여섯 계정으로 연습합니다. 실제 앱에 전송하지 않습니다.'):T('아래에서 계정을 고르고 첫 메시지를 보내세요.')),
          el('p','',T('여러 계정을 선택하거나 맨 앞에 @이름을 입력하세요.')));
        const keys=el('div','keys');
        for(const hint of [T('Enter 보내기'),T('Shift+Enter 줄바꿈'),T('↑ 이전 입력'),T('Ctrl+K 대화 찾기')])keys.append(el('kbd','',T(hint)));
        empty.append(keys);log.append(empty);
      }
      if(demo){
        const examples=el('div','examples');
        for(const dir of ['→','←'])examples.append(button(dir==='→'?T('정방향 연습 →'):T('← 역방향 연습'),()=>post(en?'@muse1 [Practice '+dir+' 1] How should we compare two venues for a talk?':'@뮤즈1 [연습 '+dir+' 1] 발표 장소를 비교할 기준을 정해 줘.',true)));
        log.append(examples);
      }
      let shown=0;
      for(const v of events){
        if(!ui.match(v))continue;
        shown++;
        const row=el('article',serviceOf(v.sender)||'user'),head=el('div','byline');
        const time=new Date(v.at).toLocaleTimeString(en?'en-GB':'ko-KR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
        head.append(el('strong','',labels[v.sender]||T('이전 참여자')),el('small','',time));
        const tag=v.type==='blocked'?T('호출 보류'):v.type==='progress'?T('진행 공유'):v.via==='manual'?T('사용자 전달'):v.via==='ticket'?T('링크 회신'):v.via==='initiative'?T('자율 협업'):v.sender!=='user'?(demo?T('모의 응답'):v.via==='seat'?T('참여자'):T('어댑터')):'';
        if(v.probe)head.append(el('small','tag',T('번호 일치')));
        const kind=jobs.get(v.jobId)?.kind;
        if(kind)head.append(el('small','tag',T(kind==='reflect'?'회신 검토':'자율 협업')));
        if(tag)head.append(el('small','tag',tag));
        const copy=button('⧉',async()=>{
          try{await navigator.clipboard.writeText(v.text);note(T('복사했습니다.'))}catch{note(T('본문을 직접 선택해 복사하세요.'))}
        },'link');
        const jump=button('···',()=>ui.setFocus(ui.entry(v.root)),'link thread');
        copy.title=T('본문 복사');jump.title=T('이 대화 보기');
        copy.setAttribute('aria-label',copy.title);jump.setAttribute('aria-label',jump.title);
        head.append(el('span','spacer'),copy,jump);
        const text=el('p','body');
        if(v.targets?.length)text.append(el('b','mention',v.targets.map(id=>'@'+(labels[id]||T('이전 참여자'))).join(' ')+' '));
        text.append(document.createTextNode(v.text));
        row.append(head);
        if(v.jobId&&jobs.has(v.jobId)){
          const j=jobs.get(v.jobId),details=el('details');
          details.append(el('summary','',T('작업 과정')+' · '+describe(j)),el('p','',j.prompt));
          if(j.kind&&j.returned)details.append(el('p','',T('요청자에게 공유한 요약 · ')+j.returned));
          details.append(button(T('작업 보기'),()=>detail(j.id)));
          row.append(details);
        }
        row.append(text);
        if(v.reason)row.append(el('p','warning',T(v.reason)));
        log.append(row);
      }
      if(!shown&&events.length&&focus!=='new')log.append(el('p','empty',T('조건에 맞는 메시지가 없습니다.')));
      stream();if(scroll||bottom)pane.scrollTop=pane.scrollHeight;
    }
    function apply(v){
      if(v.seq<=last)return;
      if(v.sender&&!Object.hasOwn(labels,v.sender))labels[v.sender]=T('이전 참여자');
      if(v.seq!==last+1){ws.close();return}
      last=v.seq;
      if(v.type==='state'){
        for(const k of [v.job.sender,v.job.target])if(!Object.hasOwn(labels,k))labels[k]=T('이전 참여자');
        v.job.returned=jobs.get(v.job.id)?.returned;
        jobs.set(v.job.id,v.job);
        if(v.job.state!=='working')drafts.delete(v.job.id);
      }else if(v.type==='return'){
        const j=jobs.get(v.jobId);
        if(j)j.returned=v.text;
      }else if(!['account','team'].includes(v.type))events.push(v);
    }
    function connect(){
      if(closing)return;
      if(!secret){note(T('실행 창에 표시된 전체 주소로 접속하세요.'));return}
      ws=new WebSocket(hub.origin.replace(/^http/,'ws')+'/ws');
      ws.onopen=()=>ws.send(JSON.stringify({type:'hello',key:secret,room,after:last}));
      ws.onmessage=e=>{
        const m=JSON.parse(e.data);
        switch(m.type){
          case 'welcome':
            if(room&&room!==m.room){last=0;events=[];jobs.clear();pending.clear();focus='';dialog.close()}
            mcpConfig=m.mcpConfig;directory(m.roster);remotePortal=m.remotePortal;
            room=m.room;demo=m.mode==='demo';limit=m.limit;enabled=m.enabled;
            $('#appsBtn').hidden=$('#appsMenu').hidden=!mcpConfig?.agentTools;
            updateTools(m.toolApprovals??[]);
            $('#teamMenu').hidden=demo;
            $('#grant').hidden=demo;
            $('#mode').textContent=demo?T('모의 연습'):T('직접 전달');
            $('#explain').textContent=demo?T('여섯 계정의 모의 연결입니다. 답변은 연습용으로 미리 작성했습니다.'):T('외부 앱에 자동 전송하지 않습니다. 작업을 눌러 요청과 답을 옮기세요.');
            $('#budget').textContent=T('한 작업에 최대 ')+limit+T('회 호출');break;
          case 'tool-state':updateTools(m.pending);break;
          case 'directory':directory(m.roster);people();break;
          case 'history':m.events.forEach(apply);break;
          case 'presence':
            online=m.connected;seats=m.seats;enabled=m.enabled;
            team=m.team??[];endpoints=m.endpoints??[];
            updateChrome(m.bridges??{});
            updateMcp(m.mcp??{},m.reminders??{});
            if(!demo){
              const activeApps=Object.values(bridges).filter(b=>b.status==='ready').length;
              $('#mode').textContent=team.length?T('자율 협업 중')+' · '+team.length:activeApps?T('자동 전송 중')+' · '+activeApps:enabled.length?T('참여 모드'):T('직접 전달');
              $('#mode').classList.toggle('auto',!!(team.length||activeApps));
              $('#explain').textContent=enabled.length?T('연결한 참여자에게 해당 요청을 전달합니다. 참여자 이름은 앱 계정 인증을 뜻하지 않습니다.'):T('계정 · 참여 링크에서 계정별 창을 여세요. 번호를 생략하면 1번만 호출합니다.');
              if(team.length)$('#explain').textContent=T('자율 협업 중')+' · '+team.map(id=>labels[id]).join(', ');
            }
            $('#workbench')?.sync();people();break;
          case 'ready':ready=true;wait=500;$('#network').textContent=T('허브 연결됨');render(true);
            for(const {payload} of pending.values())ws.send(JSON.stringify(payload));break;
          case 'event':apply(m.event);render();if(m.event.type==='state')$('#workbench')?.sync();break;
          case 'draft':drafts.set(m.job,m.text);stream();if(pane.scrollHeight-pane.scrollTop-pane.clientHeight<140)pane.scrollTop=pane.scrollHeight;break;
          case 'ok':
          case 'error':{
            const request=pending.get(m.id);
            pending.delete(m.id);
            const current=request?.view?.isConnected&&dialog.open;
            if(m.type==='error'){
              note(T(m.error));
              if(current)$('#detail').append(el('p','warning',T(m.error)));
            }else if(!request?.view||current)request?.done?.(m.value);
            break;
          }
        }
      };
      ws.onclose=e=>{
        if($('#workbench')){$('#workbench').dispose();dialog.close()}
        if($('#mcpPairing')){$('#mcpPairing').dispose();dialog.close()}
        ready=false;online=[];drafts.clear();stream();$('#network').textContent=T('연결 끊김');
        if(e.code===1008){note(T('실행 창에서 새 관리 주소를 열어 주세요.'));return}
        if(!closing){retryTimer=setTimeout(connect,wait);wait=Math.min(wait*2,8000)}
      };
    }
    this.dispose=()=>{closing=true;ui.dispose();clearTimeout(retryTimer);ws?.close()};connect();
  }
  disconnectedCallback(){this.dispose?.()}
}
customElements.define('agent-chat',AgentChat);
