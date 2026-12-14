import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium} from 'playwright-core';
import {setup,command,post} from './mcp-fixture.js';

// The real extension and SDK talk to an isolated hub. Every Duet response
// is simulated and no click on the fixture counts as an MCP acknowledgement.
test('Chrome reminder is opt-in and distinct from MCP delivery', {timeout:46000},async t=>{
  const {url,room,issue,connect,adminKey,owner}=await setup(t);
  const extension=resolve('extension');
  const ctx=await chromium.launchPersistentContext('',{
    channel:'chromium',headless:true,chromiumSandbox:true,locale:'en-US',
    args:['--disable-extensions-except='+extension,'--load-extension='+extension,'--enable-unsafe-extension-debugging']
  });
  t.after(()=>ctx.close());
  ctx.setDefaultTimeout(10000);
  const sample='https://claude.ai/duet/fixture-reminder';
  await ctx.route('**/*',route=>{
    const dest=route.request().url();
    if(dest===sample)return route.fulfill({contentType:'text/html',body:
      '<form><textarea></textarea><button type="button">Send</button></form><script>'+
      'window.messages=[];document.querySelector("button").onclick=()=>{const input=document.querySelector("textarea");messages.push(input.value);input.value=""}</script>'});
    if(dest.startsWith(url+'/')||dest.startsWith('chrome-extension://'))return route.continue();
    return route.abort();
  });
  await ctx.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.testCode=s}}}));
  const admin=ctx.pages()[0],target=await ctx.newPage();
  const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
  const id=new URL(worker.url()).host;
  await target.goto(sample);
  const invite=await issue('duet'),remote=await connect(invite);
  const {expires}=await remote.call('join',{code:invite.code});
  const request={agent:'duet',action:'pair',expires};
  assert.equal((await post(url+'/mcp-reminder',invite.token,request)).status,400);
  assert.equal((await post(url+'/mcp-reminder',adminKey,{...request,expires:0})).status,400);
  await admin.goto(url+'/?lang=en#'+adminKey);
  await admin.getByText('Hub connected',{exact:true}).waitFor();
  await admin.locator('#grant').click();
  await admin.locator('[data-id=duet] .mcpButton').click();
  await admin.locator('[data-reminder=pair]').click();
  await admin.getByText('Copy reminder code',{exact:true}).click();
  const code=await admin.evaluate(()=>window.testCode);
  assert.match(code,/^ACW1:/);
  const browser=await ctx.browser().newBrowserCDPSession();
  const {targetInfos}=await browser.send('Target.getTargets',{filter:[{type:'tab'}]});
  const tab=targetInfos.find(tab=>tab.url===sample);
  const [panel]=await Promise.all([ctx.waitForEvent('page'),browser.send('Extensions.triggerAction',{id,targetId:tab.targetId})]);
  await browser.detach();
  await panel.locator('#code').fill(code);
  await panel.getByText('MCP reminders only.',{exact:false}).waitFor();
  await panel.locator('#connect').click();
  await panel.getByText('Reminder tab connected',{exact:true}).waitFor();
  const arm=admin.locator('[data-reminder=arm]');
  await target.locator('textarea').fill('draft');
  await arm.click();
  await panel.getByText('Check the message box',{exact:true}).waitFor();
  assert.equal(await target.locator('textarea').inputValue(),'draft');
  await target.locator('textarea').fill('');
  await arm.click();
  await panel.getByText('MCP reminders enabled',{exact:true}).waitFor();
  const waiting=remote.call('wait',{timeout_sec:8});
  await delay(180);
  const active=command(room,'post',{text:'@duet active task'}).jobs[0];
  assert.equal((await waiting).job.job_id,active);
  await remote.call('reply',{job_id:active,text:'done'});
  const stop=command(room,'post',{text:'@duet cancelled'}).jobs[0];
  command(room,'cancel',{job:stop});
  assert.deepEqual(await target.evaluate(()=>window.messages),[]);
  const idle=command(room,'post',{text:'@duet do not send the private task body'}).jobs[0];
  await target.waitForFunction(()=>window.messages.length>0);
  await admin.getByText(/Inbox prompt sent/).waitFor();
  assert.equal(room.get(idle).state,'queued');
  assert.deepEqual(await target.evaluate(()=>window.messages),['Check agentchat_inbox once. If there is no pending request, stop.']);
  const delivery=await remote.call('inbox');
  assert.equal(delivery.job.job_id,idle);
  await remote.call('reply',{job_id:idle,text:'received via MCP only'});
  assert.equal(room.get(idle).state,'done');
  await owner('revoke','duet');
  await panel.getByText('Connection ended',{exact:true}).waitFor();
  assert.equal(await target.evaluate(()=>window.messages.length),1);
  assert(!JSON.stringify(room.history()).includes(code));
});
