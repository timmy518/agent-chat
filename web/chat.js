import {draft,readReply,emailDraft} from './relay.js';
import {services,serviceOf} from './accounts.js';
const states={queued:'전달 대기',working:'응답 대기',offered:'수신 확인 중',review:'승인 대기',uncertain:'결과 확인 필요',done:'완료',expired:'기한 만료',cancelled:'중지됨'};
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
    let labels={user:'나',},names=[],remotePortal=false;
    const avatar=id=>el('span','avatar '+(serviceOf(id)||id),labels[id]?.slice(0,1)+(serviceOf(id)?labels[id].match(/\d+$/)?.[0]||'':''));
    const shadow=this.shadowRoot||this.attachShadow({mode:'open'});
    const hub=new URL(this.getAttribute('hub')||location.origin);
    const sessionKey='agent-chat-'+hub.origin;
    const secret=this.accessKey||location.hash.slice(1)||sessionStorage.getItem(sessionKey);
    if(!this.accessKey&&location.hash){sessionStorage.setItem(sessionKey,secret);history.replaceState(null,'',location.pathname)}
    shadow.innerHTML=`
    <link rel="stylesheet" href="/chat.css">
    <div class="wrap">
      <header><div class="brand"><span class="symbol">✳</span> Agent Chat</div><span class="badge" id="mode">연결 중</span>
      <span class="spacer"></span><button id="grant" hidden>계정 · 참여 링크</button><span id="network" role="status">접속 중</span><button id="stop" class="stop">■　전체 멈춰</button></header>
      <div class="grid">
        <aside><h2>참여 계정 <span id="total">0</span></h2><div id="people"></div><div class="asideinfo"><h2>전달 방식</h2><p id="explain"></p><p id="budget"></p></div></aside>
        <main>
          <div class="heading"><h1><span>#</span> 공동 작업실</h1><button id="filter" hidden>전체 대화 보기</button><span class="spacer"></span><span id="stats"></span></div>
          <div id="scroll"><div id="history" role="log"></div><div id="draft"></div></div>
          <div class="bottom"><div id="queue"></div><p id="notice" role="status"></p>
          <form id="compose"><textarea rows="2" maxlength="4000" aria-label="메시지" placeholder="@피클1 @피클2 함께 검토해 줘"></textarea>
          <div class="bar"><span id="hint">맨 앞에 @이름으로 호출 · Shift + Enter 줄바꿈</span><button class="primary">보내기 ↑</button></div></form></div>
        </main>
        <section id="work"><h2>작업 현황 <span id="count"></span></h2><div id="cards"></div></section>
      </div>
    </div>
    <dialog><form method="dialog"><div class="bar"><h2 id="title"></h2><button aria-label="닫기" class="close">×</button></div></form>
    <div id="detail"></div></dialog>`;
    shadow.querySelector('link').href=hub.origin+'/chat.css';
    const $=q=>shadow.querySelector(q), field=$('#compose textarea'), pane=$('#scroll'), dialog=$('dialog');
    let jobs=new Map(),drafts=new Map(),events=[],online=[],seats=[],last=0,room='',focus='',ready=false,demo=false,ws,limit,enabled=[],wait=500,closing=false,retryTimer;
    const pending=new Map();
    const note=s=>{$('#notice').textContent=s};
    const send=(op,values={},done)=>{
      if(!ready||ws.readyState!==1)return note('연결 후 다시 시도하세요.');
      const id=crypto.randomUUID(),payload={op,id,...values};
      pending.set(id,{payload,done});
      ws.send(JSON.stringify(payload));note('');
    };
    const post=text=>send('post',{text},()=>{if(field.value===text)field.value='';focus='';render(true)});
    $('#compose').onsubmit=e=>{e.preventDefault();if(field.value.trim()==='멈춰'){field.value='';stop()}else if(field.value.trim())post(field.value)};
    field.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#compose').requestSubmit()}};
    const stop=()=>send('stop',{},v=>{dialog.close();note(v.cancelled+'건을 중지했습니다. 외부 작업은 앱에서 따로 확인하세요.')});
    $('#stop').onclick=stop;
    $('#filter').onclick=()=>{focus='';render(true)};
    const live=()=>[...jobs.values()].filter(j=>!finished.includes(j.state));
    const describe=j=>(!names.includes(j.target)||(j.sender!=='user'&&!names.includes(j.sender)))?'보류':j.state==='working'?(drafts.has(j.id)?'작성 중':j.channel==='ticket'?'회신 링크 발급':j.channel==='manual'?'직접 전달 중':'응답 대기'):states[j.state];
    function directory(roster){
      labels={user:'나',...roster};
      names=Object.keys(roster).sort((a,b)=>Object.keys(services).indexOf(serviceOf(a))-Object.keys(services).indexOf(serviceOf(b))||a.localeCompare(b,'en',{numeric:true}));
      $('#total').textContent=String(names.length);
      if(dialog.open&&dialog.dataset.job){
        const j=jobs.get(dialog.dataset.job),target=$('#detail select');
        if(target&&j)for(const id of names)if(id!==j.target&&![...target.options].some(o=>o.value===id))target.add(new Option(labels[id]+'에게 넘기기',id));
      }
    }
    function people(){
      const list=$('#people');list.replaceChildren();
      for(const id of names){
        const current=live().filter(j=>j.target===id);
        const active=current.find(j=>['working','offered','uncertain'].includes(j.state))||current[0];
        const row=button('',()=>{field.value='@'+labels[id]+' '+field.value;field.focus()},'person');
        const item=el('span');
        item.append(el('strong','',labels[id]),el('small','',active?describe(active):online.includes(id)?(demo?'모의 접속':seats.includes(id)?'참여 화면 접속':'어댑터 접속'):enabled.includes(id)?'연결 대기':'직접 전달'));
        row.append(avatar(id),item,el('i',online.includes(id)?'online':''));
        row.title=labels[id]+' 호출';list.append(row);
      }
    }
    async function local(path,data){
      const res=await fetch(hub.origin+path,{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify(data)});
      if(!res.ok)throw Error('요청을 처리할 수 없습니다.');
      return res.json();
    }
    function probe(to){
      send('probe',{to},({root})=>{dialog.close();focus=root;render(true);note('번호와 계산값을 대조합니다. 앱 신원은 해당 계정 화면에서 별도로 확인하세요.')});
    }
    $('#grant').onclick=()=>{
      const box=$('#detail');box.replaceChildren();delete dialog.dataset.job;
      $('#title').textContent='계정과 참여 링크';
      const info=el('p','info');
      info.setAttribute('role','status');
      const buttons=el('div','additions');
      for(const [service,name] of Object.entries(services)){
        buttons.append(button('＋ '+name,()=>{
          send('addAccount',{service},({account})=>{
            if(!dialog.open||!buttons.isConnected)return;
            $('#grant').click();
            $('#detail [role=status]').textContent=labels[account]+' 자리를 추가했습니다. 앱 로그인은 별도입니다.';
            $('#detail [data-id="'+account+'"]')?.scrollIntoView({block:'nearest'});
          });
        }));
      }
      box.append(el('p','info','계정마다 한 자리씩 사용하세요. 이름 옆 숫자를 생략하면 1번으로 전달합니다. 분리 창은 이 방과 해당 계정 전용 Edge 프로필입니다. 기존 로그인은 옮기지 않습니다.'),
        buttons,info,
        el('p','info',remotePortal?'HTTPS 참여 링크를 가진 사람은 30분간 해당 자리에서 요청을 읽고 답할 수 있습니다. 해당 계정에만 전달하세요.':'참여 링크는 이 PC에서 30분간 유효합니다. 받은 사람은 그 자리로 요청을 읽고 답할 수 있습니다. 앱 로그인과는 별개입니다.'));
      const trials=el('div','additions');
      for(const [service,label] of Object.entries(services)){
        trials.append(button(label+' 1·2 시험',()=>probe([service,service+'2'])));
      }
      box.append(trials,el('p','info','두 자리에 다른 시험 번호를 보냅니다. 미접속 계정은 직접 전달할 수 있습니다.'));
      for(const agent of names){
        const issued=seats.includes(agent);
        const row=el('div','bar member'),exists=enabled.includes(agent)&&!issued;
        row.dataset.id=agent;
        const label=exists?'어댑터':issued?'회수':'발급';
        const b=button(label,async()=>{
          b.disabled=true;
          try{
            const data=await local('/seat',{agent,revoke:issued});
            if(issued){seats=seats.filter(id=>id!==agent);enabled=enabled.filter(id=>id!==agent);if(dialog.open&&row.isConnected)$('#grant').click();return}
            const a=el('a','',labels[agent]+' 화면 열기 ↗');a.href=data.url;a.target='_blank';a.rel='noreferrer noopener';
            row.replaceChildren(a,button('링크 복사',async()=>{
              try{await navigator.clipboard.writeText(data.url);info.textContent='참여자 전용 주소를 복사했습니다.'}
              catch{info.textContent='링크 메뉴에서 주소를 복사하세요.'}
            }));
            if(remotePortal)row.append(button('초대문 복사',async()=>{
              try{
                await navigator.clipboard.writeText('이 방의 '+labels[agent]+'로 참여해 주세요. '+data.url+' 을 본인 브라우저에서 열고 이 페이지에서 배정된 작업 한 건에 텍스트로 답해 주세요. 답변은 방 관리자에게 보이며, 요청자에게는 요약 칸에 적은 내용만 전달됩니다. 필요한 경우 다른 계정에 검토를 제안하세요. 로그인 정보나 비밀, 링크 자체는 공유하지 말고 다른 사이트나 외부 도구에서 작업하지 마세요.');
                info.textContent='해당 계정에만 보낼 30분 초대문을 복사했습니다.';
              }catch{info.textContent='전용 링크를 직접 복사해 주세요.'}
            }));
            info.textContent='주소는 이 창에서만 보입니다. 다시 발급하려면 먼저 회수하세요.';
          }catch{info.textContent='이미 발급했거나 대기 중인 작업이 있습니다. 해당 작업을 먼저 정리하세요.';b.disabled=false}
        },issued?'danger':'');
        b.disabled=exists;
        row.append(el('strong','',labels[agent]),el('span','spacer'));
        if(serviceOf(agent)!=='pickle'){
          row.append(button('분리 창 열기',async()=>{
            try{await local('/profile',{agent});info.textContent=labels[agent]+' 전용 Edge 창을 요청했습니다. 해당 계정으로 로그인한 뒤 사용하세요.'}
            catch{info.textContent='이 기능은 Edge가 설치된 Windows에서 사용할 수 있습니다.'}
          }));
        }else row.append(el('small','','공식 앱 · 기기별'));
        row.append(button('시험',()=>probe([agent])),b);box.append(row);
      }
      box.append(el('p','info','피클 공식 앱에 로그인한 뒤 해당 계정의 참여 링크를 여세요.'));
      if(!dialog.open)dialog.showModal();
    };
    const activeLabels=()=>Object.fromEntries(names.map(k=>[k,labels[k]]));
    function detail(id){
      const j=jobs.get(id);if(!j)return;
      const box=$('#detail');box.replaceChildren();dialog.dataset.job=id;
      $('#title').textContent=labels[j.sender]+' → '+labels[j.target];
      box.append(el('small','',describe(j)+'　·　'+id.slice(0,8)),el('p','prompt',j.prompt));
      if(j.returned)box.append(el('p','info','요청자에게 공유한 요약 · '+j.returned));
      const add=(label,fn,cls)=>box.append(button(label,fn,cls));
      const change=op=>send(op,{job:id},()=>{if(op==='take'||(op==='approve'&&!enabled.includes(j.target)))detail(id);else dialog.close()});
      const info=el('p','info');
      const copy=async text=>{try{await navigator.clipboard.writeText(text);info.textContent='복사했습니다.'}catch{info.textContent='복사 권한이 없습니다. 본문을 직접 선택해 복사하세요.'}};
      if(!names.includes(j.target)||(j.sender!=='user'&&!names.includes(j.sender))){
        box.append(el('p','warning','보류된 서비스입니다. 이전 기록만 확인할 수 있습니다.'));
        if(!finished.includes(j.state))add('호출 취소',()=>change('cancel'),'danger');
        if(!dialog.open)dialog.showModal();
        return;
      }
      if(j.state==='review'){
        box.append(el('p','info','이 내용만 다음 담당에게 넘깁니다. 외부 행동을 승인하는 것은 아닙니다.'));
        add('전달 승인',()=>change('approve'),'primary');
      }
      if(j.state==='queued'&&!demo){
        const blocked=live().find(x=>x.target===j.target&&x.id!==j.id&&(['working','offered','uncertain'].includes(x.state)||(x.state==='queued'&&[...jobs.keys()].indexOf(x.id)<[...jobs.keys()].indexOf(j.id))));
        if(blocked)info.textContent='먼저 배정된 호출을 완료하거나 취소해 주세요.';
        else{
          add('직접 전달 시작',()=>change('take'),'primary');
          add(remotePortal?'HTTPS 회신 링크':'이 PC용 회신 링크',async()=>{
            try{
              const res=await fetch(hub.origin+'/issue',{method:'POST',headers:{Authorization:'Bearer '+secret,'Content-Type':'application/json'},body:JSON.stringify({job:id})});
              if(!res.ok)throw Error('발급할 수 없습니다.');
              const {url}=await res.json();
              detail(id);
              const link=el('a','','회신 화면 열기 ↗');link.href=url;link.target='_blank';link.rel='noreferrer noopener';
              box.prepend(link);
              box.append(button('링크 복사',()=>copy(url)));
            }catch(e){info.textContent=e.message}
          });
          box.append(el('p','info',remotePortal?'발급한 HTTPS 링크로 15분간 이 작업에만 회신할 수 있습니다.':'회신 링크는 이 PC에서 15분 동안 한 작업에만 유효합니다. 외부 앱의 클라우드에서는 열 수 없습니다.'));
        }
      }
      if(j.state==='uncertain')box.append(el('p','warning','외부 처리 결과를 확인한 후 답을 기록하거나 취소하세요. 같은 요청을 다시 보내지 마세요.'));
      if((j.state==='uncertain'||(j.state==='working'&&['manual','ticket'].includes(j.channel)))&&!demo){
        if(j.state==='working'){
          const message=j.probe?j.prompt:draft(j,activeLabels());
          add('요청문 복사',()=>copy(message));
          const preview=el('div','qr');
          add('휴대폰 QR',async()=>{
            if(preview.childElementCount){preview.replaceChildren();return}
            if(new TextEncoder().encode(message).length>1800){
              info.textContent='QR에 담기에는 요청이 깁니다. 요청문 복사를 이용하세요.';return;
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
              preview.replaceChildren(el('p','info',labels[j.target]+' 요청문만 담았습니다. 해당 계정의 앱에서만 사용하세요.'),canvas);
            }catch{info.textContent='QR을 만들 수 없습니다. 요청문을 복사하세요.'}
          });
          box.append(preview);
        }
        if(!j.probe&&j.state==='working'&&serviceOf(j.target)==='muse'){
          add('메일 초안 저장',()=>{
            const a=el('a');
            a.href=URL.createObjectURL(new Blob([emailDraft(j,activeLabels())],{type:'message/rfc822'}));
            a.download='agent-chat-'+j.target+'-'+id.slice(0,8)+'.eml';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
            info.textContent='받는 주소가 비어 있는 초안입니다. 앱에서 확인한 전용 주소로만 사용하세요.';
          });
        }
        const result=el('textarea'),target=el('select'),prompt=el('textarea');
        result.placeholder='앱에서 확인한 답변을 붙여넣기';result.maxLength=8500;result.rows=4;
        target.add(new Option('여기서 마치기',''));
        for(const k of names)if(k!==j.target)target.add(new Option(labels[k]+'에게 넘기기',k));
        prompt.placeholder='다음 담당에게 전달할 내용만 입력';prompt.hidden=true;prompt.maxLength=4000;
        target.onchange=()=>prompt.hidden=!target.value;
        const share=el('textarea');
        share.placeholder=labels[j.sender]+'에게 돌려줄 요약 (선택, 해당 어댑터에 바로 공유)';
        share.maxLength=2000;share.hidden=j.sender==='user';
        box.append(result);
        if(!j.probe)add('회신 형식 읽기',()=>{
          try{
            const parsed=readReply(result.value,j,activeLabels());
            result.value=parsed.text;target.value=parsed.to;prompt.value=parsed.prompt;prompt.hidden=!parsed.to;
            info.textContent='회신을 분리했습니다. 내용을 확인한 뒤 답변을 등록하세요.';
          }catch(e){info.textContent=e.message}
        });
        box.append(share,target,prompt);
        if(j.probe){target.hidden=true;result.placeholder='시험 번호와 계산 결과를 붙여넣기'}
        if(!j.probe)add('진행 공유',()=>{if(/^ROOM\/1 /.test(result.value.trim())){info.textContent='회신 형식 읽기로 먼저 확인하세요.';return}if(result.value.trim())send('progress',{job:id,text:result.value,share:share.value},()=>{info.textContent='진행 상황을 공유했습니다.';result.value='';share.value=''})});
        add('답변 등록',()=>{
          if(/^ROOM\/1 /.test(result.value.trim())){info.textContent='회신 형식 읽기로 호출 번호와 다음 담당을 확인해 주세요.';return}
          if(result.value.length>4000){info.textContent='답변이 4000자를 초과했습니다.';return}
          if(!result.value.trim()||(target.value&&!prompt.value.trim())){info.textContent='답변과 필요한 전달 내용을 적어 주세요.';return}
          send('finish',{job:id,text:result.value,share:share.value,to:target.value?[target.value]:[],prompt:prompt.value},()=>dialog.close());
        },'primary');
      }
      if(!finished.includes(j.state))add('호출 취소',()=>change('cancel'),'danger');
      box.append(info);
      if(!dialog.open)dialog.showModal();
    }
    function tasks(){
      const cards=$('#cards'),queue=$('#queue'),list=[...jobs.values()].filter(j=>!focus||focus===j.root);
      const open=list.filter(j=>!finished.includes(j.state));
      $('#count').textContent=String(open.length);$('#stats').textContent='완료 '+list.filter(j=>j.state==='done').length+'건';
      cards.replaceChildren();queue.replaceChildren();
      if(!list.length)cards.append(el('p','info','누군가를 호출하면 담당자와 처리 상태가 여기에 표시됩니다.'));
      for(const j of [...open,...list.filter(j=>finished.includes(j.state)).reverse().slice(0,20)]){
        const card=button('',()=>detail(j.id),'card '+j.state),top=el('div','bar');
        top.append(el('b','',labels[j.sender]+' → '+labels[j.target]),el('small','',describe(j)));
        card.append(top,el('span','excerpt',j.prompt));cards.append(card);
        if(!finished.includes(j.state))queue.append(button(labels[j.target]+' · '+describe(j),()=>detail(j.id)));
      }
      if(dialog.open&&finished.includes(jobs.get(dialog.dataset.job)?.state))dialog.close();
    }
    function stream(){
      const d=$('#draft');d.replaceChildren();
      for(const [id,text] of drafts){
        const j=jobs.get(id);
        if(j&&(!focus||j.root===focus))d.append(el('p','typing',labels[j.target]+' 작성 중…　'+text));
      }
      people();tasks();
    }
    function render(scroll=false){
      const log=$('#history'),bottom=pane.scrollHeight-pane.clientHeight-pane.scrollTop<90;
      log.replaceChildren();$('#filter').hidden=!focus;
      if(!events.length){
        const empty=el('div','empty');
        empty.append(el('small','',demo?'LOCAL SIMULATION':'LOCAL ROOM'),el('h3','',demo?'여섯 계정이 이어서 일하는 과정':'첫 작업을 누구에게 맡길까요?'));
        empty.append(el('p','',demo?'뮤즈 두 계정, 피클 두 계정, 듀엣 두 계정이 서로 검토합니다. 실제 앱이나 계정에 전송하지 않습니다.':'이름을 누르거나 @이름을 입력하세요. 요청을 복사해 앱에 옮기고 같은 작업에 답변을 남길 수 있습니다.'));
        log.append(empty);
      }
      if(demo){
        const examples=el('div','examples');
        for(const dir of ['→','←'])examples.append(button(dir==='→'?'정방향 연습 →':'← 역방향 연습',()=>post('@뮤즈1 [연습 '+dir+' 1] 발표 장소를 비교할 기준을 정해 줘.')));
        log.append(examples);
      }
      for(const v of events){
        if(focus&&v.root!==focus)continue;
        const row=el('article'),container=el('div','message'),head=el('div','byline');
        head.append(el('strong','',labels[v.sender]),el('small','',new Date(v.at).toLocaleTimeString('ko',{hour:'2-digit',minute:'2-digit'})));
        const tag=v.type==='blocked'?'호출 보류':v.type==='progress'?'진행 공유':v.via==='manual'?'사용자 전달':v.via==='ticket'?'링크 회신':v.sender!=='user'?(demo?'모의 응답':v.via==='seat'?'참여자':'어댑터'):'';
        if(v.probe)head.append(el('small','tag','번호 일치'));
        if(tag)head.append(el('small','tag',tag));
        head.append(button('#'+v.root.slice(0,6),()=>{focus=v.root;render(true)},'thread'));
        const text=el('p');
        if(v.targets?.length)text.append(el('b','mention',v.targets.map(id=>'@'+labels[id]).join(' ')+'　'));
        text.append(document.createTextNode(v.text));
        container.append(head,text);
        if(v.reason)container.append(el('p','warning',v.reason));
        row.append(avatar(v.sender),container);log.append(row);
      }
      stream();if(scroll||bottom)pane.scrollTop=pane.scrollHeight;
    }
    function apply(v){
      if(v.seq<=last)return;
      if(v.seq!==last+1){ws.close();return}
      last=v.seq;
      if(v.type==='state'){
        for(const k of [v.job.sender,v.job.target])if(!Object.hasOwn(labels,k))labels[k]='이전 참여자';
        v.job.returned=jobs.get(v.job.id)?.returned;
        jobs.set(v.job.id,v.job);
        if(v.job.state!=='working')drafts.delete(v.job.id);
      }else if(v.type==='return'){
        const j=jobs.get(v.jobId);
        if(j)j.returned=v.text;
      }else if(v.type!=='account')events.push(v);
    }
    function connect(){
      if(closing)return;
      if(!secret){note('실행 창에 표시된 전체 주소로 접속하세요.');return}
      ws=new WebSocket(hub.origin.replace(/^http/,'ws')+'/ws');
      ws.onopen=()=>ws.send(JSON.stringify({type:'hello',key:secret,room,after:last}));
      ws.onmessage=e=>{
        const m=JSON.parse(e.data);
        switch(m.type){
          case 'welcome':
            if(room&&room!==m.room){last=0;events=[];jobs.clear();pending.clear();focus='';dialog.close()}
            directory(m.roster);remotePortal=m.remotePortal;
            room=m.room;demo=m.mode==='demo';limit=m.limit;enabled=m.enabled;
            $('#grant').hidden=demo;
            $('#mode').textContent=demo?'모의 연습':'직접 전달';
            $('#explain').textContent=demo?'여섯 계정의 모의 연결입니다. 답변은 연습용으로 미리 작성했습니다.':'외부 앱에 자동 전송하지 않습니다. 작업을 눌러 요청과 답을 옮기세요.';
            $('#budget').textContent='한 작업에 최대 '+limit+'회 호출';break;
          case 'directory':directory(m.roster);people();break;
          case 'history':m.events.forEach(apply);break;
          case 'presence':
            online=m.connected;seats=m.seats;enabled=m.enabled;
            if(!demo){
              $('#mode').textContent=enabled.length?'참여 모드':'직접 전달';
              $('#explain').textContent=enabled.length?'연결한 참여자에게 해당 요청을 전달합니다. 참여자 이름은 앱 계정 인증을 뜻하지 않습니다.':'계정 · 참여 링크에서 계정별 창을 여세요. 번호를 생략하면 1번만 호출합니다.';
            }
            people();break;
          case 'ready':ready=true;wait=500;$('#network').textContent='허브 연결됨';render(true);
            for(const {payload} of pending.values())ws.send(JSON.stringify(payload));break;
          case 'event':apply(m.event);render();break;
          case 'draft':drafts.set(m.job,m.text);stream();if(pane.scrollHeight-pane.scrollTop-pane.clientHeight<140)pane.scrollTop=pane.scrollHeight;break;
          case 'ok':pending.get(m.id)?.done?.(m.value);pending.delete(m.id);break;
          case 'error':pending.delete(m.id);note(m.error);if(dialog.open)$('#detail').append(el('p','warning',m.error));break;
        }
      };
      ws.onclose=e=>{
        ready=false;online=[];drafts.clear();stream();$('#network').textContent='연결 끊김';
        if(e.code===1008){note('실행 창에서 새 관리 주소를 열어 주세요.');return}
        if(!closing){retryTimer=setTimeout(connect,wait);wait=Math.min(wait*2,8000)}
      };
    }
    this.dispose=()=>{closing=true;clearTimeout(retryTimer);ws?.close()};connect();
  }
  disconnectedCallback(){this.dispose?.()}
}
customElements.define('agent-chat',AgentChat);
