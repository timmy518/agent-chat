// All screenshots are captured from fresh, in-memory hubs with fictional messages.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import WebSocket from 'ws';
import {once} from 'node:events';
import {parseCode} from '../extension/protocol.js';
import {mkdirSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {launch} from '../server.js';
import {demoClients} from '../demo.js';

const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const shots=process.argv.includes('--shots');
const hangul=/\p{Script=Hangul}/u;
const errors=[];
const desktop={width:1366,height:860};
const short={width:390,height:844};

async function testLanguage(lang){
  const en=lang==='en',L=(ko,english)=>en?english:ko,dir='preview/'+lang;
  if(shots)mkdirSync(dir,{recursive:true});
  const app=await launch({clientFactory:async(_room,id)=>({
    async ask(raw){
      const d=JSON.parse(raw.split('Assignment: ').at(-1));
      assert.equal(d.you,id);
      if(id==='muse'&&d.phase==='initiative')return JSON.stringify({text:L('비용을 검토합니다.','Reviewing costs.'),to:'pickle',prompt:L('대관료를 확인해 줘.','Check the rent.')});
      if(id==='pickle')return JSON.stringify({text:L('견적 확인 완료','Quote checked'),share:L('80만 원','800 USD')});
      assert.equal(d.peerReply,L('80만 원','800 USD'));
      return JSON.stringify({text:L('검토 최종안','Reviewed proposal')});
    }
  })}),room=app.room;
  const context=await browser.newContext({viewport:desktop,locale:en?'en-US':'ko-KR'});
  const page=await context.newPage();
  const $=q=>page.locator(q),click=(q,options)=>$(q).click(options),field=$('#compose textarea');
  context.setDefaultTimeout(6000);
  context.on('weberror',error=>errors.push(error.error().message));
  const command=(op,values)=>room.command('user',{op,id:randomUUID(),...values});
  const post=(recipients,text,options)=>command('post',{recipients,text,...options});
  const answer=(job,text,options)=>{
    command('take',{job});
    return command('finish',{job,text,...options});
  };
  async function checkScreen(p=page){
    const data=await p.evaluate(()=>{
      const root=document.querySelector('agent-chat')?.shadowRoot||document;
      const labels=[...root.querySelectorAll('*')].flatMap(el=>[
        ...el.childNodes].filter(child=>child.nodeType===3).map(child=>child.textContent)
        .concat(['title','aria-label','placeholder','alt'].map(key=>el.getAttribute(key)||''),el.matches('textarea,input')?el.value:''));
      const overflow=[...root.querySelectorAll('.wrap,header,.bottom,#compose,.reader,dialog[open],.single main')].filter(
        el=>el.clientWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.id||el.className||el.tagName);
      return {labels:labels.concat(document.title),overflow,lang:document.documentElement.lang};
    });
    if(en)assert.deepEqual(data.labels.filter(s=>hangul.test(s)),[],'English UI must contain no Korean text');
    else assert(data.labels.some(s=>hangul.test(s)));
    assert.equal(data.lang,lang);assert.deepEqual(data.overflow,[]);
  }
  async function capture(name){
    await page.evaluate(()=>document.fonts.ready);
    await checkScreen();
    if(shots)await page.screenshot({path:dir+'/'+name+'.png',animations:'disabled',caret:'hide'});
  }
  const ready=p=>p.getByText(L('허브 연결됨','Hub connected'),{exact:true}).waitFor();
  try{
    const sample=[
      ['duet2','무대 조명 점검표','Stage lighting checklist','조명 방향과 화면 반사를 함께 점검하세요.','Check the lighting angle and screen glare.'],
      ['muse','참가 신청 안내문','Registration instructions','접수 기한과 문의처를 첫 문단에 적었습니다.','The opening includes the deadline and contact details.'],
      ['pickle2','식사 인원 계산','Lunch headcount','진행자와 자원봉사자를 포함해 총 48명입니다.','There are 48 people, including staff and volunteers.'],
      ['muse2','질의응답 순서 정리','Audience questions','현장 질문을 먼저 받고 온라인 질문을 이어 갑니다.','Start with the room, then take online questions.'],
      ['duet','발표 자료 최종 확인','Final slide review','표 안의 수치를 확인하고 글자 크기를 맞췄습니다.','I checked the table and aligned the text sizes.'],
      ['pickle','장비 대여 일정','Equipment pickup','행사 전날 오후에 마이크 두 개를 수령합니다.','Collect two microphones the day before the event.']
    ];
    for(const [id,ko,title,reply,english] of sample){
      const job=post([id],L(ko,title)).jobs[0];
      answer(job,L(reply,english));
    }
    await page.goto(app.url+'/?lang='+lang+'#'+app.owner);
    await ready(page);
    assert(!page.url().includes('#'));
    await click('#conversations .conv:first-of-type');
    await click('[data-menu=convMenu]');await click('#pin');
    await click('#new');
    await click('#tabs [data-service=pickle]');
    await click('#tabs [data-service=multi]');
    await $('#targets input[value=pickle2]').check();
    await field.fill(L('두 발표장의 견적을 비교해 줘.','Compare the quotes for the two venues.'));
    await field.press('Enter');
    await $('#queue button').nth(1).waitFor();
    await $('.banner').waitFor();
    const root=room.history().findLast(v=>v.type==='post');
    assert.deepEqual(root.targets,['pickle','pickle2']);
    const [one,two]=room.all('SELECT id FROM jobs WHERE root=? ORDER BY rowid',root.root);
    answer(one.id,L('대관료는 A홀이 80만 원, B홀이 95만 원입니다. B홀은 장비 대여료가 포함된 금액입니다.','Hall A costs $800 and Hall B costs $950. Equipment rental is included in the price of Hall B.'));
    answer(two.id,L('A홀은 음향 장비가 12만 원, 주차 지원이 5만 원입니다. 합계는 97만 원으로 B홀보다 2만 원 비쌉니다.','Hall A charges $120 for sound and $50 for parking. That brings it to $970, or $20 more than Hall B.'));
    await click('#tabs [data-service=duet]');
    await field.fill(L('휠체어를 이용하는 참가자의 동선도 확인해 줘.','Check the step-free route for wheelchair users.'));
    await field.press('Enter');
    await $('#queue button').waitFor();
    const last=room.history().findLast(v=>v.type==='post');
    assert.equal(last.conversation,root.root);
    const check=room.one('SELECT id FROM jobs WHERE root=?',last.root);
    answer(check.id,L('B홀은 지하철 출구부터 무대까지 계단 없이 이동할 수 있습니다. 안내문에 엘리베이터 위치도 표시하세요.','Hall B has a step-free route from the station exit to the stage. Mark the elevator on the visitor map.'));
    await $('article').nth(4).waitFor();
    await click('#bottomBtn');await capture('desktop');
    await click('#grant');await $('#detail [data-id=duet2]').waitFor();
    await capture('accounts');
    assert.equal(await $('button.chromeTab').count(),2);
    await click('[data-id=duet] button.chromeTab');
    await capture('chrome');
    await page.setViewportSize(short);await checkScreen();
    await click('#pairing .primary');
    await $('#pairing input').waitFor();await checkScreen();
    assert.equal(await $('#pairing input').getAttribute('type'),'password');
    const {agent,token}=parseCode(await $('#pairing input').inputValue());
    assert.equal(agent,'duet');
    await page.setViewportSize(desktop);
    const tab=new WebSocket(app.url.replace('http:','ws:')+'/chrome',{origin:'chrome-extension://'+'c'.repeat(32)});
    await once(tab,'open');
    tab.on('message',raw=>{
      const m=JSON.parse(raw);
      if(m.type==='check')tab.send(JSON.stringify({type:'ready',id:m.id}));
    });
    tab.send(JSON.stringify({type:'hello',agent,token}));
    await $('#detail [data-id=duet] [data-action=arm]').waitFor();await checkScreen();
    assert.equal(await $('#pairing').count(),0);
    assert(!room.enabled.has('duet'));
    await click('[data-id=duet] [data-action=arm]');
    await $('#detail [data-id=duet]').getByText(L('자동 전송 중','Sending enabled')).waitFor();
    await checkScreen();
    const otherSeat=$('#detail [data-id=muse2]');
    await otherSeat.getByRole('button',{name:L('발급','Invite'),exact:true}).click();
    const otherLink=await otherSeat.locator('a').getAttribute('href');
    tab.close();
    await $('#detail [data-id=duet] button.chromeTab').waitFor();
    assert.equal(await otherSeat.locator('a').getAttribute('href'),otherLink);
    assert(!room.enabled.has('duet'));
    await page.keyboard.press('Escape');
    await click('#grant');
    await otherSeat.getByRole('button',{name:L('회수','Revoke'),exact:true}).click();
    await otherSeat.getByRole('button',{name:L('발급','Invite'),exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await click('#grant');
    for(const id of ['muse','pickle','duet']){
      const row=$('#detail [data-id='+id+']');
      await row.locator('[data-action=connect]').click();
      await row.locator('[data-action=arm]').click();
      await row.getByText(L('자동 전송 중','Sending enabled')).waitFor();
    }
    await click('#teamSettings');
    assert(await $('#enableTeam').isDisabled());
    for(const id of ['muse','pickle','duet'])await $('.teamChoices input[value='+id+']').check();
    await $('#starter').selectOption('muse');await capture('team');
    await page.setViewportSize(short);await checkScreen();await page.setViewportSize(desktop);
    await click('#enableTeam');await $('#mode.auto').filter({hasText:L('자율 협업 중','Team active')}).waitFor();
    assert.deepEqual(room.members(),['muse','pickle','duet']);
    const auto=room.history().find(e=>e.via==='initiative');
    await $('#history .body').filter({hasText:L('검토 최종안','Reviewed proposal')}).waitFor();
    assert.equal(room.all("SELECT * FROM jobs WHERE root=? AND state='done'",auto.root).length,3);
    await click('#grant');await click('#teamSettings');await click('#disableTeam');
    await $('#mode').filter({hasText:L('자동 전송 중','Sending enabled')}).waitFor();
    await $('#conversations .conv').filter({hasText:L('두 발표장','Compare the quotes')}).click();
    for(const id of ['muse','pickle','duet']){
      await click('#grant');
      await click('#detail [data-id='+id+'] [data-action=disconnect]');
      await $('#detail [data-id='+id+'] [data-action=connect]').waitFor();
      await page.keyboard.press('Escape');
    }
    await page.setViewportSize(short);await click('#bottomBtn');await capture('mobile');
    await click('#sideToggle');await $('#side').waitFor();
    await click('#scrim',{position:{x:short.width-8,y:80}});
    await click('#jump');await $('#work').waitFor();await click('#closeWork');
    await click('#jump');await $('#people .person').nth(5).click();
    await $('#work').waitFor({state:'hidden'});
    assert.equal(await $('#targets select').inputValue(),'duet2');
    await $('#targets select').selectOption('duet');
    await page.setViewportSize(desktop);
    // A draft and its recipients belong to the selected conversation only.
    const privateDraft=L('이 대화의 초안','Draft for this chat');
    await field.fill(privateDraft);
    const lunch=$('#conversations .conv').filter({hasText:L('식사 인원','Lunch headcount')});
    await lunch.click();
    assert.equal(await field.inputValue(),'','draft crossed conversations');
    assert.equal(await $('#targets select').inputValue(),'pickle2');
    await field.fill(privateDraft+' 2');
    const compare=$('#conversations .conv').filter({hasText:L('두 발표장','Compare the quotes')});
    await compare.click();assert.equal(await field.inputValue(),privateDraft);
    assert.equal(await $('#targets select').inputValue(),'duet');
    await lunch.click();assert.equal(await field.inputValue(),privateDraft+' 2');
    await compare.click();assert.equal(await field.inputValue(),privateDraft);
    await click('#new');assert.equal(await field.inputValue(),'');
    assert.equal(await $('#targets select').inputValue(),'muse');
    await field.fill('temporary draft');await click('#all');
    assert.equal(await field.inputValue(),'');
    await click('#new');assert.equal(await field.inputValue(),'temporary draft');
    await field.fill('');await compare.click();
    await click('#filter');
    assert.doesNotMatch(JSON.stringify(room.history()),/temporary draft|Draft for this chat|이 대화의 초안/);
    assert(!await page.evaluate(text=>JSON.stringify(localStorage).includes(text),privateDraft));
    const next=post(['muse'],L('초대장에 필요한 항목을 확인해 줘.','Review the invitation details.'));
    answer(next.jobs[0],L('시간과 장소는 적혀 있습니다. 이동 경로 검토를 요청합니다.','The time and venue are listed. I suggest a route review.'),{
      to:['muse2'],prompt:L('초대장에 넣을 지하철 출구와 엘리베이터 위치를 확인해 줘.','Check the station exit and elevator location for the invitation.')
    });
    await click('#queue button');await $('#detail .primary').waitFor();await capture('review');
    // Dismiss immediately, before the server can acknowledge the handoff.
    // A later command response must not reopen this dialog or cover the new chat.
    await $('#detail .primary').evaluate(button=>{
      button.click();
      button.closest('dialog').close();
    });
    await $('#queue button').filter({hasText:L('전달 대기','Queued')}).waitFor();
    await click('#toolsBtn');
    await click('#showAccounts');
    assert.equal(await $('dialog').isVisible(),false);
    await click('#queue button');
    await $('#detail .primary').filter({hasText:L('직접 전달 시작','Start manual delivery')}).waitFor();
    await page.keyboard.press('Escape');await $('dialog').waitFor({state:'hidden'});
    await click('#new');await click('#tabs [data-service=pickle]');await click('#tabs [data-service=multi]');
    await $('#targets input[value=pickle2]').check();await $('#targets input[value=muse2]').check();
    await field.fill(L('발표장 안내와 비용 내역을 각자 검토해 줘.','Review the venue directions and the cost breakdown independently.'));
    await field.focus();await capture('peers');
    await field.press('Shift+Enter');assert((await field.inputValue()).includes('\n'));
    await click('[data-menu=options]');await click('#clearText');
    assert.equal(await field.inputValue(),'');
    await click('#all');await page.keyboard.press('Control+k');
    await $('#find').fill(L('조명','lighting'));
    assert.equal(await $('#conversations .conv').count(),1);
    await $('#find').press('Enter');assert.equal(await $('article').count(),2);
    await click('[data-menu=convMenu]');await click('#hide');
    assert.equal(await $('#conversations .conv').count(),0);
    await $('#showHidden').check();await click('#conversations .conv');
    await click('[data-menu=convMenu]');await click('#hide');
    await $('#showHidden').uncheck();
    assert.equal(await $('#conversations .conv').count(),1);
    await field.press('ArrowUp');
    assert((await field.inputValue()).includes(L('조명','lighting')));
    await click('[data-menu=options]');await click('#enterPref');
    const prev=room.history().length;
    await field.fill('Test');await field.press('Enter');assert.equal(room.history().length,prev);
    await field.press('Control+Enter');await $('#queue button').waitFor();
    await $('#search').fill('Test');assert.equal(await $('article').count(),1);
    await $('#search').fill('');
    await click('#filterButton');await $('#filters input').last().uncheck();
    assert.equal(await $('article.user').count(),0);
    await page.keyboard.press('Escape');
    await click('#toolsBtn');await click('#lang');
    await page.getByText(L('Hub connected','허브 연결됨'),{exact:true}).waitFor();
    await click('#toolsBtn');await click('#lang');await ready(page);
    await $('#conversations .conv').first().waitFor();
    assert.equal(await $('.groupTitle').first().innerText(),L('고정','Pinned'));
    await click('#grant');const invite=$('#detail [data-id=pickle2]');
    await invite.locator('button').last().click();
    const url=await invite.locator('a').getAttribute('href');
    const guest=await context.newPage();await guest.goto(url);
    await guest.locator('#panel').waitFor();await checkScreen(guest);
    assert(!guest.url().includes('#'));
    await page.keyboard.press('Escape');
    await click('#new');await field.fill('@muse2 '+L('자료 점검','Check materials'));await field.press('Control+Enter');
    await $('#queue button').waitFor();await checkScreen();
    for(const width of [320,360,375,430,600,760,768,1024,1101,1260,1440]){
      await page.setViewportSize({width,height:820});await checkScreen();
    }
    console.log('PASS '+lang+' screenshots, language, multi-select, continuation, pin, hide, isolated drafts, keyboard, mobile drawers, participant, viewport checks');
  }finally{await context.close();await app.close()}
}
try{
  for(const lang of ['en','ko'])await testLanguage(lang);
  const demo=await launch({mode:'demo'});
  try{
    demoClients(demo,95);
    const p=await browser.newPage();
    await p.goto(demo.url+'/?lang=en#'+demo.owner);
    await p.getByRole('button',{name:'Forward demo →'}).click({timeout:6000});
    await p.getByText('7 done').waitFor({timeout:8000});
    assert.doesNotMatch(await p.locator('.wrap').innerText(),hangul);
    await p.close();
  }finally{await demo.close()}
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
