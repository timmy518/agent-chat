import {presets,servers,importRoutes} from './platforms.js';

export function addAppForm({el,button,input,L,hint,mutate,tell,body,dirty,start,api}){
  const form=el('form','serviceForm appForm');
  form.id='appForm';form.autocomplete='off';
  const field=(text,node)=>{
    const label=el('label','field');label.append(el('span','',text),node);
    node.setAttribute('aria-label',text);return label;
  };
  function select(items,id){
    const node=el('select');node.id=id;
    for(const [value,title] of items)node.add(new Option(title,value));
    return node;
  }
  const picker=select([['mcp',L('원격 MCP 서버','Remote MCP server')],['rest',L('HTTPS API / OpenAPI 가져오기','HTTPS API / import OpenAPI')],
    ...Object.entries(servers).map(([k,p])=>[k,p.label+' · MCP']),
    ...Object.entries(presets).sort((a,b)=>a[1].label.localeCompare(b[1].label,'en')).map(([k,p])=>[k,p.label])],'appPreset');
  const isMcp=()=>picker.value==='mcp'||!!servers[picker.value];
  let metadata;
  const register=input('Register','checkbox'),discovery=el('div'),registration=el('div');
  const label=input(L('연결 이름','Connection name')),url=input('https://','url');
  label.id='appLabel';url.id='appURL';label.required=url.required=true;label.maxLength=60;
  const header=input('X-Api-Key'),user=input('Client ID'),secret=input('','password');
  const oauthURL=input('https://','url'),tokenURL=input('https://','url'),scope=input('scope');
  const resource=input('Resource','checkbox');
  const auth=select([['bearer','Bearer token'],['oauth','OAuth 2.0 + PKCE'],['header',L('API 키 또는 인증 헤더','API key / auth header')],
    ['basic','HTTP Basic'],['none',L('인증 없음','None')]],'appAuth');
  const config=el('div','apiConfig'),file=input('OpenAPI JSON','file');
  file.accept='.json,application/json';file.id='specFile';
  const routeFilter=input(L('경로 또는 작업 이름으로 필터','Filter by path or operation name'),'search');routeFilter.id='routeFilter';
  const routes=el('textarea');routes.rows=6;routes.spellcheck=false;routes.id='routes';
  const grid=el('div','appFields'),extra=el('div','appFields'),note=hint('');
  grid.append(field(L('플랫폼 또는 연결 방식','Platform or connection'),picker),field(L('연결 이름','Connection name'),label));
  form.append(grid,field(L('신뢰하는 HTTPS 주소','Trusted HTTPS URL'),url),note,config,field(L('인증 방식','Authentication'),auth),extra);
  const examples=hint(L('경로 이름과 메서드를 검토하고 허용할 항목만 남기세요. 주소나 예시에 비밀값을 넣지 마세요.',
    'Review methods and paths. Keep only allowed routes. Do not put secrets in URLs or examples.'));
  config.append(field(L('허용할 작업 목록 · JSON','Allowed operations · JSON'),routes),examples,
    field(L('가져올 작업 선택 · 예: /issues','Filter before import, e.g. /issues'),routeFilter),
    field(L('선택 사항 · OpenAPI JSON에서 경로 가져오기','Optional · import paths from OpenAPI JSON'),file));
  const footer=el('div','bar'),confirm=el('button','primary');
  footer.append(confirm);form.append(hint(L('승인한 요청만 실행합니다. 이 주소와 인증 서버를 신뢰하는 경우에만 키를 입력하세요.',
    'Each request needs approval. Enter credentials only for endpoints and identity providers you trust.')),footer);
  form.oninput=dirty;
  const find=button(L('인증 설정 찾기','Discover OAuth settings'),async()=>{
    const old=url.value;
    form.inert=true;
    try{
      const data=await api('discover',{url:old});
      if(!form.isConnected||url.value!==old)return;
      metadata=data;oauthURL.value=data.login;tokenURL.value=data.token;
      registration.replaceChildren(hint(L('발급자 ','Issuer ')+data.issuer));
      register.checked=false;
      if(data.registration){
        registration.append(field(L('이 주소에 Agent Chat 앱 등록을 허용합니다. ','Register Agent Chat at ')+data.registration,register),
          hint(L('연결 해제 후에도 등록은 제공자 측에 남을 수 있습니다.','Registration may remain at the provider after disconnect.')));
      }
      updateRegistration();tell(L('인증과 토큰 주소를 확인하세요.','Review the authorization and token endpoints.'));
    }catch{tell(L('인증 정보를 찾지 못했습니다. 주소를 직접 입력하세요.','Discovery unavailable. Enter endpoints manually.'),true)}
    finally{form.inert=false}
  });
  function updateRegistration(){
    if(register.checked){secret.value='';user.value=''}
    secret.disabled=user.disabled=register.checked;
    confirm.textContent=register.checked?L('앱 등록 및 동의 링크 만들기','Register and create consent link'):L('동의 링크 만들기','Create consent link');
  }
  register.onchange=updateRegistration;
  function clearMetadata(){
    metadata=null;registration.replaceChildren();register.checked=false;secret.disabled=user.disabled=false;
    if(auth.value==='oauth')updateRegistration();
  }
  url.oninput=()=>{clearMetadata();secret.value='';oauthURL.value=tokenURL.value=''};
  oauthURL.oninput=tokenURL.oninput=clearMetadata;
  discovery.append(find,registration);
  function credentials(){
    clearMetadata();
    secret.value='';user.value='';extra.replaceChildren();
    const type=auth.value;
    if(type==='oauth'){
      if(isMcp())extra.append(discovery);
      extra.append(field('Client ID',user),field(L('Client Secret · 선택','Client secret · optional'),secret),
        field(L('인증 주소','Authorization endpoint'),oauthURL),field(L('토큰 주소','Token endpoint'),tokenURL),
        field(L('권한 범위','Scopes'),scope),field(L('서버 주소를 resource로 지정','Send endpoint as resource'),resource),
        hint(L('임시 포트의 http://127.0.0.1/ 콜백을 허용하는 데스크톱 앱이 필요합니다.',
          'Requires a desktop client that accepts a loopback redirect on a dynamic port.')));
    }else if(type!=='none'){
      if(type==='header')extra.append(field(L('헤더 이름','Header name'),header));
      if(type==='basic')extra.append(field(L('사용자 이름','Username'),user));
      extra.append(field(type==='bearer'?'Token':L('인증 값','Credential value'),secret));
    }
    confirm.textContent=type==='oauth'?L('동의 링크 만들기','Create consent link'):isMcp()?
      L('도구 불러오기','Load tools'):L('API 등록','Configure API');
  }
  function choose(){
    const p=presets[picker.value]||servers[picker.value],mcp=isMcp();
    config.hidden=mcp;
    label.value=p?.label||'';url.value=p?.url||'';
    url.placeholder=mcp?'https://example.com/mcp':'https://api.example.com/v1';
    auth.value=p?.auth||(mcp?'oauth':'bearer');header.value=p?.header||'X-Api-Key';
    routes.value=JSON.stringify(p?.routes||[{name:'search',method:'GET',path:'/search',example:{query:{q:'topic'}}}],null,2);
    oauthURL.value=p?.oauth?.login||'';tokenURL.value=p?.oauth?.token||'';scope.value=p?.oauth?.scope||'';
    resource.checked=mcp;file.value='';routeFilter.value='';
    note.textContent=mcp?L('Streamable HTTP 도구를 검색합니다. 실제 도구 호출은 건별로 승인합니다.',
      'Discover Streamable HTTP tools. Each tool call requires separate approval.'):
      L('기본 주소와 경로를 합쳐 호출합니다. API 등록만으로는 인증을 확인하지 않습니다.',
        'Calls use the base URL plus a route. Registration does not verify access.');
    if(picker.value==='kakao')note.textContent+=' · Authorization = KakaoAK <REST API Key>';
    if(picker.value==='discord')note.textContent+=' · Authorization = Bot <token>';
    if(picker.value==='trello')note.textContent+=' · Authorization = OAuth oauth_consumer_key="…", oauth_token="…"';
    credentials();
  }
  let readIndex=0;
  const readSpec=async()=>{
    const n=++readIndex;
    const f=file.files[0];if(!f)return;
    try{
      if(f.size>4000000)throw Error();
      const result=importRoutes(JSON.parse(await f.text()),routeFilter.value);
      if(n!==readIndex||f!==file.files[0])return;
      routes.value=JSON.stringify(result,null,2);tell(L('가져온 경로를 검토하세요.','Review imported routes.'));
    }catch{if(n===readIndex&&file.files[0]===f){routes.value='';tell(L('OpenAPI 2·3 JSON을 확인하고 필터로 1~100개 작업을 선택하세요.','Check OpenAPI 2/3 JSON and filter to 1–100 operations.'),true)}}
  };
  file.onchange=routeFilter.onchange=readSpec;
  picker.onchange=choose;auth.onchange=credentials;
  if(start)picker.value=start;
  choose();
  form.onsubmit=async e=>{
    e.preventDefault();
    try{
      const kind=isMcp()?'mcp':'rest';
      if(!label.value.trim()||/YOUR-SITE/i.test(url.value))throw Error();
      const data={service:'app_'+crypto.randomUUID(),kind,label:label.value.trim(),url:url.value.trim(),
        auth:auth.value,id:user.value.trim(),key:secret.value.trim(),header:header.value.trim(),
        ...(kind==='rest'?{routes:JSON.parse(routes.value)}:{}),
        ...(auth.value==='oauth'?{oauth:{login:oauthURL.value.trim(),token:tokenURL.value.trim(),scope:scope.value.trim(),resource:resource.checked,metadata,register:register.checked}}:{})};
      if(new TextEncoder().encode(JSON.stringify(data)).length>31000)throw Error();
      secret.value='';
      await mutate('connect',data,kind==='rest'&&auth.value!=='oauth'?L('API를 등록했습니다. 첫 요청에서 인증을 확인합니다.',
        'API configured. Access will be checked on first use.'):'');
    }catch{tell(L('주소, 이름, 작업 JSON을 확인하세요. 설정은 31 KB 이하여야 합니다.',
      'Check the address, name and route JSON. Keep the configuration under 31 KB.'),true)}
  };
  body.append(form);
}
