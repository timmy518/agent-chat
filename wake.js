import {check} from './core.js';
import {serviceOf} from './web/accounts.js';

// Reminders never claim a task. The MCP inbox owns delivery, acknowledgement,
// and reply. A click is not evidence that the remote model read the inbox.
export function createReminders(room,chrome,participants,changed,{grace=6000,cooldown=30000}={}){
  const tabs=new Map();
  function remove(id){
    const tab=tabs.get(id);
    if(!tab)return;
    tabs.delete(id);
    clearTimeout(tab.timer);
    tab.cancel?.abort();tab.client.close();
    changed();
  }
  function refresh(){
    for(const [id,tab] of tabs){
      if(!participants.remote(id)){remove(id);continue}
      if(!tab.armed)continue;
      const next=room.next(id)?.id;
      if(tab.target&&tab.target!==next){
        clearTimeout(tab.timer);
        tab.cancel?.abort();
        tab.target=null;tab.cancel=null;
      }
      if(!next||tab.target||tab.last===next)continue;
      tab.target=next;
      const delay=Math.max(grace,tab.after-Date.now());
      tab.timer=setTimeout(async()=>{
        if(tabs.get(id)!==tab||!tab.armed||tab.target!==next||
           !participants.remote(id)||room.next(id)?.id!==next)return;
        tab.last=next;tab.after=Date.now()+cooldown;
        const cancel=tab.cancel=new AbortController();
        try{
          await tab.client.wake(AbortSignal.any([cancel.signal,AbortSignal.timeout(8000)]));
          tab.sent=true;
        }catch{
          if(cancel.signal.aborted||tabs.get(id)!==tab)return;
          tab.armed=false;tab.error=true;
        }finally{
          if(tabs.get(id)===tab&&tab.cancel===cancel){
            tab.target=null;tab.cancel=null;changed();
          }
        }
      },delay);
    }
  }
  async function command(id,action,origin){
    check(serviceOf(id)==='duet'&&participants.remote(id));
    const tab=tabs.get(id);
    if(action==='unpair'){remove(id);return {ok:true}}
    if(action==='pair'){
      check(!tab);
      const client=chrome.open(id,origin,()=>remove(id),true);
      tabs.set(id,{client,after:0});changed();
      return client.invitation();
    }
    check(action==='arm'&&tab?.client.paired&&!tab.armed&&!tab.checking&&!tab.error);
    const clear=()=>!room.one("SELECT 1 FROM jobs WHERE target=? AND state IN ('queued','offered','working','uncertain')",id);
    check(clear());
    tab.checking=true;
    try{
      await tab.client.ready();
      check(tabs.get(id)===tab&&participants.remote(id)&&clear());
      tab.armed=true;changed();
      return {ok:true};
    }finally{tab.checking=false}
  }
  return {command,refresh,
    describe:()=>Object.fromEntries([...tabs].map(([id,t])=>[id,
      t.error?'error':t.armed?(t.sent?'sent':'enabled'):t.client.paired?'waiting':'pairing'])),
    close:()=>{for(const id of tabs.keys())remove(id)}};
}
