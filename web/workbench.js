import {en} from './lang.js';

const L=(ko,english)=>en?english:ko;
import {addAppForm} from './connect-app.js';
import {presets,servers} from './platforms.js';
const google={gmail:'Gmail',sheets:'Google Sheets',drive:'Google Drive',docs:'Google Docs',slides:'Google Slides',
  calendar:'Google Calendar',tasks:'Google Tasks',contacts:'Google Contacts'};
const base={notion:'Notion',...google,naver:L('네이버 검색','NAVER Search'),browser:L('내부 브라우저','Browser')};
const aliases={notion:'노션',gmail:'지메일 구글메일',sheets:'구글시트 스프레드시트',drive:'구글드라이브',docs:'구글문서 독스',slides:'구글슬라이드 프레젠테이션',
  calendar:'구글캘린더 일정',tasks:'구글태스크 할일',contacts:'구글연락처 주소록',naver:'네이버 검색',slack:'슬랙',github:'깃허브',gitlab:'깃랩',
  jira:'지라',confluence:'컨플루언스',linear:'리니어',asana:'아사나',todoist:'투두이스트',clickup:'클릭업',trello:'트렐로',dropbox:'드롭박스',
  box:'박스',figma:'피그마',airtable:'에어테이블',hubspot:'허브스팟',zoom:'줌',discord:'디스코드',kakao:'카카오 다음',youtube:'유튜브',chat:'구글챗',
  outlook:'아웃룩 메일',mscalendar:'아웃룩 캘린더',onedrive:'원드라이브',teams:'팀즈',onenote:'원노트',sharepoint:'셰어포인트',excel:'엑셀',
  mstodo:'마이크로소프트 투두',atlassian:'아틀라시안',canva:'캔바',stripe:'스트라이프',cloudflare:'클라우드플레어',supabase:'수파베이스',learn:'마이크로소프트',openaidocs:'오픈에이아이 문서'};
const notes={
  notion:L('공유 페이지 읽기 · 본문 추가 · 하위 페이지','Read shared pages, append text and create subpages'),
  gmail:L('메일 읽기 · 초안 저장 · 발송','Search, read, draft and send messages'),
  sheets:L('범위 읽기 · 새 파일 · 행 추가 · 셀 수정','Read ranges, create files, append or update cells'),
  docs:L('문서 읽기 · 새 문서 · 본문 추가','Read, create and append to documents'),
  drive:L('파일 검색 · 텍스트 읽기 · 폴더 생성','Find files, read text and create folders'),
  slides:L('슬라이드 읽기 · 새 자료 · 장표 추가','Read, create and add slides'),
  calendar:L('기본 캘린더 일정 조회 · 추가','Find and add primary calendar events'),
  tasks:L('기본 목록 조회 · 할 일 추가','Find and add tasks in the default list'),
  contacts:L('연락처 검색 · 추가','Find and create contacts'),
  naver:L('웹문서 검색 · 네이버 메일은 내부 브라우저에서 열기','Web search. Open NAVER Mail in the browser.')
};
const links={notion:'https://www.notion.so/my-integrations',gmail:'https://console.cloud.google.com/apis/credentials',naver:'https://developers.naver.com/apps/'};
export function workbench({el,button,box,dialog,local,names,initial,accounts,review}){
  const labels={...base},oauth=new Map();
  let adding=false,preset='',filter='';
  const panel=el('section','workbench'),head=el('div','bar benchHead'),tabs=el('div','benchTabs'),body=el('div'),note=el('p','benchStatus');
  panel.id='workbench';note.setAttribute('role','status');
  const seats=el('select');seats.id='benchSeat';seats.setAttribute('aria-label',L('참여 계정','Seat'));
  for(const [id,name] of Object.entries(names))seats.add(new Option(name,id));
  seats.value=initial;
  const state=el('small'),reload=button(L('새로고침','Refresh'),()=>load());
  head.append(el('strong','',L('참여 계정','Seat')),seats,state,el('span','spacer'),reload);
  panel.append(head,tabs,note,body);box.replaceChildren(panel);
  let view=review?'browser':'services',info,serial=0,busy=false,editing=false,refreshTimer,frameTimer;
  const alive=()=>dialog.open&&panel.isConnected;
  const api=(action,data={})=>local('/workspace-tools',{agent:seats.value,action,...data});
  const tell=(s='',warn=false)=>{note.textContent=s;note.classList.toggle('warn',warn)};
  const tabNames={services:L('서비스 연결','Services'),browser:L('내부 브라우저','Browser'),permissions:L('작업별 권한','Task access')};
  function switchTo(name){
    if(busy)return;
    editing=false;adding=false;view=name;tell();load();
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
    if(review){view=info.grant?.pending?.service?'permissions':'browser';review=false}
    state.textContent=info.joined?L('MCP 접속','MCP connected'):L('미접속','Offline');
    state.className=info.joined?'linked':'';
    for(const b of tabs.children){
      b.setAttribute('aria-pressed',String(b.dataset.tab===view));
      b.textContent=tabNames[b.dataset.tab]+(b.dataset.tab===(info.grant?.pending?.service?'permissions':'browser')&&info.grant?.pending?' •':'');
    }
    for(const id of Object.keys(labels))if(!base[id])delete labels[id];
    for(const [id,c] of Object.entries(info.services))if(c.kind)labels[id]=c.label;
    for(const id of oauth.keys())if(!info.services[id]||info.services[id].ready)oauth.delete(id);
    if(info.grant?.pending?.service)serviceReview(info.grant.pending);
    if(view==='services')services();
    if(view==='permissions')permissions();
    if(view==='browser')browser();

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
      if(result.authorize)oauth.set(data.service,result.authorize);
      if(action==='connect'){adding=false;filter=''}
      if(action==='disconnect')oauth.delete(data.service);
      tell(success);
    }catch{
      if(action==='connect'&&adding){busy=false;body.inert=false;seats.disabled=false;editing=true}
      tell(action==='connect'?L('연결하지 못했습니다. 앱 유형, 키와 읽기 권한을 확인하세요.','Connection failed. Check the app type, key and read permissions.'):
        L('처리를 확인할 수 없습니다. 주소, Chrome 설치, 작업과 권한을 확인하세요.','Not confirmed. Check the URL, Chrome installation, task and permissions.'),true);
    }finally{
      busy=false;seats.disabled=false;body.inert=false;
      if(alive()&&!(adding&&editing))await load();
    }
  }
  function serviceReview(p){
    const section=el('section','actionReview'),bar=el('div','bar');
    section.id='serviceReview';
    const verbs={update:L('셀 수정','Update cells'),append:L('추가','Append'),send:L('메일 발송','Send email'),draft:L('초안 저장','Save draft'),
      create:L('새로 만들기','Create'),folder:L('폴더 만들기','Create folder'),add_slide:L('장표 추가','Add slide')};
    section.append(el('strong','',L('실행 승인 요청','Review operation')+' · @'+seats.value+' · '+labels[p.service]+' / '+(p.kind==='native'?verbs[p.operation]:p.operation)));
    const task=info.jobs.find(j=>j.id===info.grant.job);
    if(task)section.append(hint((task.from==='user'?L('내 요청','My request'):'@'+task.from)+' · '+task.text));
    if(p.kind==='native'){
      const names={text:L('본문','Text'),subject:L('제목','Subject'),to:L('받는 사람','To'),title:L('제목','Title'),
        range:L('셀 범위','Range'),notes:L('메모','Notes'),email:L('메일 주소','Email'),name:L('이름','Name'),start:L('시작','Start'),end:L('종료','End')};
      section.append(el('p','',p.label+(p.title?' · '+p.title:'')));
      for(const [key,value] of Object.entries(p.args)){
        if(key==='values'){
          const wrap=el('div','sheetReview'),table=el('table');
          const start=/([A-Za-z]+)(\d+)(?::[A-Za-z]+\d+)?$/.exec(p.args.range);
          const column=label=>[...label.toUpperCase()].reduce((n,c)=>n*26+c.charCodeAt(0)-64,0);
          const letters=n=>n?letters(Math.floor((n-1)/26))+String.fromCharCode(65+(n-1)%26):'';
          const head=el('tr');head.append(el('th'));
          const width=Math.max(...value.map(row=>row.length));
          for(let i=0;i<width;i++)head.append(el('th','',letters(column(start[1])+i)));
          table.append(head);
          value.forEach((row,i)=>{
            const tr=el('tr');tr.append(el('th','',p.operation==='append'?'+'+(i+1):Number(start[2])+i));
            for(const v of row)tr.append(el('td','',typeof v==='string'&&v===''?'""':String(v)));
            table.append(tr);
          });
          wrap.append(table);section.append(wrap);
          if(p.operation==='append')section.append(hint(L('표 뒤에 새 행을 삽입합니다. 실제 위치는 Sheets에서 결정합니다.','Sheets determines where to insert new rows after the table.')));
        }else{
          const row=el('p','reviewValue');row.append(el('small','',names[key]||key),el('span','',value));section.append(row);
        }
      }
      const details=el('details');
      details.append(el('summary','',L('요청 주소와 원본 입력','Request URL and raw input')),el('p','',p.target),el('pre','reviewInput',JSON.stringify(p.args,null,2)));
      section.append(details);
    }else section.append(el('p','',p.target),el('pre','reviewInput',JSON.stringify(p.args,null,2)));
    section.append(hint(L('대상과 모든 입력을 확인하세요. 승인하면 외부 서비스에서 즉시 실행되며 응답이 참여 앱에 전달됩니다.',
        'Verify the destination and all inputs. Approval immediately runs the request and shares its result with the app.')));
    bar.append(button(L('이번만 승인','Approve once'),()=>mutate('approve',{id:p.id},L('실행했습니다.','Executed.')),'primary'),
      button(L('거절','Deny'),()=>mutate('deny',{id:p.id}),'danger'),
      el('small','',L('만료 ','Expires ')+new Date(p.expires).toLocaleTimeString(en?'en-US':'ko-KR')));
    section.append(bar);body.append(section);
  }
  function services(){
    const line=el('div','bar sourceTools');
    const add=(key='mcp')=>{adding=true;preset=key;filter='';tell();draw()};
    const search=input(L('서비스 검색','Find a service'),'search');
    search.id='sourceFilter';search.value=filter;
    if(adding){
      line.append(button(L('← 서비스 목록','← Services'),()=>{adding=false;tell();draw()}));
      body.append(line);
      addAppForm({el,button,input,L,hint,mutate,tell,body,dirty:()=>{editing=true},start:preset,api});
      editing=true;return;
    }
    line.append(search,button('+ MCP',()=>add()),button('+ API / OpenAPI',()=>add('rest')));
    body.append(line,hint(L('연결 후 작업별 권한에서 공유할 대상을 선택하세요. 쓰기와 외부 도구 호출은 건별 승인이 필요합니다.',
      'Connect here, then grant access to a task. Writes and external calls require individual approval.')));
    const grid=el('div','providerGrid'),extras=el('div','extraApps');
    body.append(grid);
    const ids=[...new Set([...Object.keys(info.services), 'notion','gmail','sheets','naver','drive','docs','slides','calendar','tasks','contacts'])];
    for(const id of ids){
      const c=info.services[id],row=el('section','sourceCard'),line=el('div','bar');
      row.dataset.source=id;
      const mark=el('span','sourceMark '+id,c?.kind?(c.kind==='rest'?'A':'M'):id==='notion'||id==='naver'?'N':id==='gmail'?'G':labels[id].split(' ').at(-1)[0]),title=el('div','sourceTitle');
      const detail=c?.kind?(c.kind==='rest'?'API':'MCP')+' · '+new URL(c.endpoint).hostname+(c.count?' · '+c.count+' '+L('개 작업','operations'):''):notes[id];
      title.append(el('strong','',labels[id]),el('small','',detail));
      line.append(mark,title);
      if(c){
        const tag=el('small',c.ready?'linked':'',c.ready?(c.kind==='rest'?L('등록됨','Configured'):L('연결됨','Connected')):L('승인 대기','Pending'));
        line.append(tag,button(c.ready?L('해제','Disconnect'):L('취소','Cancel'),()=>mutate('disconnect',{service:id}),'danger'));
        row.append(line);
        if(c.ready)row.append(hint((c.kind?c.endpoint:c.label+(c.write?L(' · 승인 후 쓰기',' · Approval for writes'):L(' · 읽기 전용',' · Read only')))+(c.expires?' · '+L('만료 ','Expires ')+new Date(c.expires).toLocaleTimeString(en?'en-US':'ko-KR'):'')));
        else if(oauth.has(id)){
          row.append(external(c.kind?L('계정 선택 및 동의','Choose an account and authorize'):L('Google에서 계정 선택 및 동의','Choose account and authorize with Google'),oauth.get(id)));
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
        if(google[id]){
          file.accept='.json,application/json';
          const names={sheets:'Sheets + Drive',docs:'Docs + Drive',slides:'Slides + Drive',contacts:'People'};
          form.append(hint((names[id]||google[id])+' API · '+L('데스크톱 앱의 OAuth JSON을 선택하세요. 비밀번호는 입력하지 마세요.',
            'Choose the desktop OAuth JSON. Never enter an account password.')),file);
        }else{
          if(id==='naver')form.append(client);
          form.append(key);
        }
        const write=input(L('쓰기 요청 허용','Enable write requests'),'checkbox');
        write.className='writeScope';
        if(id!=='naver'){
          const group=el('label');
          group.append(write,L('쓰기 요청도 허용 · 실행 전 매번 확인','Allow write requests · review each one'));
          form.append(group);
        }
        const buttons=el('div','bar');
        const submit=el('button','primary',google[id]?L('동의 링크 만들기','Create consent link'):L('연결 확인','Verify connection'));
        buttons.append(submit,external(L('개발자 설정','Developer settings'),links[id]||links.gmail));form.append(buttons);
        form.onsubmit=async e=>{
          e.preventDefault();
          try{
            let auth={id:client.value.trim(),key:key.value.trim()};
            if(google[id]){
              const f=file.files[0];if(!f||f.size>32768)throw Error();
              const cfg=JSON.parse(await f.text()).installed;
              if(!cfg?.client_id||!form.isConnected)throw Error();
              auth={id:cfg.client_id,key:cfg.client_secret};
            }
            auth.write=id!=='naver'&&write.checked;form.reset();await mutate('connect',{service:id,...auth});
          }catch{tell(L('데스크톱 앱의 OAuth JSON을 확인하세요.','Choose a valid desktop OAuth JSON file.'),true)}
        };
      }
      grid.append(row);
    }
    const starterTitle=el('h3','presetTitle',L('API 연결 예시','API templates')+' · '+Object.keys(presets).length);
    const mcps=el('div','extraApps'),mcpTitle=el('h3','presetTitle',L('공식 MCP 서버','Official MCP servers')+' · '+Object.keys(servers).length);
    for(const [key,p] of Object.entries(servers)){
      const b=button(p.label,()=>add(key));b.dataset.preset=key;mcps.append(b);
    }
    body.append(mcpTitle,mcps,starterTitle,extras);
    for(const [key,p] of Object.entries(presets).sort((a,b)=>a[1].label.localeCompare(b[1].label,'en'))){
      const b=button(p.label,()=>add(key));b.dataset.preset=key;extras.append(b);
    }
    const none=hint(L('검색한 서비스가 없으면 MCP 또는 API를 직접 등록하거나 내부 브라우저를 사용하세요.',
      'For other services, add an MCP server, configure an API or use the browser.'));
    body.append(none);
    const applyFilter=()=>{
      filter=search.value;
      const compact=s=>s.normalize('NFKC').toLowerCase().replace(/\s/g,'');
      const q=compact(filter);
      const match=(id,value)=>compact(id+' '+value+' '+(aliases[id.replace(/mcp$/,'')]||'')).includes(q);
      for(const row of grid.children)row.hidden=!match(row.dataset.source,row.querySelector('.sourceTitle').textContent);
      for(const b of [...extras.children,...mcps.children])b.hidden=!match(b.dataset.preset,b.textContent);
      starterTitle.hidden=![...extras.children].some(b=>!b.hidden);
      mcpTitle.hidden=![...mcps.children].some(b=>!b.hidden);
      none.hidden=!mcpTitle.hidden||!starterTitle.hidden||[...grid.children].some(r=>!r.hidden);
    };
    search.oninput=applyFilter;applyFilter();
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
      if(!['notion','gmail','naver','sheets','browser'].includes(source)&&!info.services[source])continue;
      const ready=source==='browser'?info.browser?.origin:info.services[source]?.ready;
      const label=el('label','sourceChoice'),check=el('input');check.type='checkbox';check.value=source;
      check.disabled=!ready;check.checked=!!g?.sources.includes(source);
      check.onchange=()=>{editing=true;validate()};
      const c=info.services[source];
      const description=source==='browser'?info.browser?.origin:c?.endpoint||(c?.label?c.label+(c.write?L(' · 승인 후 쓰기',' · Approval for writes'):L(' · 읽기 전용',' · Read only')):'');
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
    body.append(hint(L('선택한 기본 서비스의 자료를 참여 앱이 읽을 수 있습니다. 쓰기와 외부 호출은 매번 승인합니다. 새 권한은 기존 권한을 대체하며 작업이나 접속이 끝나면 사라집니다.',
      'The app can read selected native services. Writes and external calls require approval. New access replaces prior grants and ends on completion or disconnect.')));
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
      for(const [title,address] of [['Notion','https://www.notion.so/'],['Gmail','https://mail.google.com/'],['Sheets','https://sheets.google.com/'],['Drive','https://drive.google.com/'],[L('네이버','NAVER'),'https://www.naver.com/'],[L('네이버 메일','NAVER Mail'),'https://mail.naver.com/']]){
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
    if(p&&!p.service){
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
    clearTimeout(refreshTimer);clearTimeout(frameTimer);oauth.clear();serial++;
    panel.querySelectorAll('form').forEach(f=>f.reset());panel.remove();
  };
  seats.onchange=()=>{editing=false;tell();load()};
  if(!dialog.open)dialog.showModal();
  load();
}
