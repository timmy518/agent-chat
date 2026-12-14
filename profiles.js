import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {serviceOf} from './web/accounts.js';

const sites=Object.freeze({muse:'https://muse.ai/',duet:'https://claude.ai/duet'});
export function profilePlan(base,room,id){
  const site=sites[serviceOf(id)];
  if(!site||!/^[0-9a-f-]{36}$/.test(room))throw Error('분리된 웹 프로필을 지원하지 않습니다.');
  const dir=join(base,'AgentChat','Profiles',room,id);
  return {dir,site,args:['--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--new-window',site]};
}
// Only invoked from the local owner panel. No session data is imported or read.
export async function openProfile(room,id){
  if(process.platform!=='win32'||!process.env.LOCALAPPDATA)throw Error('Windows 전용입니다.');
  const exe=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles].filter(Boolean)
    .map(root=>join(root,'Microsoft','Edge','Application','msedge.exe')).find(p=>existsSync(p));
  if(!exe)throw Error('Edge가 필요합니다.');
  const plan=profilePlan(process.env.LOCALAPPDATA,room,id);
  mkdirSync(plan.dir,{recursive:true});
  const child=spawn(exe,plan.args,{detached:true,stdio:'ignore',windowsHide:false});
  await once(child,'spawn');
  child.unref();
}
