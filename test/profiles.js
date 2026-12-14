import {chromium} from 'playwright-core';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {launch} from '../server.js';
import {profilePlan} from '../profiles.js';
import assert from 'node:assert/strict';

// Only the lab's loopback origin. Temporary profiles contain synthetic values.
const root=mkdtempSync(join(tmpdir(),'room-profiles-')),hub=await launch();
const ids=['muse','muse2','duet','duet2'];
const markers=ids.map(()=>randomUUID());
async function round(first){
  const contexts=[];
  try{
    for(const id of ids){
      const {dir}=profilePlan(root,hub.room.id,id);
      const ctx=await chromium.launchPersistentContext(dir,{channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
      contexts.push(ctx);
    }
    await Promise.all(contexts.map(async(ctx,i)=>{
      const p=ctx.pages()[0];
      await p.goto(hub.url+'/health');
      if(first){
        assert.equal(await p.evaluate(()=>localStorage.getItem('room-fixture')),null);
        await p.evaluate(v=>localStorage.setItem('room-fixture',v),markers[i]);
        await ctx.addCookies([{name:'fixture',value:markers[i],url:hub.url,expires:Math.floor(Date.now()/1000)+3600}]);
      }
    }));
    for(const [i,ctx] of contexts.entries()){
      assert.equal(await ctx.pages()[0].evaluate(()=>localStorage.getItem('room-fixture')),markers[i]);
      assert.deepEqual((await ctx.cookies(hub.url)).map(c=>c.value),[markers[i]]);
    }
  }finally{await Promise.all(contexts.map(c=>c.close()))}
}
try{
  await round(true);
  await round(false);
  console.log('PASS four concurrent temporary browser profiles retained separate local-storage and cookie fixtures after restart');
}finally{
  await hub.close();
  rmSync(root,{recursive:true,force:true,maxRetries:5});
}
