// Agent Chat presentation for ACC Studio users. All room state stays in the hub.
import {services,serviceOf,mcpOnly} from './accounts.js';
import {T,en} from './lang.js';
export const template=`
<link rel="stylesheet" href="/chat.css">
<div class="wrap">
<header>
 <button id="sideToggle" aria-label="대화 목록">☰</button>
 <strong class="brand"><span id="dot"></span><span>Agent Chat</span></strong>
 <input id="search" type="search" placeholder="기록 검색" aria-label="기록 검색">
 <div class="drop"><button id="filterButton" data-menu="filters">필터</button><div class="menu" id="filters" hidden></div></div>
 <span class="spacer"></span><div id="badges"></div>
 <div class="drop"><button id="toolsBtn" data-menu="tools">도구 ▾</button>
  <div class="menu right" id="tools" hidden>
   <button id="showWork">작업 현황</button><button id="showAccounts">참여 계정</button>
   <button id="invite" hidden>계정 관리</button><button id="appsMenu" hidden>서비스와 브라우저</button><button id="teamMenu" hidden>자율 협업</button><button id="lang">English</button>
   <button id="stop">■ 전체 멈춰</button>
  </div></div>
 <button id="grant" title="계정 · 참여 링크" aria-label="계정 · 참여 링크" hidden>⚙</button>
 <button id="gear" title="설정" aria-label="설정">⚙</button>
</header>
<div class="grid">
 <div id="scrim" hidden></div>
 <aside id="side">
  <div class="sideHead">
   <button class="primary" id="new">＋ 새 대화</button>
   <input type="search" id="find" placeholder="대화 찾기 (제목·계정·내용)" aria-label="대화 찾기">
   <div class="bar"><small id="num"></small><span class="spacer"></span><label><input type="checkbox" id="showHidden"> 숨긴 대화</label><button class="link" id="read">모두 읽음</button></div>
  </div>
  <button class="conv all" id="all">전체 보기 (모든 계정)</button>
  <div id="conversations"></div>
 </aside>
 <main>
  <div id="scroll"><div class="reader">
   <div class="banner" hidden>
    <div class="bnInfo"><div id="bn"></div><small id="bs"></small></div>
    <div class="drop"><button data-menu="convMenu">대화 메뉴 ▾</button>
     <div class="menu" id="convMenu" hidden><button id="pin">고정</button><button id="hide">숨기기</button><button id="cancelThread">이 대화 중지</button></div>
    </div>
    <button id="filter" aria-label="전체 대화 보기" title="전체 대화 보기">× 전체 보기</button>
   </div>
   <div id="history" role="log"></div><div id="draft"></div>
  </div></div>
  <div class="bottom">
   <div id="queue"></div>
   <div class="line options">
    <div class="tabs" id="tabs"></div>
    <div class="drop"><button data-menu="options">옵션 ▾</button>
      <div id="options" class="menu up right" hidden>
       <button id="postOnly">수신자 없이 방에만 게시</button>
       <button id="enterPref">Enter로 보내기</button>
       <button id="clearText">입력 비우기</button>
      </div></div>
    <button class="danger compact" id="stopNow" hidden>■ 전체 멈춰</button>
   </div>
   <div class="line choices"><div id="targets"></div><button id="accountBtn">계정 관리</button><button id="appsBtn" hidden>앱·브라우저</button><span class="spacer"></span><small id="mode">연결 중</small></div>
   <div class="bar delivery"><span id="delivery"></span><span class="spacer"></span><span id="stats"></span></div>
   <p id="notice" role="status"></p>
   <form id="compose">
    <textarea rows="2" maxlength="4000" aria-label="메시지" placeholder="내용 입력"></textarea>
    <div class="bar">
     <button type="button" id="pick" class="icon" title="받는 계정 추가" aria-label="받는 계정 추가">＋</button>
     <button type="button" id="jump" class="icon" title="전달 대기" aria-label="대기 작업 보기">⇢</button>
     <button type="button" id="bottomBtn" class="icon" title="마지막 메시지" aria-label="마지막 메시지">⊙</button>
     <div id="length" class="bar"><meter min="0" value="0" max="4000"></meter><small>0%</small></div>
     <span class="spacer"></span><button class="primary" id="send">보내기</button>
    </div>
   </form>
   <div class="bar foot"><span>⌂</span><button id="place">공동 작업실</button><label><input id="continue" type="checkbox"> 이어서</label><button id="newFoot">새 대화</button><span id="network" role="status">접속 중</span></div>
  </div>
 </main>
 <section id="work">
  <div class="bar panelHead"><b>작업 현황</b><span id="count"></span><span class="spacer"></span><select id="statusFilter" aria-label="작업 필터"><option value="">전체</option><option value="open">진행 중</option><option value="review">승인 대기</option><option value="done">완료</option></select><button id="closeWork">닫기</button></div>
  <div class="panelBody"><h2>참여 계정 <span id="total">0</span></h2><div id="people"></div>
   <h2>요청과 회신</h2><div id="cards"></div>
   <div class="asideinfo"><h2>전달 방식</h2><p id="explain"></p><p id="budget"></p></div>
  </div>
 </section>
</div></div>
<dialog><form method="dialog"><div class="bar"><h2 id="title"></h2><span class="spacer"></span><button aria-label="닫기" class="close">×</button></div></form>
<div id="detail"></div></dialog>`;

export function studio(shadow,{el,button,state,render,go,send,note}){
  const $=q=>shadow.querySelector(q),all=q=>[...shadow.querySelectorAll(q)];
  const field=$('#compose textarea'),wrap=$('.wrap'),pane=$('#scroll');
  const pref=(key,value)=>{try{if(value!==undefined)localStorage.setItem('agent-chat.ui.'+key,JSON.stringify(value));return JSON.parse(localStorage.getItem('agent-chat.ui.'+key))}catch{return null}};
  let selected=[],multi=false,tab='muse',signature='',map=new Map(),items=new Map(),saved={},loaded='',lastRead={},ctrl=!!pref('ctrl'),drawer=pref('drawer')!==false;
  const groups=Object.keys(services);
  const title=id=>state().labels[id]||T('이전 참여자');
  const badge=id=>el('span','chip '+(serviceOf(id)||''),title(id));
  // Keep unfinished messages in the current tab only, never in browser storage.
  const inputs=new Map();
  const excluded=new Set();
  const channel=v=>v.sender==='user'?'user':serviceOf(v.sender);
  const lower=s=>s.trim().toLowerCase();
  const entry=root=>map.get(root)||root;
  const visible=root=>!state().focus||entry(root)===state().focus;
  const match=v=>visible(v.root)&&!excluded.has(channel(v))&&(!$('#search').value||lower(v.text+' '+title(v.sender)+' '+(v.targets||[]).map(title).join(' ')).includes(lower($('#search').value)));
  function index(){
    const {events,room,focus}=state();
    if(room!==loaded){
      if(loaded){inputs.clear();field.value='';selected=[];multi=false;signature=''}
      loaded=room;saved=pref(room+'.rows')||{};lastRead=pref(room+'.read')||{};
    }
    map.clear();items.clear();
    for(const v of events){
      if(v.type==='post')map.set(v.root,v.conversation||v.root);
      const id=entry(v.root);
      if(!items.has(id))items.set(id,{id,title:v.text.split('\n')[0],who:new Set(),count:0,parts:[]});
      const a=items.get(id);
      if(v.sender!=='user')a.who.add(v.sender);
      for(const k of v.targets||[])a.who.add(k);
      a.at=v.at;a.seq=v.seq;a.last=v.text;a.count++;a.parts.push(v.text);
    }
    if(items.has(focus))lastRead[focus]=items.get(focus).seq;
  }
  const hideMenus=()=>{for(const menu of all('.menu'))menu.hidden=true;for(const b of all('[data-menu]'))b.setAttribute('aria-expanded','false')};
  function overlay(which=''){
    wrap.classList.toggle('navOpen',which==='side');wrap.classList.toggle('workOpen',which==='work');
    $('#scrim').hidden=!which;
  }
  function work(on=true){
    if(wrap.clientWidth<=1100)overlay(on?'work':'');
    else{overlay();drawer=on;pref('drawer',drawer);wrap.classList.toggle('wide',drawer)}
  }
  wrap.classList.toggle('wide',drawer);
  $('#sideToggle').onclick=()=>overlay(wrap.classList.contains('navOpen')?'':'side');$('#scrim').onclick=()=>overlay();
  $('#closeWork').onclick=()=>work(false);
  $('#jump').onclick=$('#showWork').onclick=()=>{work();$('#cards').scrollIntoView({block:'nearest'})};
  $('#place').onclick=()=>wrap.clientWidth<=760?overlay('side'):$('#find').focus();
  $('#showAccounts').onclick=()=>{work();$('#people').scrollIntoView({block:'nearest'})};
  $('#invite').onclick=$('#accountBtn').onclick=()=>$('#grant').click();
  $('#stopNow').onclick=()=>$('#stop').click();
  $('#bottomBtn').onclick=()=>pane.scrollTop=pane.scrollHeight;
  $('#gear').dataset.menu='tools';
  $('#lang').textContent=en?'Korean':'English';
  $('#lang').onclick=()=>{const url=new URL(location.href);url.searchParams.set('lang',en?'ko':'en');location.assign(url)};
  shadow.addEventListener('click',e=>{
    const button=e.target.closest('[data-menu]');
    if(button){
      const popup=$('#'+button.dataset.menu),show=popup.hidden;
      hideMenus();popup.hidden=!show;button.setAttribute('aria-expanded',String(show));
    }else if(!e.target.closest('#filters'))hideMenus();
  });
  const shortcut=e=>{
    if(e.key==='Escape'){overlay();hideMenus()}
    if(e.ctrlKey&&e.key.toLowerCase()==='k'&&!$('dialog').open){
      e.preventDefault();if(wrap.clientWidth<=760)overlay('side');$('#find').focus();$('#find').select();
    }
  };
  document.addEventListener('keydown',shortcut);
  const filters=$('#filters');filters.append(el('b','',T('보이는 항목')));
  for(const id of [...groups,'user']){
    const check=el('input');check.type='checkbox';check.checked=true;
    const label=el('label');label.append(check,T(services[id]||'사용자 입력'));filters.append(label);
    if(mcpOnly(id)){label.id=id+'Filter';label.hidden=true}
    check.onchange=()=>{if(check.checked)excluded.delete(id);else excluded.add(id);render()};
  }
  $('#search').oninput=()=>render();$('#statusFilter').onchange=()=>render();
  function restoreInput(id){
    const draft=inputs.get(id);
    inputs.delete(id);
    const last=id&&id!=='new'?state().events.findLast(v=>v.type==='post'&&v.sender==='user'&&entry(v.root)===id):null;
    field.value=draft?.text||'';
    $('#continue').checked=draft?.continuation??(!!id&&id!=='new');
    choose(draft?.targets??last?.targets??(id==='new'?['muse']:[]),draft?.multi);
  }
  const setFocus=(id,submitted=false)=>{
    const prev=state().focus;
    if(id!==prev&&!submitted)inputs.set(prev,{
      text:field.value,targets:[...selected],multi,continuation:$('#continue').checked
    });
    overlay();hideMenus();
    if(id==='new'||id===''){$('#search').value='';excluded.clear();for(const b of all('#filters input'))b.checked=true}
    if(items.has(id)){
      lastRead[id]=items.get(id).seq;pref(loaded+'.read',lastRead);
    }
    go(id);
    if(prev!==id)restoreInput(id);
    if(id==='new')field.focus();
  };
  $('#filter').onclick=$('#all').onclick=()=>setFocus('');
  $('#new').onclick=$('#newFoot').onclick=()=>setFocus('new');
  function submitted(at,text,destination){
    if(state().focus!==at){
      if(inputs.get(at)?.text===text)inputs.delete(at);
      return;
    }
    if(field.value!==text)return;
    field.value='';updateField();
    setFocus(destination,true);
  }
  $('#read').onclick=()=>{for(const row of items.values())lastRead[row.id]=row.seq;pref(loaded+'.read',lastRead);list()};
  $('#find').oninput=$('#showHidden').onchange=()=>list();
  $('#find').onkeydown=e=>{if(e.key==='Enter')$('#conversations .conv')?.click()};
  for(const key of ['pin','hide'])$('#'+key).onclick=()=>{
    const {focus}=state();if(!items.has(focus))return;
    const row=saved[focus]??={};row[key]=!row[key];pref(loaded+'.rows',saved);
    if(key==='hide'&&row.hide)setFocus('');else list();
  };
  $('#cancelThread').onclick=()=>{
    const {jobs,focus}=state();
    for(const root of new Set([...jobs.values()].filter(j=>entry(j.root)===focus).map(j=>j.root)))send('stop',{root});
  };
  function list(){
    const {focus}=state(),box=$('#conversations'),q=lower($('#find').value);
    const rows=[...items.values()].filter(a=>(!saved[a.id]?.hide||$('#showHidden').checked)&&
      (!q||lower([...a.who].map(title).join(' ')+' '+a.parts.join(' ')).includes(q))).sort((a,b)=>b.seq-a.seq);
    $('#num').textContent=en?rows.length+' chats':rows.length+'개';box.replaceChildren();
    $('#all').classList.toggle('sel',!focus);
    const sets=new Map();
    for(const a of rows){
      const date=new Date(a.at);
      const day=saved[a.id]?.pin?T('고정'):date.toDateString()===new Date().toDateString()?T('오늘'):date.toLocaleDateString(en?'en':'ko');
      if(!sets.has(day))sets.set(day,[]);sets.get(day).push(a);
    }
    for(const day of new Set([T('고정'),...sets.keys()])){
      if(!sets.has(day))continue;
      box.append(el('div','groupTitle',day));
      for(const a of sets.get(day)){
        const row=button('',()=>setFocus(a.id),'conv'+(focus===a.id?' sel':''));
        const head=el('div','convTitle');
        if(saved[a.id]?.pin)head.append('↟ ');
        for(const id of [...a.who].slice(0,3))head.append(badge(id));
        head.append(document.createTextNode(a.title));
        const meta=el('div','sub',new Date(a.at).toLocaleString(en?'en-GB':'ko-KR',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})+'  '+a.count+(en?' messages':'건'));
        if(lastRead[a.id]<a.seq||!lastRead[a.id])meta.append(el('span','unread',' ●'));
        row.append(head,el('div','sub',a.last),meta);
        box.append(row);
      }
    }
    const a=items.get(focus);
    $('.banner').hidden=!a;
    if(a){
      $('#bn').replaceChildren(...[...a.who].slice(0,3).map(badge),document.createTextNode(a.title));
      $('#bs').textContent='⌂ '+T('공동 작업실')+' · '+a.count+(en?' messages':'건')+' · '+a.last;
      $('#pin').textContent=saved[focus]?.pin?T('고정 해제'):en?'Pin':'고정';
      $('#hide').textContent=T(saved[focus]?.hide?'숨김 해제':'숨기기');
    }
    $('#delivery').textContent=T('보낼 대화')+' · '+(a?.title||(focus==='new'?T('새 대화'):T('전체 보기')));
  }

  const tabs=$('#tabs'),targets=$('#targets');
  const postLabel=()=>selected.length?selected.map(title).join(', '):T('방에만 게시');
  function updateField(){
    const size=field.value.length;
    $('#length meter').value=size;
    $('#length small').textContent=Math.ceil(size/40)+'%';
    $('#length').title=size+' / 4000';
    $('#enterPref').textContent=(ctrl?'Ctrl+':'')+T('Enter로 보내기');
    const help=(ctrl?'Ctrl+':'')+T('Enter 보내기')+', '+T('Shift+Enter 줄바꿈');
    const who=postLabel();
    field.placeholder=(selected.length?(en?'Message '+who:who+'에게 보낼 내용'):T('내용 입력 · 맨 앞에 @이름으로 호출'))+'. '+help;
    $('#send').title=who+' · '+help;
    field.style.height='auto';field.style.height=Math.min(164,Math.max(48,field.scrollHeight))+'px';
  }
  function choose(ids,asMulti=ids.length>1){
    selected=[...new Set(ids.filter(k=>state().names.includes(k)))];
    if(selected.length)tab=serviceOf(selected[0]);
    multi=asMulti;signature='';refresh();updateField();
  }
  function selectors(){
    const {names}=state();
    tabs.replaceChildren();targets.replaceChildren();
    for(const service of [...groups,'multi']){
      const batch=service==='multi';
      if(!batch&&!names.includes(service))continue;
      const on=batch?multi:!multi&&tab===service&&selected.length>0;
      const b=button(batch?T('여러 계정'):T(services[service]),()=>{
        if(batch)choose(selected,true);
        else choose([selected.find(id=>serviceOf(id)===service)||service]);
        field.focus();
      },service+(on?' on':''));
      b.setAttribute('aria-pressed',String(!!on));b.dataset.service=service;tabs.append(b);
    }
    if(multi){
      for(const id of names){
        const check=el('input'),label=el('label',serviceOf(id));
        check.type='checkbox';check.value=id;check.checked=selected.includes(id);
        label.append(check,title(id));targets.append(label);
        check.onchange=()=>{
          if(check.checked&&selected.length>=state().limit){check.checked=false;note(T('호출 한도를 확인하세요.'));return}
          selected=check.checked?[...selected,id]:selected.filter(k=>k!==id);updateField();
        };
      }
    }else{
      const menu=el('select');menu.setAttribute('aria-label',T('받는 계정'));
      menu.add(new Option(T('방에만 게시'),''));
      for(const id of names)if(!selected.length||serviceOf(id)===tab)menu.add(new Option(title(id),id));
      menu.value=selected[0]||'';
      menu.onchange=()=>{choose(menu.value?[menu.value]:[]);field.focus()};
      targets.append(menu);
    }
    updateField();
  }
  function refresh(){
    const {names,online,demo,ready,jobs}=state();
    const key=names.join('/');
    if(signature!==key){signature=key;selected=selected.filter(k=>names.includes(k));selectors()}
    $('#gear').hidden=!demo;$('#grant').hidden=$('#accountBtn').hidden=$('#invite').hidden=demo;
    $('#dot').classList.toggle('connected',ready);
    $('#badges').replaceChildren();
    for(const service of groups){
      if(mcpOnly(service))$('#'+service+'Filter').hidden=!names.includes(service);
      const ids=names.filter(id=>serviceOf(id)===service);
      if(!ids.length)continue;
      const b=button('',()=>{work();$('#people [data-service="'+service+'"]')?.scrollIntoView({block:'nearest'})},service);
      b.append(el('strong','',T(services[service])),document.createTextNode(' '+T(demo?'모의':'접속')+' '),
        el('em','',ids.filter(id=>online.includes(id)).length+'/'+ids.length));
      $('#badges').append(b);
    }
    const active=[...jobs.values()].filter(j=>!['done','expired','cancelled'].includes(j.state));
    $('#stopNow').hidden=active.length===0;$('#stop').disabled=!active.length;
    $('#cancelThread').disabled=!active.some(j=>visible(j.root));
    $('#continue').disabled=!items.has(state().focus);
  }
  $('#clearText').onclick=()=>{field.value='';updateField();field.focus()};
  $('#enterPref').onclick=()=>{ctrl=!ctrl;pref('ctrl',ctrl);updateField();field.focus()};
  $('#postOnly').onclick=()=>{choose([]);field.focus()};
  $('#pick').onclick=()=>{choose(selected,true);$('#targets input')?.focus()};
  field.oninput=updateField;
  field.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229)return;
    if(e.key==='ArrowUp'&&!field.value){
      const prev=state().events.findLast(v=>v.type==='post'&&v.sender==='user'&&visible(v.root));
      if(prev){e.preventDefault();field.value=prev.text;choose(prev.targets||[]);field.setSelectionRange(field.value.length,field.value.length)}
    }
    if(e.key==='Enter'&&!e.shiftKey&&(!ctrl||e.ctrlKey||e.metaKey)){
      e.preventDefault();$('#compose').requestSubmit();
    }
  };
  const resize=new ResizeObserver(()=>{
    if(en)$('#search').placeholder=wrap.clientWidth<=760?'Search':'Search history';
    if(wrap.clientWidth>1100||wrap.clientWidth>760&&wrap.classList.contains('navOpen'))overlay();
  });
  resize.observe(wrap);
  return {index,list,visible,match,choose,setFocus,entry,refresh,updateField,submitted,
    selectAccount(id){overlay();choose([id]);field.focus()},
    get targets(){return [...selected]},
    get continuation(){return $('#continue').checked&&items.has(state().focus)?state().focus:undefined},
    dispose(){resize.disconnect();document.removeEventListener('keydown',shortcut)}
  };
}
