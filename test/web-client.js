// Exercise only a local fixture. No login, third-party UI or network dependency.
import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {webClient} from '../clients.js';

const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true,chromiumSandbox:true});
try{
  for(const rich of [false,true]){
    const page=await browser.newPage();
    const field=rich?'<div contenteditable="true"></div>':'<textarea></textarea>';
    await page.route('http://127.0.0.1:35214/**',route=>route.fulfill({contentType:'text/html',body:
      '<main><p>private previous message</p></main>'+field+(rich?'<button>Send</button>':'')}));
    await page.goto('http://127.0.0.1:35214/chat');
    await page.evaluate(()=>{
      const input=document.querySelector('textarea,div');
      function send(){
        const text=input.value??input.innerText;
        const mark=text.match(/AC[a-f0-9]{24}/)[0];
        const show=s=>{const el=document.createElement('p');el.innerText=s;document.querySelector('main').append(el)};
        show(text);show('ACOLD stale ENDACOLD');
        if(input.isContentEditable)input.textContent='';else input.value='';
        show(mark+' {"text":"confirmed"} END'+mark);
      }
      if(document.querySelector('button'))document.querySelector('button').onclick=send;
      else input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();send()}};
    });
    const client=webClient(page,u=>u.origin==='http://127.0.0.1:35214');
    const signal=()=>AbortSignal.timeout(6000);
    await client.ready();
    const response=await client.ask('private question\nsecond line',signal());
    assert.equal(JSON.parse(response).text,'confirmed');
    assert(!response.includes('private'));
    await page.locator('textarea,[contenteditable]').fill('uncommitted draft');
    await assert.rejects(client.ask('must not overwrite',signal()));
    assert.equal(await page.locator('textarea,[contenteditable]').evaluate(e=>e.isContentEditable?e.innerText:e.value),'uncommitted draft');
    await page.goto('http://127.0.0.1:35214/other');
    await assert.rejects(client.ask('must not follow',signal()));
    await page.close();
  }
  console.log('PASS browser clients: rich text, textarea, ID framing, drafts, navigation boundaries');
}finally{await browser.close()}
