import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync,existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';

test('CLI isolation, single instance, clean stop and distinct demo/manual histories',async()=>{
  const data=mkdtempSync(join(tmpdir(),'agent chat 검증 '));
  const file=join(data,'runtime.local.json');
  const run=(command,...extra)=>spawnSync(process.execPath,['cli.js',command,'--data',data,...extra],{windowsHide:true,timeout:6000});
  assert.notEqual(run('start','--lang','invalid').status,0);
  try{
    for(const command of ['demo','start']){
      const child=spawn(process.execPath,['cli.js',command,'--data',data,'--port','0','--lang','en'],{windowsHide:true,stdio:['ignore','pipe','ignore']});
      try{
        let runtime,output='';
        child.stdout.on('data',chunk=>{output+=chunk});
        for(let i=0;i<150;i++){
          if(existsSync(file))try{runtime=JSON.parse(readFileSync(file,'utf8'));if(runtime.url)break}catch{}
          await delay(30);
        }
        assert(runtime?.url);
        const h=await (await fetch(runtime.url+'/health')).json();
        assert.equal((await fetch(runtime.url+'/?lang=en')).status,200);
        assert(output.includes('Agent Chat')&&output.includes('/?lang=en#'));
        assert.doesNotMatch(output,/\p{Script=Hangul}/u);
        assert.equal(h.mode,command==='demo'?'demo':'manual');
        assert.equal(h.version,JSON.parse(readFileSync('addon.json')).version);
        assert.notEqual(run('start','--port','0').status,0);
        const stopped=once(child,'exit');
        assert.equal(run('stop').status,0);
        assert.equal((await stopped)[0],0);assert(!existsSync(file));
      }finally{if(child.exitCode===null)child.kill()}
    }
    assert(existsSync(join(data,'demo.sqlite'))&&existsSync(join(data,'manual.sqlite')));
  }finally{rmSync(data,{recursive:true,force:true,maxRetries:5})}
});
