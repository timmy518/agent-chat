import {readFileSync,readdirSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(p,'utf8');
const hangul=/\p{Script=Hangul}/gu;
const pkg=JSON.parse(read('package.json'));
const addon=JSON.parse(read('addon.json'));
assert.equal(pkg.name,'agent-chat');
assert.match(pkg.version,/^\d+\.\d+\.\d+$/);
assert.equal(read('CHANGELOG.md').match(/^## (.+)$/m)?.[1],pkg.version,'Latest change log version');
for(const guide of ['MCP-SPIKE.md','MCP-SPIKE.ko.md']){
  assert(read(guide).includes('Agent Chat '+pkg.version),guide+' version');
}
assert.equal(addon.name,pkg.name);
assert.equal(addon.ui.element,pkg.name);
assert(existsSync('web'+addon.ui.script));
const docs=readdirSync('.').filter(f=>f.endsWith('.md'));
const shots=['accounts','browser','services','permissions','platforms','dot-actions','service-review','chrome','desktop','dot','dot-inbox','dot-tools','mcp','mobile','peers','review','team'].map(name=>name+'.png').sort();
const hashes=new Set();
for(const path of docs){
  const doc=read(path),ko=path.endsWith('.ko.md'),lang=ko?'ko':'en';
  let body=doc;
  if(/^(README|PROTOCOL|MCP-SPIKE|CONNECTIONS)(\.ko)?\.md$/.test(path)){
    const base=path.split('.')[0];
    const switchLine=ko?'[English]('+base+'.md) | **한국어**':'**English** | [한국어]('+base+'.ko.md)';
    const lines=doc.split(/\r?\n/);
    assert.equal(lines[2],switchLine,path+' language switch');
    assert.equal(lines.filter(line=>line===switchLine).length,1,path+' duplicate switch');
    // Exempt only the validated language switch, never arbitrary text or links.
    lines.splice(2,1);
    body=lines.join('\n');
  }
  const count=body.match(hangul)?.length||0;
  if(!ko)assert.equal(count,0,path+' contains Hangul');
  else assert(count>0,path+' needs a Korean version');
  if(/^(README|PROTOCOL)/.test(path)){
    assert(doc.startsWith('# Agent Chat '+pkg.version),path+' version');
    assert(doc.includes(']('+(ko?path.replace('.ko.md','.md'):path.replace('.md','.ko.md'))+')'),path+' missing language switch');
  }
  for(const [,url] of doc.matchAll(/\]\(([^)\s]+)\)/g)){
    if(url.startsWith('https://'))continue;
    const [target,fragment]=url.replace(/^#/,path+'#').split('#');
    assert(existsSync(target),path+' missing '+target);
    if(fragment)assert([...read(target).matchAll(/^## (.+)$/gm)].some(m=>m[1].trim().toLowerCase().replaceAll(' ','-')===fragment),path+' broken section '+url);
  }
  const images=[...doc.matchAll(/!\[.*?\]\((.*?)\)/g)].map(m=>m[1]);
  if(path.startsWith('README'))assert.deepEqual(images.slice().sort(),shots.map(name=>'preview/'+lang+'/'+name));
  if(path.startsWith('MCP-SPIKE'))assert.deepEqual(images,['preview/'+lang+'/browser-approval.png']);
  for(const image of images){
    assert(image.startsWith('preview/'+lang+'/'),image+' language mismatch');
    const bytes=readFileSync(image);
    assert.equal(bytes.readUInt32BE(),0x89504e47);
    const mobile=image.endsWith('/mobile.png');
    assert.equal(bytes.readUInt32BE(16),mobile?390:1366);
    assert.equal(bytes.readUInt32BE(20),mobile?844:860);
    const sum=createHash('sha256').update(bytes).digest('base64');
    assert(!hashes.has(sum),'duplicated screenshot '+image);
    hashes.add(sum);
  }
  console.log('PASS '+path+' · '+count+' Hangul characters outside the switch · '+images.length+' images');
}
for(const lang of ['en','ko']){
  const ko=lang==='ko',name='extension/README'+(ko?'.ko':'')+'.md';
  const doc=read(name),lines=doc.split(/\r?\n/);
  assert.equal(lines[2],ko?'[English](README.md) | **한국어**':'**English** | [한국어](README.ko.md)');
  lines.splice(2,1);
  assert.equal(!!lines.join('\n').match(hangul),ko);
  const path='preview/'+lang+'/duet.png';
  assert(doc.includes('](../'+path+')'));
  for(const [,url] of doc.matchAll(/\]\(([^)\s]+)\)/g))if(!url.startsWith('https://'))assert(existsSync('extension/'+url),url);
  const bytes=readFileSync(path);
  assert.equal(bytes.readUInt32BE(),0x89504e47);
  assert.equal(bytes.readUInt32BE(16),452);assert.equal(bytes.readUInt32BE(20),540);
  hashes.add(createHash('sha256').update(bytes).digest('base64'));
  assert.deepEqual(readdirSync('preview/'+lang).sort(),[...shots,'duet.png','browser-approval.png'].sort());
}
assert.equal(hashes.size,(shots.length+2)*2);
for(const master of ['README','PROTOCOL','MCP-SPIKE','CONNECTIONS']){
  const sections=path=>read(path).match(/^## /gm)?.length;
  assert.equal(sections(master+'.md'),sections(master+'.ko.md'));
}
console.log('PASS paired pages, language-specific images, local links and version '+pkg.version);
