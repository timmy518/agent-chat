import jsQR from 'jsqr';
import {chromium} from 'playwright-core';
import {launch} from '../server.js';
import {demoClients} from '../demo.js';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const shots=process.env.SHOTS;
if(shots)mkdirSync(shots,{recursive:true});
const errors=[];
async function pageFor(app){
  const page=await browser.newPage({viewport:{width:1350,height:840}});
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.goto(app.url+'/#'+app.owner);
  await page.getByText('허브 연결됨').waitFor();
  return page;
}
const demo=await launch({mode:'demo'}),manual=await launch(),multi=await launch();
demoClients(demo,320);
try{
  const page=await pageFor(demo);
  const button=(page,name)=>page.getByRole('button',{name,exact:true});
  await page.locator('#people .online').last().waitFor();
  await button(page,'정방향 연습 →').click();
  await page.getByText('완료 7건',{exact:true}).waitFor();
  assert.equal(await page.locator('article').count(),8);
  if(shots)await page.screenshot({path:shots+'/desktop.png'});
  await button(page,'← 역방향 연습').click();
  await page.getByText('완료 14건',{exact:true}).waitFor();
  assert.deepEqual(demo.room.all('SELECT target FROM jobs ORDER BY rowid').slice(-7).map(j=>j.target),['muse','duet2','duet','pickle2','pickle','muse2','muse']);
  await page.locator('.thread').first().click();
  assert.equal(await page.locator('article').count(),8);
  await button(page,'전체 대화 보기').click();
  await button(page,'정방향 연습 →').click();
  await page.locator('.typing').waitFor();
  await page.locator('#stop').click();
  await page.locator('#notice').getByText(/중지했습니다/).waitFor();
  const countBefore=await page.locator('article').count();
  assert.equal(demo.room.history().at(-1).job.state,'cancelled');
  await page.reload();
  await page.getByText('허브 연결됨').waitFor();
  assert.equal(await page.locator('article').count(),countBefore);
  await page.setViewportSize({width:375,height:812});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=375));
  if(shots)await page.screenshot({path:shots+'/mobile.png'});
  console.log('PASS demo forward/reverse, thread, streaming, stop, reload, narrow');
  const p=await pageFor(manual);
  await p.getByLabel('메시지').fill('@피클 서류 항목 점검');
  await p.getByLabel('메시지').press('Enter');
  await button(p,'피클1 · 전달 대기').click();
  await button(p,'직접 전달 시작').click();
  await p.getByPlaceholder('앱에서 확인한 답변을 붙여넣기').fill('공유하지 않을 원문');
  await p.locator('select').selectOption('duet');
  await p.getByPlaceholder('다음 담당에게 전달할 내용만 입력').fill('공개할 요약');
  await button(p,'답변 등록').click();
  await button(p,'클로드듀엣1 · 승인 대기').click();
  if(shots)await p.screenshot({path:shots+'/review.png'});
  await button(p,'전달 승인').click();
  await button(p,'이 PC용 회신 링크').click();
  const href=await p.locator('dialog a').getAttribute('href');
  const task=await browser.newPage();task.setDefaultTimeout(15000);
  task.on('pageerror',e=>errors.push(e.message));
  await task.goto(href);
  await task.getByText('공개할 요약').waitFor();
  assert(!(await task.locator('body').innerText()).includes('공유하지 않을 원문'));
  await task.locator('#answer').fill('최종 의견 <img src=x> @뮤즈');
  await button(task,'결과 제출').click();
  await task.getByText('결과를 전달했습니다.').waitFor();
  await p.getByText('최종 의견 <img src=x> @뮤즈').waitFor();
  assert.equal(await p.locator('img').count(),0);
  assert.equal(manual.room.all('SELECT * FROM jobs').length,2);
  await task.goto(href);await task.reload();
  await task.getByText('회신 페이지를 열 수 없습니다').waitFor();
  await p.setViewportSize({width:360,height:800});
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=360));
  await button(p,'계정 · 참여 링크').click();
  async function seat(name){
    const row=p.locator('#detail .bar').filter({hasText:name});
    await row.getByRole('button',{name:'발급'}).click();
    const link=await row.locator('a').getAttribute('href');
    const guest=await browser.newPage();guest.setDefaultTimeout(15000);
    guest.on('pageerror',e=>errors.push(e.message));
    await guest.goto(link);await guest.getByText(name+' · 참여자 연결').waitFor();
    return guest;
  }
  const muse=await seat('뮤즈1'),pickle=await seat('피클1');
  await p.getByLabel('닫기').click();
  await muse.locator('#to').selectOption('pickle');
  await muse.locator('#ask').fill('표의 누락 항목은?');
  await button(muse,'호출 제안').click();
  await button(p,'피클1 · 승인 대기').click();
  await button(p,'전달 승인').click();
  await pickle.getByText('표의 누락 항목은?').waitFor();
  await pickle.locator('#result').fill('내부 상세 결과');
  await pickle.locator('#share').fill('요약만 전달');
  await button(pickle,'결과 제출').click();
  await muse.locator('#returns').getByText(/요약만 전달/).waitFor();
  assert(!(await muse.locator('body').innerText()).includes('내부 상세 결과'));
  await p.keyboard.press('Escape');
  await button(p,'계정 · 참여 링크').click();
  await p.locator('#detail .bar').filter({hasText:'뮤즈1'}).getByRole('button',{name:'회수'}).click();
  await muse.getByText('참여 연결 종료').waitFor();
  await button(p.locator('[data-id=muse]'),'발급').waitFor();
  await p.keyboard.press('Escape');
  await p.getByLabel('메시지').fill('@뮤즈 호출 문안');
  await p.getByLabel('메시지').press('Enter');
  await button(p,'뮤즈1 · 전달 대기').click();
  await button(p,'직접 전달 시작').click();
  const download=p.waitForEvent('download');
  await button(p,'메일 초안 저장').click();
  assert.match((await download).suggestedFilename(),/agent-chat-muse-.*eml/);
  const current=manual.room.one("SELECT * FROM jobs WHERE target='muse' AND state='working'");
  await p.getByPlaceholder('앱에서 확인한 답변을 붙여넣기').fill('ROOM/1 '+current.id+'\n검토 완료\nNEXT 뮤즈2\n추가 확인');
  await button(p,'회신 형식 읽기').click();
  assert.equal(await p.locator('#detail select').inputValue(),'muse2');
  await button(p,'답변 등록').click();
  await button(p,'뮤즈2 · 승인 대기').waitFor();
  console.log('PASS two browser participants, peer request, return, revocation, offline email draft and reply parsing');
  // Six independent contexts exchange only the approved request and explicit summary.
  const team=await pageFor(multi);
  await button(team,'계정 · 참여 링크').click();
  if(shots)await team.screenshot({path:shots+'/accounts.png'});
  assert.doesNotMatch(await team.locator('#detail').innerText(),/키링|클릭/);
  const accounts=['muse','muse2','pickle','pickle2','duet','duet2'];
  const panels={};
  const asks={
    muse:'후보지 두 곳의 비교 기준을 검토해 줘.',
    muse2:'예산을 비교할 때 세금이 포함됐는지 확인해 줘.',
    pickle:'비용 목록에서 빠진 항목을 찾아 줘.',
    pickle2:'주말 대관료와 취소 조건을 다시 확인해 줘.',
    duet:'발표장 접근성 점검표에 누락이 있는지 봐 줘.',
    duet2:'휠체어 이용자의 이동 경로를 검토해 줘.'
  };
  for(const id of accounts){
    const row=team.locator('#detail [data-id="'+id+'"]');
    await button(row,'발급').click();
    const url=await row.locator('a').getAttribute('href');
    const tab=await browser.newPage({viewport:{width:390,height:844}});
    tab.setDefaultTimeout(15000);
    tab.on('pageerror',e=>errors.push(e.message));
    await tab.goto(url);
    await tab.getByText(multi.room.roster[id]+' · 참여자 연결').waitFor();
    assert(!tab.url().includes('#'));
    panels[id]=tab;
  }
  await button(team,'＋ 피클').click();
  await team.locator('[data-id=pickle3]').waitFor();
  await panels.pickle.locator('#to option[value=pickle3]').waitFor({state:'attached'});
  await team.keyboard.press('Escape');
  await team.locator('#people .online').nth(5).waitFor();
  for(const [i,id] of accounts.entries()){
    const next=accounts[i^1],tab=panels[id];
    await tab.locator('#to').selectOption(next);
    await tab.locator('#ask').fill(asks[id]);
    await button(tab,'호출 제안').click();
  }
  await team.locator('#queue button').nth(5).waitFor();
  for(const id of accounts){
    assert(await panels[id].locator('#answer').isHidden());
    await button(team,multi.room.roster[id]+' · 승인 대기').click();
    await button(team,'전달 승인').click();
  }
  for(const [i,id] of accounts.entries()){
    const tab=panels[id];
    await tab.getByText(asks[accounts[i^1]],{exact:true}).waitFor();
    await tab.locator('#result').fill(id+' 상세 비공개');
    await tab.locator('#share').fill(id+' 요약');
  }
  if(shots){await team.setViewportSize({width:1440,height:1020});await team.screenshot({path:shots+'/peers.png'})}
  await Promise.all(accounts.map(id=>button(panels[id],'결과 제출').click()));
  for(const [i,id] of accounts.entries()){
    const peer=accounts[i^1],tab=panels[id];
    await tab.locator('#returns').getByText(peer+' 요약').waitFor();
    assert.equal(await tab.locator('#returns p').count(),1);
    assert.doesNotMatch(await tab.locator('body').innerText(),/상세 비공개/);
  }
  await team.reload();await team.getByText('허브 연결됨').waitFor();
  await team.locator('#people').getByText('피클3').waitFor();
  await button(team,'계정 · 참여 링크').click();
  await button(team.locator('[data-id=pickle]'),'회수').click();
  await panels.pickle.getByText('참여 연결 종료').waitFor();
  await button(team.locator('[data-id=pickle]'),'발급').waitFor();
  assert(await panels.pickle2.locator('#panel').isVisible());
  await button(team,'피클 1·2 시험').click();
  await button(team,'피클1 · 전달 대기').click();
  await button(team,'직접 전달 시작').click();
  await button(team,'휴대폰 QR').click();
  const canvas=team.locator('dialog canvas');
  await canvas.waitFor();
  const code=await canvas.evaluate(c=>({pixels:Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data),w:c.width}));
  const decoded=jsQR(new Uint8ClampedArray(code.pixels),code.w,code.w);
  assert.equal(decoded?.data,await team.locator('#detail .prompt').innerText());
  assert(!decoded.data.includes(multi.owner));
  const answer=prompt=>{
    const [,a,b]=prompt.match(/(\d+) \+ (\d+)/);
    return prompt.match(/AC-[A-Z0-9-]+/)[0]+' '+(+a + +b);
  };
  await panels.pickle2.locator('#answer').waitFor();
  const second=answer(await panels.pickle2.locator('#request').innerText());
  await team.getByPlaceholder('시험 번호와 계산 결과를 붙여넣기').fill(second);
  await button(team,'답변 등록').click();
  await team.locator('#detail .warning').getByText(/계정별 시험 번호/).waitFor();
  await team.getByPlaceholder('시험 번호와 계산 결과를 붙여넣기').fill(answer(decoded.data));
  await button(team,'답변 등록').click();
  await panels.pickle2.locator('#result').fill(second);
  await button(panels.pickle2,'결과 제출').click();
  await team.getByText('번호 일치',{exact:true}).nth(1).waitFor();
  console.log('PASS simultaneous peer pairs in six contexts, new account, selective revocation, offline UTF-8 QR, switched response rejection');
  assert.deepEqual(errors,[]);
  console.log('PASS manual take, answer, private handoff, review, one-job link, result, expired link');
}finally{await browser.close();await demo.close();await manual.close();await multi.close()}
