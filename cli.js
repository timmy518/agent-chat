import {resolve,join} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync,unlinkSync,existsSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {spawn} from 'node:child_process';
import {launch} from './server.js';
import {demoClients} from './demo.js';
import {chromeExecutable} from './profiles.js';

const {values:opt,positionals:[cmd='start']}=parseArgs({allowPositionals:true,options:{
  'agent-tools':{type:'boolean'},'dot-web':{type:'boolean'},mcp:{type:'boolean'},'mcp-local':{type:'boolean'},
  lang:{type:'string'},port:{type:'string'},'portal-port':{type:'string'},'portal-origin':{type:'string'},data:{type:'string'},agents:{type:'string'},limit:{type:'string'},open:{type:'boolean'}
}});
if(opt.lang&&!['en','ko'].includes(opt.lang))throw Error('--lang en | ko');
const en=opt.lang==='en';
const data=resolve(opt.data||'data'),lock=join(data,'runtime.local.json');
const read=()=>JSON.parse(readFileSync(lock,'utf8'));
function openLocal({url,owner}){
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(url)||!/^[\w-]{43}$/.test(owner))throw Error('Invalid workspace address');
  const link=url+(en?'/?lang=en#':'/#')+owner;
  const chrome=process.platform==='win32'&&chromeExecutable();
  if(!chrome)return console.log(link);
  const child=spawn(chrome,['--new-tab',link],{detached:true,stdio:'ignore'});
  child.on('error',()=>console.log(link));child.unref();
}
if(cmd==='stop'){
  const {url,owner}=read();
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(url))throw Error('주소를 확인하세요.');
  const response=await fetch(url+'/stop',{method:'POST',headers:{Authorization:'Bearer '+owner,'Content-Type':'application/json'},body:'{}',redirect:'error'});
  if(!response.ok)throw Error('종료 요청을 확인하세요.');
  console.log(en?'Shutdown requested.':'종료를 요청했습니다.');
}else{
  if(!['start','demo'].includes(cmd))throw Error('start | demo | stop');
  const demo=cmd==='demo',mode=demo?'demo':'manual';
  mkdirSync(data,{recursive:true});
  if(existsSync(lock)){
    const prev=read();
    try{
      process.kill(prev.pid,0);
      if(opt.open&&/^http:\/\/127\.0\.0\.1:\d+$/.test(prev.url)){
        const health=await fetch(prev.url+'/health',{redirect:'error',signal:AbortSignal.timeout(2000)});
        const h=await health.json();
        if(health.ok&&h.ok&&h.mode===mode){openLocal(prev);process.exit(0)}
      }
      throw Error('이미 실행 중입니다. 다른 저장 폴더를 지정하거나 기존 방을 종료하세요.');
    }
    catch(e){if(e.code!=='ESRCH')throw e}
    unlinkSync(lock);
  }
  const write=state=>writeFileSync(lock,JSON.stringify({pid:process.pid,...state}),{mode:0o600,flag:state.url?'w':'wx'});
  write({});
  function clean(){if(existsSync(lock)&&read().pid===process.pid)unlinkSync(lock)}
  process.once('exit',clean);
  const config=join(data,'connectors.local.json');
  const connectors=!demo&&existsSync(config)?JSON.parse(readFileSync(config,'utf8').replace(/^\uFEFF/,'')):{};
  const app=await launch({port:Number(opt.port??47879),file:join(data,mode+'.sqlite'),mode,connectors,agentTools:opt['agent-tools'],dotWeb:opt['dot-web'],mcp:opt.mcp,mcpLocal:opt['mcp-local'],
    enabled:opt.agents?.split(',').filter(Boolean),limit:Number(opt.limit??8),portalPort:Number(opt['portal-port']??0),portalOrigin:opt['portal-origin'],onStop:clean});
  write({url:app.url,owner:app.owner,keys:app.keys});
  if(demo)demoClients(app);
  if(opt['portal-origin'])console.log(en?'Participant HTTPS URL':'참여자 전용 HTTPS 주소',app.portalURL,en?'Keep the owner port private.':'· 관리 포트는 프록시로 노출하지 마세요.');
  const local=app.url+(en?'/?lang=en#':'/#')+app.owner;
  console.log('Agent Chat');
  if(en){
    console.log(demo?'Practice with simulated accounts.':'Open Accounts to connect apps and choose an autonomous team.');
    console.log('Private owner URL for this PC only\n'+local+'\nPress Ctrl+C to stop.');
  }else{
    console.log(demo?'모의 연습 · 실제 앱에 보내지 않습니다.':'계정 관리에서 앱을 연결하고 자율 협업 계정을 선택하세요.');
    console.log('이 PC에서만 쓰는 관리 화면 (주소 공유 금지)\n'+local+'\nCtrl+C로 종료');
  }
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>app.close());
  if(opt.open)openLocal(app);
}
