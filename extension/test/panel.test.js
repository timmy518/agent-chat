// Two synthetic pages, mocked Chrome ports and a real loopback WebSocket.
// Never install an extension, reuse a profile or visit a third-party page.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {WebSocketServer} from 'ws';
import {chromium} from 'playwright-core';
import {attach} from '../duet.js';
import {framed} from '../../clients.js';

function mockPort({panel,name}){
  function event(){
    const listeners=new Set();
    return {addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f),
      emit:(...args)=>{for(const fn of listeners)fn(...args)}};
  }
  let closed=false;
  const port={name,sender:{id:'test'},onDisconnect:event(),onMessage:event(),
    postMessage:msg=>window.relay(msg),disconnect:()=>{if(!closed){closed=true;window.relay(null)}}};
  window.receive=msg=>{
    if(closed)return;
    if(!msg){closed=true;port.onDisconnect.emit()}
    else port.onMessage.emit(msg);
  };
  window.chrome.runtime={id:'test',onConnect:event()};
  window.chrome.tabs={onUpdated:event(),onRemoved:event(),onReplaced:event(),connect:(tab,options)=>{
    if(tab!==17||options.documentId!=='A'.repeat(32)||options.name!==name)throw Error();
    window.relay({type:'connect'});return port;
  }};
  if(!panel)window.connect=()=>window.chrome.runtime.onConnect.emit(port);
}
const file=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const csp=JSON.parse(file('manifest.json')).content_security_policy.extension_pages;
test('Chrome pairing with a synthetic Duet tab',{timeout:120000},async t=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true,chromiumSandbox:true});
  t.after(()=>browser.close());
  // Let Chrome identify a real loopback origin. A synthetic page returned by
  // route.fulfill can have a public address space and cannot open a local socket.
  const types=new Map([['panel.html','text/html'],['panel.js','text/javascript'],['labels.js','text/javascript'],
    ['protocol.js','text/javascript'],['panel.css','text/css'],['icon32.png','image/png']]);
  const http=createServer((req,res)=>{
    const path=req.url.slice(1);
    if(!types.has(path)){res.writeHead(404);return res.end()}
    res.writeHead(200,{'Content-Type':types.get(path),'Content-Security-Policy':csp});
    res.end(readFileSync(new URL('../'+path,import.meta.url)));
  });
  const server=new WebSocketServer({server:http,path:'/chrome'});
  http.listen(0,'127.0.0.1');await once(http,'listening');
  const base='http://127.0.0.1:'+http.address().port;
  t.after(()=>{for(const s of server.clients)s.terminate();server.close();http.close()});
  async function fixture(t,rich=false,wakeOnly=false){
    const context=await browser.newContext({locale:rich?'ko-KR':'en-US'});
    context.setDefaultTimeout(10000);
    t.after(()=>context.close());
    const name=randomUUID(),panel=await context.newPage(),tab=await context.newPage(),errors=[],traffic=[];
    context.on('weberror',err=>errors.push(err.error().message));
    await context.route('**/*',route=>{
      const url=route.request().url();
      if(!url.startsWith(base+'/'))return route.abort();
      const path=new URL(url).pathname.slice(1);
      if(path==='duet')return route.fulfill({contentType:'text/html; charset=utf-8',body:
        '<main>private history</main>'+(rich?'<div contenteditable="true"><p><br></p></div>':'<textarea></textarea>')+
        '<button aria-label="'+(rich?'메시지 보내기':'Send message')+'">↑</button>'});
      return route.continue();
    });
    for(const p of [panel,tab]){
      const other=p===panel?tab:panel;
      await p.addInitScript(mockPort,{panel:p===panel,name});
      await p.exposeFunction('relay',async msg=>{
        traffic.push(msg);
        if(!other.isClosed())await other.evaluate(m=>m?.type==='connect'?window.connect():window.receive(m),msg).catch(()=>{});
      });
    }
    await tab.goto(base+'/duet');
    await tab.evaluate(()=>{
      window.count=0;
      window.field=document.querySelector('textarea,div');
      document.querySelector('button').onclick=()=>{
        window.count++;
        const body=field.value??field.innerText;
        const marker=body.match(/AC[a-f0-9]{24}/)[0];
        const line=marker+' confirmed END'+marker;
        document.querySelector('main').innerText+='\n'+body+'\n'+line+(window.dup?'\n'+line:'');
        if(field.isContentEditable)field.innerHTML='<p><br></p>';else field.value='';
      };
    });
    const inject=()=>tab.evaluate('('+attach.toString()+')('+JSON.stringify(tab.url())+',"'+name+'")');
    assert.equal(await inject(),'ok');
    assert.equal(await inject(),'busy');
    await panel.goto(base+'/panel.html#17/'+'A'.repeat(32)+'/'+name);
    const code=panel.locator('#code');
    await code.waitFor();
    const en=!(await panel.locator('html').getAttribute('lang')==='ko');
    assert.equal(en,!rich);
    if(en)assert.doesNotMatch(await panel.locator('body').innerText(),/\p{Script=Hangul}/u);
    await code.fill('AC1:0:duet:bad');
    assert(await panel.locator('#connect').isDisabled());
    const token=randomBytes(32).toString('base64url'),agent='duet2';
    const flags=wakeOnly?{wakeOnly:true}:{};
    await code.fill((wakeOnly?'ACW1:':'AC1:')+http.address().port+':'+agent+':'+token);
    const options={signal:AbortSignal.timeout(12000)};
    const hello=once(server,'connection',options).then(([s])=>once(s,'message',options).then(([raw])=>[s,JSON.parse(raw)]));
    const [[socket,first]]=await Promise.all([hello,panel.locator('#connect').click()]).catch(async error=>{
      t.diagnostic('Pairing failed: '+await panel.locator('#title').innerText());
      throw error;
    });
    assert.deepEqual(first,{type:'hello',agent,token,...flags});
    assert.equal(await code.inputValue(),'');
    assert(!panel.url().includes(token));
    const send=m=>socket.send(JSON.stringify(m));
    const next=()=>once(socket,'message',{signal:AbortSignal.timeout(5500)}).then(([raw])=>JSON.parse(raw));
    const call=async m=>{const result=next();send(m);return result};
    send({type:'paired',agent,...flags});
    const check=async(type='ready')=>{
      const id=randomUUID();
      assert.deepEqual(await call({type:'check',id}),{type,id});
    };
    const sent=()=>tab.evaluate(()=>window.count);
    t.after(()=>{
      assert.deepEqual(errors,[]);
      assert(!JSON.stringify(traffic).includes(token));
      assert(!JSON.stringify(traffic).includes('private history'));
    });
    return {panel,tab,socket,check,send,call,sent};
  }
  const ask=()=>({type:'ask',id:randomUUID(),...framed('example task')});
  await t.test('reminder code only accepts a fixed wake after readiness and never reads a reply',async t=>{
    const {check,call,tab,sent}=await fixture(t,false,true);
    const wake=()=>({type:'wake',id:randomUUID()});
    await tab.evaluate(()=>{
      document.querySelector('button').onclick=()=>{
        window.count++;window.submitted=field.value;field.value='';
        document.querySelector('main').textContent='private history';
      };
    });
    assert.equal((await call(wake())).type,'error');
    await check();
    assert.equal((await call(ask())).type,'error');
    assert.equal((await call({...wake(),body:'unexpected input'})).type,'error');
    assert.equal(await sent(),0);
    const signal=wake();
    assert.deepEqual(await call(signal),{type:'notified',id:signal.id});
    assert.equal(await sent(),1);
    assert.equal(await tab.evaluate(()=>window.submitted),'Check agentchat_inbox once. If there is no pending request, stop.');
  });
  for(const rich of [false,true])await t.test(rich?'Korean rich editor':'English textarea',async t=>{
    const {panel,tab,socket,check,call,sent}=await fixture(t,rich);
    assert.equal((await call(ask())).type,'error');
    await check();
    assert.equal((await call({type:'wake',id:randomUUID()})).type,'error');
    const msg=ask(),line=msg.marker+' confirmed END'+msg.marker;
    assert.deepEqual(await call(msg),{type:'reply',id:msg.id,line});
    assert.equal(await sent(),1);
    assert.equal((await call({...msg,id:randomUUID()})).type,'error');
    await tab.locator('textarea,div').fill('unfinished draft');
    await check('error');
    assert.equal(await tab.evaluate(()=>field.value??field.innerText),'unfinished draft');
    const down=once(socket,'close',{signal:AbortSignal.timeout(12000)});
    await panel.locator('#stop').click();await down;
    assert.equal(await sent(),1);
  });
  await t.test('duplicate replies, ambiguous editor and malformed frame',async t=>{
    const {check,call,sent,tab}=await fixture(t);
    await tab.evaluate(()=>document.body.append(document.createElement('textarea')));
    await check('error');
    await tab.evaluate(()=>{document.body.lastChild.remove();window.dup=true});
    await check();
    assert.equal((await call({...ask(),marker:'bad'})).type,'error');
    assert.equal((await call(ask())).type,'error');
    assert.equal(await sent(),1);
  });
  for(const reason of ['cancel','navigation','disconnect','tab closed'])await t.test('halt before send on '+reason,async t=>{
    const {tab,panel,socket,check,send,sent}=await fixture(t);
    await check();
    await tab.evaluate(()=>document.querySelector('button').disabled=true);
    const msg=ask();
    send(msg);
    await tab.waitForFunction(()=>field.value.length>0);
    const down=once(socket,'close',{signal:AbortSignal.timeout(12000)});
    if(reason==='cancel'){
      send({type:'cancel',id:msg.id});
      await tab.waitForTimeout(180);
      await tab.evaluate(()=>document.querySelector('button').disabled=false);
      await tab.waitForTimeout(300);
      await check('error');
      socket.close();
    }else if(reason==='navigation')await tab.evaluate(()=>history.pushState({},'','/duet/another'));
    else if(reason==='tab closed')await panel.evaluate(()=>chrome.tabs.onRemoved.emit(17));
    else socket.close();
    await down;
    await tab.evaluate(()=>document.querySelector('button').disabled=false);
    await tab.waitForTimeout(300);
    assert.equal(await sent(),0);
  });
});
