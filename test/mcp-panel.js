import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {launch} from '../server.js';

const shots=process.argv.includes('--shots');
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const errors=[];
async function check(lang){
  const ko=lang==='ko',L=(k,e)=>ko?k:e;
  const server=createServer();
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const portalPort=server.address().port;
  await new Promise(resolve=>server.close(resolve));
  const app=await launch({mcpLocal:true,mcp:true,agentTools:true,portalOrigin:'https://mcp.example.test',portalPort});
  const ctx=await browser.newContext({viewport:{width:1366,height:860}});
  ctx.setDefaultTimeout(5900);
  ctx.on('weberror',e=>errors.push(e.error().message));
  // Keep fictional invitation codes entirely within this test page.
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.copied=s}}}));
  const page=await ctx.newPage(),$=q=>page.locator(q),click=q=>$(q).click();
  const client=new Client({name:'test-panel',version:'1'});
  const copy=async text=>{
    await page.evaluate(()=>{window.copied=null});
    await $('#mcpPairing').getByRole('button',{name:text,exact:true}).click();
    return page.evaluate(()=>window.copied);
  };
  async function screen(){
    const display=await page.evaluate(()=>{
      const root=document.querySelector('agent-chat').shadowRoot;
      const bad=[...root.querySelectorAll('.wrap,header,.bottom,dialog[open],.mcpStep,.mcpSetup,.member')].filter(
        x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+1).map(x=>x.className||x.tagName);
      return {bad,text:root.querySelector('.wrap').innerText+root.querySelector('dialog').innerText};
    });
    assert.deepEqual(display.bad,[]);
    if(!ko)assert.doesNotMatch(display.text,/\p{Script=Hangul}/u);
    assert(!display.text.includes('AC-JOIN-')&&!display.text.includes(process.execPath));
  }
  try{
    await page.goto(app.url+'/?lang='+lang+'#'+app.owner);
    await page.getByText(L('허브 연결됨','Hub connected'),{exact:true}).waitFor();
    await click('#tabs [data-service=mcp]');
    await click('#grant');
    await screen();
    for(const width of [320,360,390,480,740,768,845,920,1024,1101,1260,1440,1366]){
      await page.setViewportSize({width,height:860});
      try{await screen()}catch(e){throw Error('MCP viewport '+lang+' '+width,{cause:e})}
    }
    await click('[data-id=mcp] .mcpButton');
    await page.evaluate(()=>document.fonts.ready);
    await screen();
    if(shots)await page.screenshot({path:'preview/'+lang+'/mcp.png',animations:'disabled',caret:'hide'});
    const cfg=JSON.parse(await copy(L('Claude용 JSON 복사','Copy JSON for Claude'))).mcpServers.agent_chat;
    assert.equal(cfg.command,process.execPath);
    assert.equal(cfg.args[1],new URL(app.url).port);
    const toml=await copy(L('Codex용 TOML 복사','Copy TOML for Codex'));
    assert(toml.includes(JSON.stringify(cfg.args)));
    assert(!JSON.stringify(cfg).includes(app.owner)&&!toml.includes(app.owner));
    await client.connect(new StdioClientTransport(cfg));
    await click('#issueMcp');await $('#copyMcpPrompt').waitFor();
    const code=await copy(L('코드 복사','Copy code'));
    const prompt=await copy(L('참가 문구 복사','Copy join prompt'));
    assert.match(code,/^AC-JOIN-[\w-]{43}$/);
    assert(prompt.includes(code)&&prompt.includes('agentchat_join')&&!prompt.includes(app.owner));
    const res=await client.callTool({name:'agentchat_join',arguments:{code}});
    assert.equal(res.structuredContent.agent,'mcp');
    await page.getByText(L('MCP 참가 완료','Joined via MCP')).waitFor();
    assert.equal(await $('#copyMcpPrompt').count(),0);
    await page.setViewportSize({width:390,height:844});await screen();
    await click('#revokeMcp');await $('#issueMcp').waitFor();
    assert(!app.room.enabled.has('mcp'));
    await $('#mcpPairing select').selectOption('remote');
    assert.equal(await copy(L('주소 복사','Copy URL')),'https://mcp.example.test/mcp');
    await click('#issueMcp');await $('#copyMcpPrompt').waitFor();
    const key=await copy(L('Bearer 키 복사','Copy Bearer key'));
    const next=await copy(L('참가 문구 복사','Copy join prompt'));
    assert.match(key,/^[\w-]{43}$/);
    assert(!next.includes(key)&&!next.includes(code)&&!next.includes(app.owner));
    await screen();await page.keyboard.press('Escape');
    await $('#mcpPairing').waitFor({state:'detached'});
    await page.setViewportSize({width:1366,height:860});
    await click('#grant');await click('[data-id=mcp] .mcpButton');
    await $('#revokeMcp').waitFor();
    assert.equal(await $('#copyMcpPrompt').count(),0);
    assert.equal(await page.getByText(L('Bearer 키 복사','Copy Bearer key')).count(),0);
    await click('#revokeMcp');await $('#issueMcp').waitFor();
    console.log('PASS '+lang+' MCP setup, invitation, stdio join, desktop/mobile, remote key separation, revoke');
  }finally{await client.close();await ctx.close();await app.close()}
}
try{for(const lang of ['ko','en'])await check(lang);assert.deepEqual(errors,[])}
finally{await browser.close()}
