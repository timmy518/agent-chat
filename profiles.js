import {existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {serviceOf} from './web/accounts.js';

const sites=Object.freeze({muse:'https://muse.ai/',duet:'https://claude.ai/duet'});
export function profilePlan(base,room,id){
  const site=sites[serviceOf(id)];
  if(!site||!/^[0-9a-f-]{36}$/.test(room))throw Error('분리된 웹 프로필을 지원하지 않습니다.');
  // Never reuse a profile written by Edge or the user's everyday Chrome.
  const dir=join(base,'AgentChat','Profiles','Chrome',room,id);
  return {dir,site,args:['--user-data-dir='+dir,'--no-first-run','--no-default-browser-check','--new-window',site]};
}
export function chromeExecutable(){
  return [process.env.ProgramFiles,process.env['ProgramFiles(x86)'],process.env.LOCALAPPDATA].filter(Boolean)
    .map(root=>join(root,'Google','Chrome','Application','chrome.exe')).find(p=>existsSync(p));
}
// Only invoked from the local owner panel. No session data is imported or read.
export async function openProfile(room,id){
  if(process.platform!=='win32'||!process.env.LOCALAPPDATA)throw Error('Windows 전용입니다.');
  const exe=chromeExecutable();
  if(!exe)throw Error('Chrome이 필요합니다.');
  const plan=profilePlan(process.env.LOCALAPPDATA,room,id);
  mkdirSync(plan.dir,{recursive:true});
  const child=spawn(exe,plan.args,{detached:true,stdio:'ignore',windowsHide:false});
  await once(child,'spawn');
  child.unref();
}
