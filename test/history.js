import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024});
assert.equal(git('rev-parse','--is-shallow-repository').trim(),'false','Fetch the full history first');
const revisions=git('rev-list','--all').trim().split('\n');
const trees=process.argv.includes('--index')?[...revisions,git('write-tree').trim()]:revisions;
const seen=new Set();
// Apache Software Foundation, https://www.apache.org/licenses/LICENSE-2.0.txt
const canonical=['cfc7749b96f63bd3','1c3c42b5c471bf75','6814053e847c10f3','eb003417bc523d30'].join('');
for(const rev of trees){
  const files=new Map(git('ls-tree','-r','-z',rev).split('\0').filter(Boolean).map(row=>{
    const [meta,path]=row.split('\t');
    assert.doesNotMatch(path,/(?:^|\/)(?:data|node_modules|profiles(?=\/)|pilot-local|(?:client_secret[^/]*|credentials|token)\.json|\.env[^/]*)\/?|\.local\.|\.sqlite|(?:^|\/)(?:LIVE\.html|PILOT\.ko\.md|pilot-run\.js)$|\.(?:db|eml|log|zip|msix|exe|key|pfx|pem|csv)$/i,rev+' includes a local-only path: '+path);
    return [path,meta.split(' ')[2]];
  }));
  const read=name=>git('show',rev+':'+name);
  const signature=['LICENSE','NOTICE','package.json','package-lock.json','addon.json'].map(f=>files.get(f)).join('/');
  if(seen.has(signature))continue;
  seen.add(signature);
  const license=read('LICENSE').replace(/\r\n/g,'\n');
  assert.equal(createHash('sha256').update(license).digest('hex'),canonical,rev+' Apache text');
  assert.match(read('NOTICE'),/Apache License, Version 2\.0/);
  const pkg=JSON.parse(read('package.json')),lock=JSON.parse(read('package-lock.json')),addon=JSON.parse(read('addon.json'));
  assert.equal(pkg.private,true);
  for(const meta of [pkg,lock.packages[''],addon]){
    assert.equal(meta.license,'Apache-2.0',rev);
    assert.equal(meta.version,pkg.version,rev);
  }
  assert.equal(lock.version,pkg.version);
}
console.log('PASS Apache-2.0, matching versions and excluded local paths across '+revisions.length+' commits'+(trees.length>revisions.length?' and staged tree':''));
