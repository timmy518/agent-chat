import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {launch} from '../server.js';
import {command,post} from './mcp-fixture.js';
import {sampleApi,sampleBrowser} from './tool-fixture.js';
const shots=process.argv.includes('--shots');
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
const errors=[];
async function scenario(lang){
  const en=lang==='en',L=(ko,english)=>en?english:ko;
  let sheetConsent='',writes=0,remoteCalls=0;
  const request=async(url,init)=>{
    if(url.includes('oauth2.googleapis.com')&&sheetConsent)return Response.json({access_token:'TEST-SHEET',scope:sheetConsent,expires_in:3600});
    if(url.endsWith('/userinfo'))return Response.json({email:'sheets@example.test'});
    if(url.includes('/drive/v3/files'))return Response.json({files:[{id:'plan-id',name:'Schedule',mimeType:'Sheets',modifiedTime:'2026-12-15'}]});
    if(url.includes('sheets.googleapis.com')){
      if(init.method==='PUT'){
        assert.equal(new URL(url).searchParams.get('valueInputOption'),'RAW');
        assert.deepEqual(JSON.parse(init.body).values,[['Opening',10]]);
        writes++;return Response.json({updatedRange:'Schedule!A1:B1'});
      }
      if(url.includes('/values/'))return Response.json({range:'Schedule!A1:B1',values:[['Opening',9]]});
      return Response.json({sheets:[{properties:{title:'Schedule'}}]});
    }
    return sampleApi(url,init);
  };
  const externalRequest=async(url,init)=>{
    if(url.includes('oauth-protected-resource'))return Response.json({resource:'https://mcp.notion.com/mcp',authorization_servers:['https://mcp.notion.com']});
    if(url.includes('oauth-authorization-server'))return Response.json({issuer:'https://mcp.notion.com',authorization_endpoint:'https://mcp.notion.com/authorize',
      token_endpoint:'https://mcp.notion.com/token',registration_endpoint:'https://mcp.notion.com/register'});
    if(url.startsWith('https://demo.example.test/')){
      assert.equal(new URL(url).pathname,'/v1/items');remoteCalls++;return Response.json({count:42});
    }
    assert.equal(url,'https://learn.microsoft.com/api/mcp');
    const {id,method}=JSON.parse(init.body);
    if(!id)return new Response(null,{status:202});
    if(method==='tools/call')remoteCalls++;
    return Response.json({jsonrpc:'2.0',id,result:method==='initialize'?{protocolVersion:'2025-11-25',capabilities:{tools:{}}}:
      method==='tools/list'?{tools:[{name:'search',inputSchema:{type:'object'}}]}:{content:[{type:'text',text:'Example result'}]}});
  };
  const app=await launch({mcpLocal:true,dotWeb:true,agentTools:true,toolOptions:{request,externalRequest,browserFactory:sampleBrowser}});
  const room=app.room,ctx=await browser.newContext({viewport:{width:1366,height:860}});
  ctx.setDefaultTimeout(9500);
  ctx.on('weberror',e=>{errors.push(e.error().message);console.error(e.error().message)});
  const guest=await ctx.newPage(),owner=await ctx.newPage(),$=q=>owner.locator(q);
  const tab=view=>$('#workbench [data-tab='+view+']').click();
  const api=async(action,p={})=>(await post(app.url+'/workspace-tools',app.owner,{agent:'dot',action,...p})).json();
  async function check(page,file){
    const result=await page.evaluate(()=>{
      const root=document.querySelector('agent-chat')?.shadowRoot??document;
      const overflow=[...root.querySelectorAll('.workbench,.sourceCard,.benchHead,.benchAddress,.benchTabs,header,dialog[open],.bottom,form,main,.actionReview')]
        .filter(x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+1).map(x=>x.className||x.tagName);
      return {overflow,text:[...root.querySelectorAll('body,dialog,.wrap')].map(x=>x.innerText).join('\n')};
    });
    assert.deepEqual(result.overflow,[]);
    if(en)assert.doesNotMatch(result.text,/\p{Script=Hangul}/u);
    assert.doesNotMatch(result.text,/TEST-NOTION|TEST-GMAIL|TEST-NAVER|AC-JOIN-[a-zA-Z0-9_-]{40}/);
    if(file&&shots){
      await page.evaluate(()=>document.fonts.ready);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
      await page.screenshot({path:'preview/'+lang+'/'+file+'.png',animations:'disabled',caret:'hide'});
    }
  }
  try{
    await owner.goto(app.url+'/?lang='+lang+'#'+app.owner);
    await $('#tabs [data-service=dot]').click();
    const invite=await (await post(app.url+'/mcp-seats',app.owner,{agent:'dot',action:'issue-dot'})).json();
    await guest.bringToFront();await guest.goto(invite.url+'?lang='+lang);
    await guest.fill('#code',invite.code);await guest.click('#join button');await guest.waitForSelector('#refresh:enabled');
    const job=command(room,'post',{text:L('@dot 발표 일정과 준비 자료를 확인해 줘.','@dot Check the event schedule and briefing notes.')}).jobs[0];
    await owner.bringToFront();
    await $('#toolsBtn').click();await $('#appsMenu').click();
    await $('#workbench [data-source=notion]').waitFor();
    assert.equal(await $('#benchSeat').inputValue(),'dot');
    for(const source of ['notion','naver','gmail','sheets']){
      const row=$('[data-source='+source+']');
      await row.locator('button').first().click();
      if(['gmail','sheets'].includes(source)){
        if(source==='sheets')await row.locator('.writeScope').check();
        await row.locator('input[type=file]').setInputFiles({name:'client.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
          installed:{client_id:'sample-app.apps.googleusercontent.com',client_secret:'desktop-test'}
        }))});
      }else{
        if(source==='naver')await row.locator('input[type=text]').fill('example');
        await row.locator('input[type=password]').fill(source==='notion'?'TEST-NOTION':'TEST-NAVER');
      }
      await row.locator('button.primary').click();
      if(['gmail','sheets'].includes(source)){
        const oauth=new URL(await row.locator('a[href^="https://accounts.google.com"]').getAttribute('href'));
        if(source==='sheets')sheetConsent=oauth.searchParams.get('scope');
        const redirect=oauth.searchParams.get('redirect_uri');
        assert.equal((await fetch(redirect+'?code=synthetic&state='+oauth.searchParams.get('state'))).status,200);
      }
      await row.locator('.linked').waitFor();
    }
    await $('#sourceFilter').fill(L('구글 시트','google sheets'));
    assert.equal(await $('.providerGrid .sourceCard:visible').count(),1);
    assert(await $('[data-source=sheets]').isVisible());
    await $('#sourceFilter').fill('microsoft');
    assert.equal(await $('.extraApps button:visible').count(),4);
    await $('#sourceFilter').fill('');
    await owner.evaluate(()=>document.querySelector('agent-chat').shadowRoot.querySelector('dialog').scrollTop=0);
    await check(owner,'services');
    await $('[data-preset=notionmcp]').click();
    await $('#appForm button[type=button]').first().click();
    await $('#appForm input[placeholder=Register]').waitFor();
    await check(owner,'platforms');
    await $('#appPreset').selectOption('learn');
    await $('#appForm button.primary').click();
    await $('[data-source^=app_] .linked').waitFor();
    await $('[data-preset=github]').click();
    await $('#appPreset').selectOption('rest');
    await $('#appLabel').fill('Inventory');await $('#appURL').fill('https://demo.example.test/v1');
    await $('#appAuth').selectOption('none');
    await $('#specFile').setInputFiles({name:'api.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
      openapi:'3.0.1',paths:{'/items':{get:{operationId:'inventory'}}}
    }))});
    await owner.waitForFunction(()=>document.querySelector('agent-chat').shadowRoot.querySelector('#routes').value.includes('inventory'));
    await $('#appForm button.primary').click();
    await $('[data-source^=app_] .linked').nth(1).waitFor();
    const added=Object.entries((await api('status')).services).filter(([,v])=>v.kind).map(([k])=>k);assert.equal(added.length,2);
    await owner.setViewportSize({width:360,height:780});await check(owner);await owner.setViewportSize({width:1366,height:860});
    await tab('browser');await $('#siteURL').fill('https://studio.example.test/'+lang);
    await $('#openSite').click();await $('#browserFrame[data-ready]').waitFor();
    await check(owner,'browser');
    await tab('permissions');
    for(const source of ['notion','gmail','sheets','naver','browser',...added])await $('.benchChoices input[value='+source+']').check();
    await check(owner,'permissions');
    await $('#workbench button.primary').click();
    await $('#workbench .bar .danger').waitFor();
    assert.equal((await api('status')).grant.job,job);
    await owner.keyboard.press('Escape');
    await guest.bringToFront();await guest.click('#refresh');
    await guest.waitForSelector('#resources:not([hidden])');
    await guest.click('#observe');await guest.waitForSelector('#interact:not([hidden])');
    await guest.selectOption('#control',{label:L('일정 확인','Check dates')});
    await check(guest,'dot-tools');
    await guest.selectOption('#source','notion');await guest.fill('#query','launch');
    await guest.click('#findSource button');await guest.click('#matches button');await guest.getByText('Briefing at 10:00',{exact:false}).waitFor();
    await guest.selectOption('#source','gmail');await guest.click('#findSource button');await guest.getByText(/Launch date/).waitFor();
    await guest.click('#matches button');await guest.getByText('On Friday.',{exact:true}).waitFor();
    await guest.selectOption('#source','naver');await guest.click('#findSource button');await guest.getByText(/Useful result/).waitFor();
    await guest.selectOption('#source','sheets');await guest.fill('#cellRange','Schedule!A1:B1');
    await guest.click('#findSource button');await guest.locator('#matches').getByText(/Schedule · Sheets/).waitFor();
    await guest.click('#matches button');await guest.locator('#dataOutput').filter({hasText:'Opening'}).waitFor();
    await guest.click('#actions summary');
    const choose=async(service,name)=>{
      await guest.selectOption('#appService',service);await guest.click('#listTools button');
      await guest.selectOption('#appOperation',name);await guest.click('#pickTool button:not([type=button])');
      await guest.waitForSelector('#execute:not([hidden])');
    };
    await choose('sheets','update');
    await guest.selectOption('#toolRef',{index:1});await guest.fill('#arg-range','Schedule!A1:B1');
    await guest.fill('#arg-values','[["Opening",10]]');await guest.locator('#actions').evaluate(n=>n.scrollIntoView({block:'start'}));await check(guest,'dot-actions');
    await guest.setViewportSize({width:360,height:780});await check(guest);await guest.setViewportSize({width:1366,height:860});
    await guest.click('#execute button');
    await owner.bringToFront();await $('#appsBtn.reviewNow').click();
    await $('#serviceReview').waitFor();assert.equal(writes,0);
    assert.deepEqual(await $('#serviceReview td').allTextContents(),['Opening','10']);
    await check(owner,'service-review');await $('#serviceReview button.primary').click();
    await $('#serviceReview').waitFor({state:'hidden'});assert.equal(writes,1);
    await owner.keyboard.press('Escape');await guest.bringToFront();await guest.click('#toolStatus');
    await guest.locator('#dataOutput').filter({hasText:'Schedule!A1:B1'}).waitFor();
    for(const [i,tool] of ['search','inventory'].entries()){
      await choose(added[i],tool);await guest.click('#execute button');
      await owner.bringToFront();await $('#appsBtn.reviewNow').click();await $('#serviceReview').waitFor();
      assert.equal(remoteCalls,i);await $('#serviceReview button.primary').click();await $('#serviceReview').waitFor({state:'hidden'});
      assert.equal(remoteCalls,i+1);await owner.keyboard.press('Escape');await guest.bringToFront();
      await guest.click('#toolStatus');await guest.locator('#dataOutput').filter({hasText:i?'42':'Example result'}).waitFor();
    }
    await guest.click('#actions summary');
    await guest.click('#observe');await guest.waitForSelector('#interact:not([hidden])');
    assert(!(await guest.innerText('body')).includes('PRIVATE-'));
    await guest.selectOption('#control',{label:L('일정 확인','Check dates')});
    await guest.click('#interact button');await guest.waitForSelector('#interact',{state:'hidden'});
    await owner.bringToFront();await $('#appsBtn.reviewNow').click();
    await $('.actionReview').waitFor();await $('#browserFrame[data-ready]').waitFor();
    await check(owner,'browser-approval');
    await owner.setViewportSize({width:390,height:844});await check(owner);
    await $('.actionReview button.danger').click();await $('.actionReview').waitFor({state:'hidden'});
    await guest.bringToFront();await guest.click('#approval');await guest.getByText(L('거절됨','Denied'),{exact:true}).waitFor();
    await guest.click('#observe');await guest.selectOption('#control',{label:L('일정 확인','Check dates')});
    await guest.click('#interact button');await owner.bringToFront();await $('.actionReview button.primary').click();
    await $('.actionReview').waitFor({state:'hidden'});await guest.bringToFront();await guest.click('#observe');
    await guest.locator('#dataOutput').filter({hasText:'Updated'}).waitFor();
    await guest.setViewportSize({width:360,height:780});await check(guest);
    await guest.fill('#text','Checked');await guest.click('#answer button');await guest.waitForSelector('#answer',{state:'hidden'});
    assert.equal(room.get(job).state,'done');assert.equal((await api('status')).grant,null);
    assert.equal(await guest.innerText('#dataOutput'),'');
    assert.doesNotMatch(JSON.stringify(room.history()),/TEST-NOTION|TEST-GMAIL|TEST-NAVER|On Friday|Briefing at 10/);
    await guest.click('#leave');await guest.waitForSelector('#join');
    await owner.bringToFront();await $('#browserFrame').waitFor({state:'detached'});
    assert.equal((await api('status')).browser,null);
    assert.deepEqual(errors,[]);
    console.log('PASS '+lang+' owner and Dot, 6 sources, Sheets update, MCP, OpenAPI, Chrome preview, scoped access, denial, approval, disconnect and narrow UI');
  }finally{await ctx.close();await app.close()}
}
try{for(const lang of ['ko','en'])await scenario(lang)}finally{await browser.close()}
