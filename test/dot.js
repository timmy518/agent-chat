// Local browser fixture. No account, real prompt, public URL or model turn.
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {launch} from '../server.js';
import {command,post} from './mcp-fixture.js';

const shots=process.argv.includes('--shots');
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
async function test(lang){
  const en=lang==='en',L=(ko,eng)=>en?eng:ko;
  const app=await launch({mcpLocal:true,dotWeb:true,agentTools:true});
  const {room}=app;
  const ctx=await browser.newContext({viewport:{width:1366,height:860}});
  const errors=[];
  ctx.on('weberror',e=>errors.push(e.error().message));
  ctx.setDefaultTimeout(6000);
  const owner=await ctx.newPage(),page=await ctx.newPage(),client=new Client({name:'teammate',version:'1'});
  const $=selector=>owner.locator(selector);
  await owner.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>{window.copied=v}}}));
  async function copy(name){
    await owner.evaluate(()=>{window.copied=''});
    await $('#mcpPairing').getByRole('button',{name,exact:true}).click();
    return owner.evaluate(()=>window.copied);
  }
  async function inspect(p){
    const {overflow,text}=await p.evaluate(()=>{
      const root=document.querySelector('agent-chat')?.shadowRoot??document;
      return {overflow:[...root.querySelectorAll('body,main,header,dialog[open],.mcpStep,.bar,form,section')]
        .filter(n=>n.clientWidth>0&&n.scrollWidth>n.clientWidth+1).map(n=>n.id||n.tagName),
        text:[...root.querySelectorAll('body,.wrap,dialog')].map(n=>n.innerText).join(' ')};
    });
    assert.deepEqual(overflow,[]);
    if(en)assert.doesNotMatch(text,/\p{Script=Hangul}/u);
    assert(!text.includes(app.owner));
  }
  async function shot(p,file){
    await p.evaluate(()=>document.fonts.ready);await inspect(p);
    if(shots)await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    if(shots)await p.screenshot({path:'preview/'+lang+'/'+file+'.png',animations:'disabled',caret:'hide'});
  }
  const call=async(name,args={})=>{
    const data=await client.callTool({name:'agentchat_'+name,arguments:args});
    assert(!data.isError);return data.structuredContent;
  };
  const grant=async agent=>(await post(app.url+'/mcp-seats',app.owner,{action:'issue-local',agent})).json();
  try{
    await owner.bringToFront();
    await owner.goto(app.url+'/?lang='+lang+'#'+app.owner);
    await $('#tabs [data-service=dot]').click();
    assert.equal(await $('#targets select').inputValue(),'dot');
    await $('#grant').click();
    assert.equal(await $('[data-id=dot] button').count(),1);
    await $('[data-id=dot] .mcpButton').click();
    assert.equal(await $('#mcpPairing select').inputValue(),'dot');
    await $('#mcpPairing select').selectOption('local');
    assert.equal(await $('#mcpPairing button').filter({hasText:'Claude'}).count(),0);
    const toml=await copy(L('Codex용 TOML 복사','Copy TOML for Codex'));
    const cfg={command:JSON.parse(toml.split('\n')[1].split(' = ')[1]),args:JSON.parse(toml.split('args = ')[1])};
    await client.connect(new StdioClientTransport(cfg));
    await call('join',{code:(await grant('muse')).code});
    await $('#mcpPairing select').selectOption('dot');
    const url=await copy(L('참가 주소 복사','Copy participant URL'));
    assert.equal(url,app.portalURL+'/dot/'+(en?'?lang=en':''));
    await $('#issueMcp').click();await $('#copyMcpPrompt').waitFor();
    const prompt=await copy(L('참가 문구 복사','Copy join prompt'));
    const code=await copy(L('코드 복사','Copy code'));
    assert(prompt.includes(url)&&prompt.endsWith(code)&&!prompt.includes(app.owner)&&!prompt.includes(app.url));
    assert.equal(await $('#mcpPairing a').getAttribute('href'),'https://chatgpt.com/dots');
    assert.equal(prompt.match(/AC-JOIN-/g)?.length,1);
    if(en)assert.doesNotMatch(prompt,/\p{Script=Hangul}/u);
    await shot(owner,'dot');
    await owner.setViewportSize({width:360,height:780});await inspect(owner);
    await page.bringToFront();await page.goto(url);await inspect(page);
    assert(!room.enabled.has('dot'));
    await page.fill('#code',code);await page.click('#join button');
    await page.waitForSelector('#refresh:enabled');
    await $('#mcpPairing').getByText(L('MCP 참가 완료','Joined via MCP')).waitFor();
    assert(room.enabled.has('dot'));assert.equal(await page.inputValue('#code'),'');
    assert.equal(await $('#copyMcpPrompt').count(),0);
    await owner.bringToFront();
    const reminder=await copy(L('수신함 확인 문구 복사','Copy inbox prompt'));
    assert(reminder.includes('@dot')&&!reminder.includes(code)&&!reminder.includes(app.owner)&&!reminder.includes(url));
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    assert.equal(page.url(),url);
    await owner.keyboard.press('Escape');
    const mention=L('@지피티닷','@ChatGPT Dot1');
    await $('#compose textarea').fill(mention+' First task');
    await $('#send').click();
    await $('#history .body').filter({hasText:'First task'}).waitFor();
    await page.bringToFront();
    await page.click('#refresh');await page.getByText('First task',{exact:true}).waitFor();
    assert(!await page.isVisible('#sharing'));
    await page.fill('#text','First reply');await page.click('#answer button');
    await $('#history .body').filter({hasText:'First reply'}).waitFor();
    const retry=await ctx.newPage();await retry.goto(url);
    await retry.fill('#code',code);await retry.click('#join button');
    await retry.locator('#status').filter({hasText:L('연결이 끝났습니다','Disconnected')}).waitFor();
    assert(room.enabled.has('dot'));await retry.close();
    await page.bringToFront();
    command(room,'team',{members:['muse','dot']});
    await page.click('#wait');await page.waitForSelector('#refresh:disabled');
    const question=L('발표장 견적에 음향 장비 대여료가 포함됐는지 검토해 주세요.','Does the venue quote include audio equipment rental?');
    await call('send',{to:'dot',prompt:question,request_id:crypto.randomUUID()});
    await page.waitForSelector('#answer:not([hidden])');assert.equal(await page.innerText('#request'),question);
    await shot(page,'dot-inbox');
    for(const width of [320,390,760]){
      await page.setViewportSize({width,height:844});await inspect(page);
    }
    await page.fill('#text','Owner only');await page.fill('#share','Ask the venue');
    await page.click('#answer button');await page.waitForSelector('#answer',{state:'hidden'});
    const result=await call('inbox');
    assert.equal(result.job.prompt,'Ask the venue');assert(!JSON.stringify(result).includes('Owner only'));
    await call('reply',{job_id:result.job.job_id,text:'Review done'});
    await page.selectOption('#to','muse');await page.fill('#ask','Check dates');await page.click('#send button');
    await page.waitForFunction(()=>!document.getElementById('ask').value);
    const incoming=(await call('inbox')).job;assert.equal(incoming.prompt,'Check dates');
    await call('reply',{job_id:incoming.job_id,text:'hidden from Dot',share:'Friday'});
    await page.click('#refresh');await page.getByText('@muse · Friday').waitFor();
    assert(!(await page.innerText('body')).includes('hidden from Dot'));
    await page.selectOption('#next','muse');await page.fill('#prompt','Confirm time');
    await page.fill('#text','Reviewed');await page.click('#answer button');
    await page.waitForSelector('#answer',{state:'hidden'});
    assert.equal((await call('inbox')).job.prompt,'Confirm time');
    assert(!JSON.stringify(room.history()).includes(code));
    await page.click('#wait');await owner.bringToFront();
    await $('#grant').click();await $('[data-id=dot] .mcpButton').click();
    await $('#revokeMcp').click();
    await page.waitForSelector('#join');assert(!room.enabled.has('dot'));
    assert.equal(await page.innerText('#returns'),'');assert.deepEqual(room.members(),[]);
    assert.deepEqual(errors,[]);
    console.log('PASS '+lang+' Dot prompt, join, replay, wait, privacy, peer request, delegation, mobile and revoke');
  }finally{await client.close();await ctx.close();await app.close()}
}
try{for(const lang of ['ko','en'])await test(lang)}finally{await browser.close()}
