// Run in a private local terminal. Never send the output to chat or to logs.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {serviceOf} from './web/accounts.js';

const [action,agent,folder='data']=process.argv.slice(2);
if(!serviceOf(agent)||!['issue','issue-local','issue-dot','revoke'].includes(action))throw Error('node mcp-seat.js issue|issue-local|issue-dot|revoke duet [data-dir]');
if(action!=='revoke'&&!process.stdout.isTTY)throw Error('Issue codes only in an interactive terminal');
const {owner,url}=JSON.parse(readFileSync(resolve(folder,'runtime.local.json'),'utf8'));
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(url))throw Error('Local owner required');
const res=await fetch(url+'/mcp-seats',{method:'POST',redirect:'error',
  headers:{Authorization:'Bearer '+owner,'Content-Type':'application/json'},body:JSON.stringify({action,agent})});
if(!res.ok)throw Error('Check the MCP option, occupied seat and unfinished work');
if(action==='issue-dot'){
  const {url,code,expires}=await res.json();
  console.log('Dot participant URL',url,'\nOne-time code (expires '+new Date(expires).toLocaleTimeString()+')\n'+code);
}else if(action==='issue-local'){
  const {code,expires}=await res.json();
  console.log('Local join code (expires '+new Date(expires).toLocaleTimeString()+')\n'+code);
}else if(action==='issue'){
  const {url,token,code,expires}=await res.json();
  console.log('Private connector URL',url,'\nPrivate Bearer key for this seat only. Never paste in chat.\n'+token+
    '\n\nJoin code only (expires '+new Date(expires).toLocaleTimeString()+')\n'+code);
}else console.log('Disconnected',agent);
