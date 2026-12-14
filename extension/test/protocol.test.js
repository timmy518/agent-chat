import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {parseCode,duetURL,validAsk,validLine,validId} from '../protocol.js';
import {framed,matchReply} from '../../clients.js';

test('MV3 grants temporary selection only and limits connections to loopback',()=>{
  const read=f=>readFileSync(new URL('../'+f,import.meta.url));
  const m=JSON.parse(read('manifest.json'));
  assert.equal(m.manifest_version,3);
  assert.deepEqual(m.permissions,['activeTab','scripting']);
  for(const key of ['host_permissions','content_scripts','externally_connectable','web_accessible_resources'])assert(!(key in m));
  assert.match(m.content_security_policy.extension_pages,/connect-src ws:\/\/127\.0\.0\.1:\*;/);
  for(const [size,icon] of Object.entries(m.icons))assert.equal(read(icon).readUInt32BE(16),+size);
  for(const lang of ['en','ko'])assert(JSON.parse(read('_locales/'+lang+'/messages.json')).action.message);
});
test('only exact Duet URLs and slot-bound one-use codes',()=>{
  for(const path of ['/duet','/duet/','/duet/a?q=b#c'])assert(duetURL('https://claude.ai'+path));
  for(const url of ['https://claude.ai/duets','https://claude.ai:81/duet','https://claude.ai/duet/../chat',
    'http://claude.ai/duet','https://a@claude.ai/duet','https://claude.ai.other/duet','about:blank',''])assert(!duetURL(url));
  const token=randomBytes(32).toString('base64url');
  assert.deepEqual(parseCode('ACW1:47889:duet:'+token),{port:47889,agent:'duet',token,wakeOnly:true});
  assert(!parseCode('ACW1:47889:muse:'+token));
  for(const [port,agent] of [[1,'duet'],[65535,'duet99'],[47831,'duet2']])
    assert.deepEqual(parseCode('AC1:'+port+':'+agent+':'+token),{port,agent,token});
  for(const p of ['0:duet','1:duet1','80:duet02','80:muse','1:duet100','65536:duet','80/foo:duet','01:duet'])
    assert(!parseCode('AC1:'+p+':'+token));
  for(const bad of [token+'=',token.slice(1),token+'\n',token.slice(1)+'/'])assert(!parseCode('AC1:80:duet:'+bad));
});
test('server frame and extension limits agree',()=>{
  const f=framed('test\ncase'),{marker}=f;
  assert(validAsk(f));
  assert(!validAsk({...f,marker:marker.toUpperCase().replace(/A$/,'G')+'!'}));
  assert(!validAsk({...f,body:marker+'x'.repeat(100000)}));
  assert(!validAsk({...f,body:marker+'\n'}));
  const wrap=text=>marker+' '+text+' END'+marker;
  assert(validLine(wrap('result'),marker));
  assert.equal(matchReply(wrap('result'),marker),'result');
  for(const bad of ['',' ','a\nb','a\rb','x'.repeat(25000)])assert(!validLine(wrap(bad),marker));
});
test('action injects only in the clicked top document and never discloses its URL',async()=>{
  let click,request,popup;
  globalThis.chrome={action:{onClicked:{addListener:fn=>click=fn}},runtime:{getURL:s=>s},
    windows:{create:options=>popup=options},scripting:{executeScript:async args=>{
      request=args;return [{result:'ok',documentId:'DOC',frameId:0}];
    }}};
  try{
    await import('../worker.js');
    const tab={id:5,status:'complete',url:'https://claude.ai/duet/secret'};
    for(const patch of [{status:'loading'},{pendingUrl:'https://claude.ai/chat'},{url:'https://claude.ai/chat'}]){
      await click({...tab,...patch});
      assert.equal(popup.url,'panel.html#invalid');assert(!request);
    }
    await click(tab);
    assert.deepEqual(request.target,{tabId:5,frameIds:[0]});
    assert.equal(request.world,'ISOLATED');
    assert(validId(request.args[1]));
    assert.equal(popup.url,'panel.html#5/DOC/'+request.args[1]);
  }finally{delete globalThis.chrome}
});
