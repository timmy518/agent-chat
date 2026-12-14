import {chromium} from 'playwright-core';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {serviceOf} from './web/accounts.js';
import {profilePlan} from './profiles.js';
import {check} from './core.js';
import {endpoint} from './bridge.js';

function framed(text){
  const marker='AC'+randomBytes(12).toString('hex');
  // Keep the example split so that the outgoing message cannot match a reply.
  const body=text.replace(/[\p{Cc}\u2028\u2029]+/gu,' ')+' For message matching, prefix your single line with '+marker+
    ' then one space. End the same line with a space then END'+marker+'. No other formatting.';
  return {body,marker};
}
export function matchReply(line,marker){
  const prefix=marker+' ',suffix=' END'+marker;
  line=line.trim();
  if(line.startsWith(prefix)&&line.endsWith(suffix)&&!/[\r\n]/.test(line)&&line.length<25000)
    return line.slice(prefix.length,-suffix.length).trim();
}
export function webClient(page,allowed,selectors={}){
  const editor=page.locator(selectors.editor||'textarea:visible, [contenteditable="true"]:visible, [contenteditable="plaintext-only"]:visible');
  let bound='';
  function verify(){
    const url=new URL(page.url());
    check(allowed(url)&&(!bound||bound===url.href),'Select the dedicated chat');
    return url.href;
  }
  async function empty(){
    verify();
    check(await editor.count()===1&&await editor.isEditable({timeout:2000}));
    const value=await editor.evaluate(e=>e.isContentEditable?e.innerText:e.value);
    check(!value.trim());
    verify();
  }
  return {
    async ready(){await empty();bound=verify()},
    async ask(text,signal){
      const {body,marker}=framed(text);
      check(bound);
      await empty();signal.throwIfAborted();
      // Resolve one concrete input so a navigation cannot retarget a pending send.
      const field=await editor.elementHandle({timeout:2000});
      verify();signal.throwIfAborted();
      await field.fill(body,{timeout:3000});
      const actual=await field.evaluate(e=>e.isContentEditable?e.innerText:e.value);
      check(actual.trim().replace(/\r/g,'')===body);
      verify();signal.throwIfAborted();
      const button=selectors.send?page.locator(selectors.send):page.getByRole('button',{name:/^(send( message)?|전송|보내기|메시지 (보내기|전송))$/i});
      const count=await button.count();
      check(count<=1);
      if(count===1){
        const submit=await button.elementHandle({timeout:2000});
        check(await submit.isEnabled()&&await submit.isVisible());
        verify();signal.throwIfAborted();
        await submit.click({timeout:3000});
      }else{
        check(!selectors.send);
        verify();signal.throwIfAborted();
        await field.press('Enter',{timeout:3000});
      }
      for(;;){
        await delay(600,undefined,{signal});verify();
        // The driver releases only a line with this turn's unpredictable framing.
        const lines=await page.evaluate(({marker,selector})=>{
          const roots=selector?[...document.querySelectorAll(selector)]:[document.body];
          return roots.flatMap(el=>(el.innerText||'').split(/\r?\n/))
            .filter(s=>s.trim().startsWith(marker+' ')&&s.trim().endsWith(' END'+marker)&&s.length<25000);
        },{marker,selector:selectors.answer});
        verify();signal.throwIfAborted();
        check(lines.length<=1);
        if(lines.length===1)return matchReply(lines[0],marker);
      }
    }
  };
}

const handles=new Set();
function pickleCommand(input,signal){
  check(process.platform==='win32');
  return new Promise((resolve,reject)=>{
    const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-File',
      fileURLToPath(new URL('./pickle.ps1',import.meta.url))],{windowsHide:true,signal,stdio:['pipe','pipe','ignore']});
    let stdout='';
    child.on('error',reject);
    child.stdin.on('error',reject);
    child.stdout.setEncoding('utf8').on('data',chunk=>{stdout+=chunk;if(stdout.length>80000)child.kill()});
    child.once('close',code=>{
      try{check(code===0);resolve(JSON.parse(stdout))}catch{reject(Error('Pickle chat unavailable'))}
    });
    child.stdin.end(JSON.stringify(input)+'\n','utf8');
  });
}
export function pickleClient(config={},run=pickleCommand){
  let handle,closed=false;
  return {
    async ready(){
      const result=await run({handle:config.window??0},AbortSignal.timeout(10000));
      check(!closed&&Number.isSafeInteger(result.handle)&&result.handle>0&&!handles.has(result.handle));
      handle=result.handle;handles.add(handle);
    },
    async ask(text,signal){
      check(!closed&&handle);signal.throwIfAborted();
      const {body,marker}=framed(text);
      const result=await run({handle,body,marker},signal);
      check(!closed&&result.handle===handle);
      return matchReply(result.line,marker);
    },
    async close(){closed=true;handles.delete(handle)}
  };
}

export async function openClient(room,id,driver,config={},closed){
  if(driver==='endpoint')return endpoint(config);
  const service=serviceOf(id);
  if(service==='pickle')return pickleClient(config);
  const base=process.env.LOCALAPPDATA||join(homedir(),'.local','share');
  const {dir,site}=profilePlan(base,room,id);
  const context=await chromium.launchPersistentContext(dir,{channel:process.env.BROWSER_CHANNEL||'msedge',headless:false,chromiumSandbox:true,acceptDownloads:false});
  try{
    const page=context.pages()[0]??await context.newPage();
    await page.goto(site,{waitUntil:'domcontentloaded',timeout:45000});
    const client=webClient(page,u=>u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&
      (service==='duet'?u.hostname==='claude.ai'&&/^\/duet(?:\/|$)/.test(u.pathname):
        ['muse.ai','www.muse.ai','app.muse.ai'].includes(u.hostname)),config);
    page.once('close',closed);
    return {...client,close:()=>context.close()};
  }catch(e){await context.close();throw e}
}
