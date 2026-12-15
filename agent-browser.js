import {chromium} from 'playwright-core';
import {randomUUID} from 'node:crypto';
import {check} from './core.js';
import {browserNetwork,publicSite} from './browser-network.js';

// Only plain display text and short-lived references cross the MCP boundary.
// Never expose HTML, field values, page URLs with parameters, cookies or CDP.
function control(node){
  const box=node.getBoundingClientRect(),type=node.type?.toLowerCase();
  if(!node.isConnected||box.width<2||box.height<2||box.bottom<=0||box.top>=innerHeight||
    box.right<=0||box.left>=innerWidth||node.disabled||node.closest('[hidden],[aria-hidden=true],[contenteditable]')||
    node.checkVisibility?.({opacityProperty:true,visibilityProperty:true})===false||
    getComputedStyle(node).visibility!=='visible'||getComputedStyle(node).opacity==='0')return null;
  const input=node.matches('input,textarea');
  if(input&&(!['text','search','textarea'].includes(type)||node.readOnly||
    /password|username|email|phone|credit|cc-|otp|one-time|card|passcode|pin|secret|token|인증|비밀번호/i.test(
      [node.name,node.id,node.autocomplete,node.placeholder,node.getAttribute('aria-label')].join(' '))))return null;
  const href=node.matches('a')?node.href:'';
  const label=(node.getAttribute('aria-label')||(!input&&node.innerText)||node.placeholder||node.title||'').trim().slice(0,120);
  if(!label&&!input)return null;
  return {kind:input?'field':href?'link':'button',label,href};
}
const width=1120,height=720;
export async function openAgentBrowser({url,visible=false,onClose,onNavigate,channel='chrome',resolve,fixture}){
  publicSite(url);
  const network=await browserNetwork(resolve,{offline:!!fixture});
  let browser;
  try{
    const {allowed,proxy}=network;
    browser=await chromium.launch({channel,headless:!visible,chromiumSandbox:true,timeout:15000,
      args:['--disable-quic','--force-webrtc-ip-handling-policy=disable_non_proxied_udp']});
    const context=await browser.newContext({proxy,viewport:{width,height},acceptDownloads:false,serviceWorkers:'block',permissions:[]});
    const page=await context.newPage();
    page.setDefaultTimeout(4000);
    await context.route('**/*',async route=>{
      try{
        const req=route.request();
        if(!await allowed(req.url()))return await route.abort();
        if(fixture)return await fixture(route);
        await route.continue();
      }catch{await route.abort().catch(()=>{})}
    });
    await context.routeWebSocket('**/*',async ws=>{
      try{if(!fixture&&ws.url().startsWith('wss:')&&await allowed(ws.url().replace(/^wss:/,'https:')))return ws.connectToServer()}catch{}
      await ws.close().catch(()=>{});
    });
    context.on('page',p=>{if(p!==page)p.close().catch(()=>{})});
    page.on('dialog',d=>d.dismiss().catch(()=>{}));
    page.on('download',d=>d.cancel().catch(()=>{}));
    let closed=false,version=0;
    const handles=new Map();
    function clear(){
      version++;
      for(const {node} of handles.values())node.dispose().catch(()=>{});
      handles.clear();
    }
    async function close(){
      if(closed)return;
      closed=true;network.close();clear();onClose?.();
      await browser.close().catch(()=>{});
    }
    page.on('framenavigated',frame=>{
      if(frame!==page.mainFrame())return;
      clear();
      let site;
      try{site=publicSite(frame.url()).origin}catch{}
      onNavigate?.(site);
    });
    page.on('close',close);browser.on('disconnected',close);
    const origin=()=>publicSite(page.url()).origin;
    async function go(address,valid=()=>true){
      const u=publicSite(address);
      check(await allowed(u.href)&&valid());clear();
      await page.goto(u.href,{waitUntil:'domcontentloaded',timeout:20000});
      origin();
    }
    await go(url);
    async function safe(area){
      check(!closed&&area===origin());
      check(!/^(accounts\.google\.com|nid\.naver\.com|login\..*)$/i.test(new URL(area).hostname));
      check(!await page.locator('input[type=password]:visible,input[autocomplete=one-time-code]:visible').count());
      check(area===origin());
    }
    async function observe(area){
      await safe(area);clear();
      const v=version,items=[];
      const visible=await page.evaluateHandle(()=>[...document.querySelectorAll('a[href],button,[role=button],input,textarea')].filter(node=>{
        const r=node.getBoundingClientRect();
        return r.width&&r.height&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth;
      }).slice(0,96));
      const candidates=[...(await visible.getProperties()).values()];await visible.dispose();
      for(const node of candidates){
        let meta;
        if(items.length<32&&v===version)meta=await node.evaluate(control).catch(()=>null);
        if(!meta||v!==version){await node.dispose().catch(()=>{});continue}
        if(meta.href){
          try{check(publicSite(meta.href).origin===area)}catch{await node.dispose();continue}
        }
        const ref=randomUUID();
        handles.set(ref,{node,meta,v});
        items.push({ref,kind:meta.kind,label:meta.label});
      }
      const body=await page.evaluate(()=>{
        const walker=document.createTreeWalker(document.body||document.documentElement,NodeFilter.SHOW_TEXT);
        const result=[];let length=0;
        for(let n;(n=walker.nextNode())&&length<6500;){
          const p=n.parentElement;
          if(!p||!n.textContent.trim()||p.closest('script,style,noscript,template,textarea,input,select,[contenteditable],[hidden],[aria-hidden=true]'))continue;
          const r=p.getBoundingClientRect();
          if(p.checkVisibility?.({opacityProperty:true,visibilityProperty:true})===false)continue;
          if(!r.width||!r.height||r.bottom<=0||r.top>=innerHeight||r.right<=0||r.left>=innerWidth||
            getComputedStyle(p).visibility!=='visible'||getComputedStyle(p).opacity==='0')continue;
          const text=n.textContent.trim().slice(0,1800);
          result.push(text);length+=text.length;
        }
        return {title:document.title.slice(0,160),text:result.join('\n').slice(0,6500)};
      });
      await safe(area);check(v===version);
      return {origin:area,...body,controls:items};
    }
    function proposal(area,action,ref,value){
      if(action==='open'){
        const u=publicSite(value);
        check(!ref&&u.origin===area&&origin()===area);
        return {action,origin:area,value:u.href,label:'URL',kind:'url',version};
      }
      const h=handles.get(ref);
      check(h&&h.v===version&&area===origin());
      check(['click','fill','enter'].includes(action));
      if(action==='fill')check(typeof value==='string'&&value.trim().length>0&&value.length<=300);
      else check(!value);
      if(action!=='click')check(h.meta.kind==='field');
      const target=h.meta.href?new URL(h.meta.href).pathname.slice(0,240):undefined;
      return {action,ref,value,label:h.meta.label,origin:area,kind:h.meta.kind,target};
    }
    async function approve(plan,valid){
      if(plan.action==='open'){
        await safe(plan.origin);
        return go(plan.value,()=>version===plan.version&&plan.origin===origin()&&valid());
      }
      const h=handles.get(plan.ref);
      check(h&&h.v===version);
      await safe(plan.origin);
      const meta=await h.node.evaluate(control);
      check(meta&&JSON.stringify(meta)===JSON.stringify(h.meta)&&h.v===version&&origin()===plan.origin&&valid());
      const options={timeout:2500};
      if(plan.action==='fill')await h.node.fill(plan.value,options);
      else if(plan.action==='enter')await h.node.press('Enter',options);
      else await h.node.click(options);
      clear();
    }
    async function scroll(direction,area){
      if(area)await safe(area);
      check(['up','down'].includes(direction));
      clear();await page.mouse.move(width/2,height/2);
      await page.mouse.wheel(0,direction==='down'?540:-540);
      await page.waitForTimeout(130);
    }
    async function preview(){
      const start=origin();
      const bytes=await page.screenshot({type:'jpeg',quality:68,timeout:5000});
      check(start===origin());
      return {origin:start,width,height,image:bytes.toString('base64')};
    }
    async function ownerClick(x,y){
      check(Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<width&&y<height);
      clear();await page.mouse.click(x,y);
    }
    return {origin,visible,close,clear,observe,preview,go,ownerClick,scroll,proposal,approve,safe};
  }catch(e){network.close();await browser?.close().catch(()=>{});throw e}
}
