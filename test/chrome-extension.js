// Offline Chrome for Testing. No real account, profile, or external request.
// The disposable browser loads the shipping manifest with its normal permissions.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import {launch} from '../server.js';

const extension=resolve('extension');
const ctx=await chromium.launchPersistentContext('',{
  channel:'chromium',headless:true,chromiumSandbox:true,locale:'en-US',
  args:['--disable-extensions-except='+extension,'--load-extension='+extension,'--enable-unsafe-extension-debugging']
});
const app=await launch();
ctx.setDefaultTimeout(10000);
const sample='https://claude.ai/duet/mock';
const fixture=String.raw`<html><body><form><textarea></textarea><button type="button">Send</button></form>
<script>
  document.querySelector('button').onclick=()=>{
    const field=document.querySelector('textarea');
    const marker=field.value.match(/AC[0-9a-f]{24}/)[0];
    const tag=field.value.match(/AC-DUET-[A-F0-9]{10}/)[0];
    const [,a,b]=field.value.match(/(\d+) \+ (\d+)/);
    const p=document.createElement('p');
    p.className='answer';
    p.innerText=marker+' '+tag+' '+(+a + +b)+' END'+marker;
    field.value='';document.body.append(p);
  };
</script></body></html>`;
try{
  await ctx.route('**/*',route=>{
    const url=route.request().url();
    if(url===sample)return route.fulfill({contentType:'text/html',body:fixture});
    if(url.startsWith(app.url+'/')||url.startsWith('chrome-extension://'))return route.continue();
    return route.abort();
  });
  const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker');
  const id=new URL(worker.url()).host;
  assert.match(id,/^[a-p]{32}$/);
  const admin=ctx.pages()[0],target=await ctx.newPage();
  await admin.goto(app.url+'/?lang=en#'+app.owner);
  await admin.getByText('Hub connected',{exact:true}).waitFor();
  await admin.locator('#grant').click();
  const seat=admin.locator('#detail [data-id=duet]');
  await seat.locator('button.chromeTab').click();
  await admin.locator('#pairing .primary').click();
  const code=await admin.locator('#pairing input').inputValue();
  await target.goto(sample);
  async function icon(page){
    await page.bringToFront();
    const browser=await ctx.browser().newBrowserCDPSession();
    const {targetInfos}=await browser.send('Target.getTargets',{filter:[{type:'tab'}]});
    const tabs=targetInfos.filter(tab=>tab.url===page.url());
    assert.equal(tabs.length,1);
    const {targetId}=tabs[0];
    const [panel]=await Promise.all([ctx.waitForEvent('page'),browser.send('Extensions.triggerAction',{id,targetId})]);
    await browser.detach();
    await panel.waitForLoadState();
    return panel;
  }
  const panel=await icon(target);
  await panel.locator('#code').waitFor();
  await panel.setViewportSize({width:452,height:540});
  for(const lang of ['ko','en']){
    await panel.locator('#lang').selectOption(lang);
    assert.equal(await panel.locator('html').getAttribute('lang'),lang);
    const view=await panel.locator('body').innerText();
    assert.equal(/\p{Script=Hangul}/u.test(view),lang==='ko');
    assert(await panel.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight));
    if(process.argv.includes('--shots'))await panel.screenshot({path:'preview/'+lang+'/duet.png',caret:'hide'});
  }
  await panel.locator('#code').fill(code);
  await panel.locator('#connect').click();
  await panel.getByText('Tab connected',{exact:true}).waitFor();
  assert.equal(await panel.locator('#code').inputValue(),'');
  assert(!app.room.enabled.has('duet'));
  await target.locator('textarea').fill('draft');
  await seat.locator('[data-action=arm]').click();
  await panel.getByText('Check the message box',{exact:true}).waitFor();
  assert.equal(await target.locator('textarea').inputValue(),'draft');
  assert(!app.room.enabled.has('duet'));
  await target.locator('textarea').fill('');
  await seat.locator('[data-action=arm]').click();
  await panel.getByText('Automatic sending enabled',{exact:true}).waitFor();
  await seat.getByRole('button',{name:'Test',exact:true}).click();
  await target.locator('p.answer').waitFor();
  await admin.getByText('Code matched',{exact:true}).waitFor();
  assert.equal(await target.locator('p.answer').count(),1);
  assert(app.room.history().some(e=>e.probe&&e.type==='result'));
  assert(!JSON.stringify(app.room.history()).includes(code));
  await target.evaluate(()=>history.pushState({},'', '/duet/different'));
  await admin.locator('#grant').click();
  await seat.locator('button.chromeTab').waitFor();
  assert(!app.room.enabled.has('duet'));
  console.log('PASS Chrome for Testing, original MV3 action, one-use pairing, draft, probe and navigation disconnect');
}finally{await ctx.close();await app.close()}
