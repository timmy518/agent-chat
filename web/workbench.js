import {en} from './lang.js';

const L=(ko,english)=>en?english:ko;
const labels={notion:'Notion',gmail:'Gmail',naver:L('네이버 검색','NAVER Search'),browser:L('내부 브라우저','Browser')};
const notes={
  notion:L('연결에 공유한 페이지의 제목과 본문','Page titles and text shared with your connection'),
  gmail:L('메일 검색과 본문 읽기 · Google 동의 필요','Search and read messages with Google consent'),
  naver:L('웹문서 검색 · 네이버 메일은 내부 브라우저에서 열기','Web search. Open NAVER Mail in the browser.')
};
const links={notion:'https://www.notion.so/my-integrations',gmail:'https://console.cloud.google.com/apis/credentials',naver:'https://developers.naver.com/apps/'};
export function workbench({el,button,box,dialog,local,names,initial,accounts,review}){
  const panel=el('section','workbench'),head=el('div','bar benchHead'),tabs=el('div','benchTabs'),body=el('div'),note=el('p','benchStatus');
  panel.id='workbench';note.setAttribute('role','status');
  const seats=el('select');seats.id='benchSeat';seats.setAttribute('aria-label',L('참여 계정','Seat'));
  for(const [id,name] of Object.entries(names))seats.add(new Option(name,id));
  seats.value=initial;
  const state=el('small'),reload=button(L('새로고침','Refresh'),()=>load());
  head.append(el('strong','',L('참여 계정','Seat')),seats,state,el('span','spacer'),reload);
  panel.append(head,tabs,note,body);box.replaceChildren(panel);
  let view=review?'browser':'services',info,serial=0,busy=false,editing=false,refreshTimer,frameTimer,oauth;
  const alive=()=>dialog.open&&panel.isConnected;
  const api=(action,data={})=>local('/workspace-tools',{agent:seats.value,action,...data});
  const tell=(s='',warn=false)=>{note.textContent=s;note.classList.toggle('warn',warn)};
  const tabNames={services:L('서비스 연결','Services'),browser:L('내부 브라우저','Browser'),permissions:L('작업별 권한','Task access')};
  function switchTo(name){
    if(busy)return;
    editing=false;view=name;tell();load();
  }
  for(const [id,title] of Object.entries(tabNames)){
    const b=button(title,()=>switchTo(id));b.dataset.tab=id;tabs.append(b);
  }
  function external(label,url){
    const a=el('a','',label+' ↗');a.href=url;a.rel='noreferrer noopener';a.target='_blank';return a;
  }
  function input(label,type='text'){
    const f=el('input');f.type=type;f.placeholder=label;f.setAttribute('aria-label',label);
    f.autocomplete='off';f.spellcheck=false;return f;
  }
  const hint=s=>el('p','info',s);
  function draw(){
    if(!alive()||!info)return;
    clearTimeout(frameTimer);
    body.replaceChildren();editing=false;
    state.textContent=info.joined?L('MCP 접속','MCP connected'):L('미접속','Offline');
    state.className=info.joined?'linked':'';
    for(const b of tabs.children){
      b.setAttribute('aria-pressed',String(b.dataset.tab===view));
      b.textContent=tabNames[b.dataset.tab]+(b.dataset.tab==='browser'&&info.grant?.pending?' •':'');
    }
    if(view==='services')services();
    if(view==='permissions')permissions();
    if(view==='browser')browser();
    if(!info.services.gmail)oauth=null;
  }
  async function load(){
    if(!alive()||busy)return;
    const n=++serial;
    try{
      const data=await api('status');
      if(n!==serial||!alive())return;
      info=data;draw();
    }catch{if(n===serial)tell(L('작업실 연결을 확인하세요.','Check your workspace connection.'),true)}
  }
  async function mutate(action,data={},success=''){
    if(busy||!alive())return;
    busy=true;serial++;seats.disabled=true;body.inert=true;
    tell(L('처리 중…','Working…'));
    try{
      const result=await api(action,data);
      if(!alive())return;
      if(result.authorize)oauth=result.authorize;
      if(action==='disconnect'&&data.service==='gmail')oauth=null;
      tell(success);
    }catch{
      tell(action==='connect'?L('연결하지 못했습니다. 앱 유형, 키와 읽기 권한을 확인하세요.','Connection failed. Check the app type, key and read permissions.'):
        L('처리를 확인할 수 없습니다. 주소, Chrome 설치, 작업과 권한을 확인하세요.','Not confirmed. Check the URL, Chrome installation, task and permissions.'),true);
    }finally{
      busy=false;seats.disabled=false;body.inert=false;
      if(alive())await load();
    }
  }
  function services(){
    body.append(hint(L('이 작업실에 연결한 뒤 작업별 권한에서 공유할 대상을 고르세요. 인증 정보는 서버를 종료하면 사라집니다.',
      'Connect a service here, then grant access to one task. Credentials stay in memory until shutdown.')));
    for(const id of ['notion','gmail','naver']){
      const c=info.services[id],row=el('section','sourceCard'),line=el('div','bar');
      row.dataset.source=id;
      const mark=el('span','sourceMark '+id,id==='gmail'?'G':'N'),title=el('div','sourceTitle');
      title.append(el('strong','',labels[id]),el('small','',notes[id]));
      line.append(mark,title);
      if(c){
        const tag=el('small',c.ready?'linked':'',c.ready?L('연결됨','Connected'):L('승인 대기','Pending'));
        line.append(tag,button(c.ready?L('해제','Disconnect'):L('취소','Cancel'),()=>mutate('disconnect',{service:id}),'danger'));
        row.append(line);
        if(c.ready)row.append(hint(c.label+(c.expires?' · '+L('만료 ','Expires ')+new Date(c.expires).toLocaleTimeString(en?'en-US':'ko-KR'):'')));
        else if(id==='gmail'&&oauth){
          row.append(external(L('Google에서 계정 선택 및 동의','Choose account and authorize with Google'),oauth));
          row.append(hint(L('이 PC의 일반 브라우저에서 5분 안에 완료하세요.','Finish within five minutes in your regular browser on this PC.')));
        }else row.append(hint(L('처음 연결한 창을 확인하세요.','Check the original setup window.')));
      }else{
        const form=el('form','serviceForm');form.autocomplete='off';form.hidden=true;
        const toggle=button(L('연결','Connect'),()=>{
          const open=form.hidden;
          for(const other of body.querySelectorAll('form')){other.hidden=true;other.reset()}
          form.hidden=!open;editing=open;
          if(open)form.querySelector('input')?.focus();
        });
        line.append(toggle);row.append(line,form);
        const key=input(id==='notion'?L('내부 연결 토큰','Internal connection token'):'Client Secret','password');
        const client=input('Client ID'),file=input('Desktop OAuth JSON','file');
        if(id==='gmail'){
          file.accept='.json,application/json';
          form.append(hint(L('Gmail API를 사용 설정한 데스크톱 앱의 OAuth JSON을 선택하세요. 비밀번호를 입력하지 마세요.',
            'Choose the OAuth JSON for a desktop app with Gmail API enabled. No account password is needed.')),file);
        }else{
          if(id==='naver')form.append(client);
          form.append(key);
        }
        const buttons=el('div','bar');
        const submit=el('button','primary',id==='gmail'?L('동의 링크 만들기','Create consent link'):L('연결 확인','Verify connection'));
        buttons.append(submit,external(L('개발자 설정','Developer settings'),links[id]));form.append(buttons);
        form.onsubmit=async e=>{
          e.preventDefault();
          try{
            let auth={id:client.value.trim(),key:key.value.trim()};
            if(id==='gmail'){
              const f=file.files[0];if(!f||f.size>32768)throw Error();
              const cfg=JSON.parse(await f.text()).installed;
              if(!cfg?.client_id||!form.isConnected)throw Error();
              auth={id:cfg.client_id,key:cfg.client_secret};
            }
            form.reset();await mutate('connect',{service:id,...auth});
          }catch{tell(L('데스크톱 앱의 OAuth JSON을 확인하세요.','Choose a valid desktop OAuth JSON file.'),true)}
        };
      }
      body.append(row);
    }
    body.append(hint(L('읽기 전용 API입니다. 해제하면 이 서비스에 대한 작업 권한도 종료됩니다.',
      'APIs are read-only. Disconnecting also ends the associated task grants.')));
  }
  function permissions(){
    const g=info.grant;
    if(!info.joined){
      body.append(hint(L('먼저 참가 코드로 이 계정을 MCP에 연결하세요.','Connect this seat with an MCP join code first.')),button(L('계정 관리','Manage accounts'),accounts));return;
    }
    if(!info.jobs.length){
      body.append(hint(L('이 계정에 요청을 보낸 뒤 권한을 선택하세요. 연결 시험과 완료된 요청은 제외됩니다.',
        'Send a request to this seat, then grant access. Tests and completed tasks are excluded.')));return;
    }
    const select=el('select');select.id='benchJob';
    select.setAttribute('aria-label',L('허용할 작업','Task to authorize'));
    for(const j of info.jobs)select.add(new Option((j.from==='user'?L('나','Me'):'@'+j.from)+' · '+j.text,j.id));
    if(g)select.value=g.job;
    const choices=el('div','benchChoices');
    body.append(el('h3','',L('이 작업에만 허용','Allow for this task only')),select,choices);
    for(const source of Object.keys(labels)){
      const ready=source==='browser'?info.browser?.origin:info.services[source]?.ready;
      const label=el('label','sourceChoice'),check=el('input');check.type='checkbox';check.value=source;
      check.disabled=!ready;check.checked=!!g?.sources.includes(source);
      check.onchange=()=>{editing=true;validate()};
      const description=source==='browser'?info.browser?.origin:info.services[source]?.label;
      label.append(check,el('strong','',labels[source]),el('small','',description||L('연결 필요','Connect first')));
      choices.append(label);
    }
    const selected=()=>[...choices.querySelectorAll('input:checked')].map(k=>k.value);
    const apply=button(g?L('권한 변경','Update access'):L('이 작업에 허용','Grant access'),()=>mutate('grant',{
      sources:selected(),job:select.value,origin:info.browser?.origin,
      connections:Object.fromEntries(selected().map(s=>[s,(s==='browser'?info.browser:info.services[s]).connection]))
    },L('권한을 적용했습니다. 참가자가 수신함을 다시 확인하면 사용할 수 있습니다.','Access updated. Ask the participant to check the inbox again.')),'primary');
    function validate(){apply.disabled=!selected().length}
    select.onchange=()=>{editing=true;for(const k of choices.querySelectorAll('input'))k.checked=!!(select.value===g?.job&&g?.sources.includes(k.value));validate()};
    validate();
    body.append(hint(L('참여 앱이 선택한 서비스의 검색 결과와 본문을 읽을 수 있습니다. 이 계정의 이전 권한은 교체됩니다. 작업이 끝나거나 접속을 끊으면 권한을 회수합니다.',
      'The assigned app can search and read selected services. This replaces any previous grant for this seat. Access ends on task completion or disconnect.')));
    const bar=el('div','bar');bar.append(apply);
    if(g){
      bar.append(button(L('권한 회수','Revoke access'),()=>mutate('revoke',{job:g.job}),'danger'));
      bar.append(el('small','linked',L('허용 중 · ','Active · ')+g.sources.map(id=>labels[id]).join(', ')));
    }
    body.append(bar);
  }
  function browser(){
    const b=info.browser,g=info.grant,shared=!!g?.origin;
    const line=el('div','bar benchAddress'),url=input('https://');url.type='url';url.id='siteURL';url.value=b?.origin||'';
    const visible=el('input');visible.type='checkbox';visible.id='visibleChrome';visible.onchange=()=>{editing=true};
    const go=button(b?L('이동','Go'):L('열기','Open'),()=>{
      if(!url.value.startsWith('https://'))return tell(L('HTTPS 주소를 입력하세요.','Enter an HTTPS address.'),true);
      mutate(b?'go':'open',{url:url.value,visible:visible.checked});
    },'primary');go.id='openSite';
    url.oninput=()=>{editing=true};
    url.onkeydown=e=>{if(e.key==='Enter')go.click()};
    url.disabled=go.disabled=shared||info.opening;
    line.append(url,go);
    if(b)line.append(button(L('세션 종료','End session'),()=>mutate('close'),'danger'));
    body.append(line);
    if(!shared){
      const sites=el('div','bar benchSites');
      for(const [title,address] of [['Notion','https://www.notion.so/'],['Gmail','https://mail.google.com/'],[L('네이버','NAVER'),'https://www.naver.com/'],[L('네이버 메일','NAVER Mail'),'https://mail.naver.com/']]){
        sites.append(button(title,()=>{url.value=address;editing=true;url.focus()}));
      }
      body.append(sites);
    }
    if(!b){
      const label=el('label');label.append(visible,L('로그인용 Chrome 창도 표시','Also show a Chrome window for sign-in'));
      body.append(label,hint(L('참여 계정마다 새 임시 세션을 엽니다. 로그인이 필요하면 위 옵션을 켜고 분리된 Chrome 창에서 직접 로그인하세요.',
        'Each seat gets a temporary session. For sign-in, select the option above and sign in directly in the separate Chrome window.')));
      return;
    }
    const p=g?.pending;
    if(p){
      const approval=el('section','actionReview'),buttons=el('div','bar');
      approval.append(el('strong','',L('조작 요청 · ','Requested action · ')+'@'+seats.value+' · '+p.origin));
      const verb={open:L('이동','Open'),click:L('클릭','Click'),fill:L('입력','Fill'),enter:'Enter'}[p.action];
      approval.append(el('p','',verb+' · '+(p.label||p.kind)+(p.target?' → '+p.target:'')+(p.value?' → '+p.value:'')));
      buttons.append(button(L('이번만 승인','Approve once'),()=>mutate('approve',{id:p.id}),'primary'),
        button(L('거절','Deny'),()=>mutate('deny',{id:p.id}),'danger'),
        el('small','',L('만료 ','Expires ')+new Date(p.expires).toLocaleTimeString(en?'en-US':'ko-KR')));
      approval.append(buttons);body.append(approval);
    }
    const canvas=el('canvas'),bar=el('div','bar benchControls'),location=el('small','',b.origin||'');
    canvas.id='browserFrame';canvas.width=1120;canvas.height=720;
    canvas.setAttribute('aria-label',L('내부 브라우저 미리보기','Browser preview'));
    let drawing=false;
    async function frame(){
      if(!alive()||!canvas.isConnected||drawing||busy)return;
      drawing=true;clearTimeout(frameTimer);
      try{
        const data=await api('preview');
        if(!alive()||!canvas.isConnected)return;
        const bytes=Uint8Array.from(atob(data.image),c=>c.charCodeAt(0));
        const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
        if(canvas.isConnected){
          canvas.getContext('2d').drawImage(image,0,0);canvas.dataset.ready='true';location.textContent=data.origin;
          if(!editing&&data.origin!==b.origin)load();
        }
        image.close();
      }catch{if(canvas.isConnected){canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);delete canvas.dataset.ready;location.textContent=L('화면을 확인하세요.','Check the browser.')}}
      finally{drawing=false;if(alive()&&canvas.isConnected)frameTimer=setTimeout(frame,2200)}
    }
    if(!shared){
      canvas.className='interactive';
      canvas.onclick=e=>{
        if(!canvas.dataset.ready)return;
        const r=canvas.getBoundingClientRect();
        mutate('click',{x:Math.floor((e.clientX-r.left)*1120/r.width),y:Math.floor((e.clientY-r.top)*720/r.height)});
      };
      for(const dir of ['up','down'])bar.append(button(dir==='up'?L('↑ 위','↑ Up'):L('↓ 아래','↓ Down'),()=>mutate('scroll',{direction:dir})));
    }
    bar.append(button(L('화면 갱신','Refresh view'),frame),location,el('span','spacer'),button(shared?L('공유 중 · 권한 보기','Sharing · Access'):L('작업에 공유','Share with task'),()=>switchTo('permissions')));
    body.append(bar,canvas,hint(shared?L('이 사이트에서 읽기와 스크롤을 허용했습니다. 다른 조작은 요청 내용을 확인하고 승인하세요.',
      'Reading and scrolling are enabled on this site. Review each other action before approval.'):
      L('미리보기에서 클릭하거나 분리된 창에서 조작하세요. 공유 전에는 에이전트가 화면을 읽을 수 없습니다.',
      'Click the preview or use the separate window. The agent cannot read the page until you grant access.')));
    frame();
  }
  panel.sync=()=>{
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(()=>{if(alive()&&!busy&&!editing)load()},120);
  };
  panel.dispose=()=>{
    clearTimeout(refreshTimer);clearTimeout(frameTimer);oauth=null;serial++;
    panel.querySelectorAll('form').forEach(f=>f.reset());panel.remove();
  };
  seats.onchange=()=>{editing=false;tell();load()};
  if(!dialog.open)dialog.showModal();
  load();
}
