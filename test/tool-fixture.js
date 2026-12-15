import assert from 'node:assert/strict';
import {openAgentBrowser} from '../agent-browser.js';
export async function sampleApi(address,options){
  const u=new URL(address);
  assert.equal(options.redirect,'error');
  const out=v=>Response.json(v);
  const token=options.headers?.Authorization;
  if(u.origin==='https://api.notion.com'){
    if(token!=='Bearer TEST-NOTION')return new Response('declined',{status:401});
    assert(options.headers['Notion-Version']);
    if(u.pathname==='/v1/users/me')return out({id:'test-user',name:'Studio'});
    if(u.pathname==='/v1/search'){
      assert.equal(options.method,'POST');
      assert.equal(JSON.parse(options.body).filter.value,'page');
      return out({results:[{object:'page',id:'internal-page',properties:{Name:{type:'title',title:[{plain_text:'Launch plan'}]}}}]});
    }
    if(u.pathname==='/v1/blocks/internal-page/children')return out({has_more:true,results:[
      {type:'paragraph',paragraph:{rich_text:[{plain_text:'Briefing at 10:00'}]}}
    ]});
  }
  if(u.origin==='https://openapi.naver.com'){
    assert.equal(options.headers['X-Naver-Client-Secret'],'TEST-NAVER');
    assert.equal(options.headers['X-Naver-Client-Id'],'example');
    assert.equal(u.pathname,'/v1/search/webkr.json');
    return out({items:[{title:'<b>Useful</b> result',description:'Item &amp; details',link:'https://example.org/'}]});
  }
  if(u.origin==='https://oauth2.googleapis.com')return out({access_token:'TEST-GMAIL-ACCESS',expires_in:3600,scope:'https://www.googleapis.com/auth/gmail.readonly'});
  if(u.origin==='https://gmail.googleapis.com'){
    assert.equal(token,'Bearer TEST-GMAIL-ACCESS');
    if(u.pathname.endsWith('/profile'))return out({emailAddress:'studio@example.test'});
    if(u.pathname.endsWith('/messages'))return out({messages:[{id:'mail1'}]});
    if(u.pathname.endsWith('/mail1'))return out({payload:{headers:[{name:'Subject',value:'Launch date'}],
      parts:[{mimeType:'text/plain',body:{data:Buffer.from('On Friday.').toString('base64url')}},
      {mimeType:'text/plain',filename:'do-not-read.txt',body:{data:Buffer.from('Attachment').toString('base64url')}}]}});
  }
  throw Error('Unexpected fixture URL');
}
export function sampleBrowser(options){
  return openAgentBrowser({...options,channel:process.env.BROWSER_CHANNEL||'chrome',
    resolve:async()=>[{address:'8.8.8.8',family:4}],
    fixture:async route=>{
      const u=new URL(route.request().url());
      if(!['studio.example.test','second.example.test'].includes(u.hostname))return route.abort();
      const en=u.pathname.startsWith('/en'),L=(ko,english)=>en?english:ko;
      const title=L('발표 준비 일정','Presentation schedule');
      const html='<!doctype html><html><title>'+title+'</title><style>body{margin:0;background:#f4f5f9;color:#14253a;font:20px system-ui}header{padding:22px 48px;background:#1f344d;color:white;font-weight:700}main{margin:44px auto;max-width:920px}h1{font-size:36px}button,input{font:inherit;padding:12px 18px;border:1px solid #ddd;background:white;border-radius:6px}button{background:#285bc5;color:white}article{background:white;padding:18px 24px;margin:14px 0;border-radius:8px;display:flex;gap:36px}b{color:#285bc5}</style>'+
        '<header>Studio / '+L('행사 운영','Events')+'</header><main><h1>'+title+'</h1><input type="search" onkeydown="if(event.key===\'Enter\')document.querySelector(\'h1\').textContent=\'Submitted\'" value="'+(u.search?'PRIVATE-VALUE':'')+'" placeholder="'+L('일정 검색','Search schedule')+'"> <button onclick="document.querySelector(\'h1\').textContent=\'Updated\'">'+L('일정 확인','Check dates')+'</button>'+
        '<article><b>10:00</b>'+L('발표 자료 검토','Review slides')+'</article><article><b>13:30</b>'+L('현장 리허설','Venue rehearsal')+'</article><article><b>15:00</b>'+L('참가자 등록','Attendee check-in')+'</article>'+
        (u.search?'<div style="opacity:0"><strong>PRIVATE-INVISIBLE</strong></div><textarea placeholder="Notes">PRIVATE-TEXTAREA</textarea>':'')+
        '<div hidden>PRIVATE-HIDDEN</div><a href="https://example.org/" hidden>PRIVATE-LINK</a><input type="hidden" value="PRIVATE-FORM">'+(u.pathname.endsWith('/login')?'<input type="password">':'')+'</main></html>';
      return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    }});
}
