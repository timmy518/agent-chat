import {randomUUID,createHash} from 'node:crypto';
import {check} from './core.js';
import {createServices,providers,appId} from './services.js';
import {openAgentBrowser} from './agent-browser.js';

// An owner grant names one immutable job on the current MCP connection.
// The map, result references, pending interactions and credentials are RAM only.
export function createWorkspace(room,{joined,notify,request,externalRequest,browserFactory=openAgentBrowser}){
  const grants=new Map(),windows=new Map(),opening=new Map(),closing=new Set();
  let closed=false;
  const pending=()=>[...grants].filter(([,g])=>g.pending).map(([agent])=>agent);
  const changed=()=>{if(!closed)notify(pending())};
  function revoke(agent){
    const g=grants.get(agent);
    if(!g)return;
    grants.delete(agent);g.controller.abort();windows.get(agent)?.clear();changed();
  }
  const services=createServices({request,externalRequest,changed:service=>{
    for(const [id,g] of grants)if(g.sources.includes(service))revoke(id);
    changed();
  }});
  function windowClose(agent){
    const b=windows.get(agent);
    if(!b)return;
    windows.delete(agent);
    if(grants.get(agent)?.sources.includes('browser'))revoke(agent);
    const task=b.close().catch(()=>{}).finally(()=>closing.delete(task));closing.add(task);changed();
    return task;
  }
  function eligible(agent,job){
    return job?.target===agent&&joined(agent)&&!room.isProbe(job)&&job.expires>room.now()&&
      (job.state==='queued'||['offered','working'].includes(job.state)&&job.channel==='mcp'&&job.deadline>room.now());
  }
  function current(g){
    if(!g||closed||grants.get(g.agent)!==g||!eligible(g.agent,room.get(g.job)))return false;
    if(g.sources.some(s=>s!=='browser'&&!services.available(s)))return false;
    if(g.origin){
      try{if(windows.get(g.agent)?.origin()!==g.origin)return false}catch{return false}
    }
    return true;
  }
  function finishRequest(g,state,result){
    const ticket=g.requests.get(g.pending.request_id);
    ticket.state=state;
    if(result)ticket.result=result;
    g.pending=null;g.run=null;
  }
  function sweep(){
    for(const [id,g] of grants){
      if(!current(g))revoke(id);
      else if(g.pending&&g.pending.expires<=Date.now()){
        if(g.pending.service)finishRequest(g,'expired');
        else {g.pending=null;g.outcome='expired'}
        changed();
      }
    }
  }
  function status(agent){
    sweep();
    const g=grants.get(agent),b=windows.get(agent);
    const jobs=joined(agent)?room.all("SELECT * FROM jobs WHERE target=? AND state IN ('queued','working') ORDER BY rowid",agent)
      .filter(j=>eligible(agent,j)).map(j=>({id:j.id,from:j.sender,text:j.prompt.slice(0,120)})):[];
    let origin;
    if(b)try{origin=b.origin()}catch{}
    return {services:services.describe(),jobs,joined:joined(agent),opening:opening.has(agent),
      browser:b?{visible:b.visible,origin,connection:b.connection}:null,
      grant:g?{job:g.job,sources:g.sources,origin:g.origin,pending:g.pending,uses:g.uses,outcome:g.outcome}:null};
  }
  async function owner(data){
    check(!closed);
    const {action,agent,service}=data;
    check(room.has(agent));
    const b=windows.get(agent);
    if(action==='status')return status(agent);
    if(action==='discover')return services.discover(data.url);
    if(action==='connect')return services.connect(data);
    if(action==='disconnect'){check(providers.includes(service)||appId(service));services.disconnect(service);return {ok:true}}
    if(action==='open'){
      check(!b&&!opening.has(agent)&&windows.size+opening.size<6);
      const launchId=randomUUID();opening.set(agent,launchId);
      try{
        let ended=false,instance;
        instance=await browserFactory({url:data.url,visible:data.visible===true,onNavigate:site=>{
          const grant=grants.get(agent);
          if(grant?.origin&&windows.get(agent)===instance&&grant.origin!==site)revoke(agent);
        },onClose:()=>{
          ended=true;
          if(windows.get(agent)===instance){
            windows.delete(agent);
            if(grants.get(agent)?.origin)revoke(agent);
            changed();
          }
        }});
        if(ended||closed||opening.get(agent)!==launchId){await instance.close();throw Error('Browser closed')}
        instance.connection=randomUUID();windows.set(agent,instance);changed();
      }finally{if(opening.get(agent)===launchId)opening.delete(agent)}
    }else if(action==='close'){
      opening.delete(agent);await windowClose(agent);
    }else if(action==='preview'){
      check(b);const image=await b.preview();check(windows.get(agent)===b);return image;
    }else if(['go','click','scroll'].includes(action)){
      check(b&&!grants.get(agent)?.origin);
      if(action==='go')await b.go(data.url);
      else if(action==='scroll')await b.scroll(data.direction);
      else await b.ownerClick(data.x,data.y);
    }else if(action==='grant'){
      const {job,sources}=data;
      check(typeof job==='string'&&eligible(agent,room.get(job)));
      check(Array.isArray(sources)&&sources.length>0&&sources.length<=81&&new Set(sources).size===sources.length);
      let origin;
      if(sources.includes('browser')){
        check(b&&b.origin()===data.origin);origin=b.origin();
        await b.safe(origin);check(windows.get(agent)===b&&b.origin()===origin);
      }
      const links={...services.describe(),browser:b};
      check(sources.every(s=>(s==='browser'||(providers.includes(s)||appId(s))&&services.available(s))&&
        links[s]?.connection&&data.connections?.[s]===links[s].connection));
      check(!closed&&eligible(agent,room.get(job)));
      revoke(agent);
      grants.set(agent,{agent,job,sources,origin,refs:new Map(),requests:new Map(),digests:new Map(),uses:0,controller:new AbortController()});
      changed();
    }else if(action==='revoke'){
      check(grants.get(agent)?.job===data.job);revoke(agent);
    }else if(action==='approve'||action==='deny'){
      const g=grants.get(agent),plan=g?.pending;
      check(current(g)&&plan&&plan.id===data.id&&plan.expires>Date.now()&&!g.running);
      if(plan.service){
        const ticket=g.requests.get(plan.request_id),run=g.run;
        check(ticket?.state==='pending'&&current(g)&&room.get(g.job).state==='working');
        if(action==='deny')finishRequest(g,'denied');
        else {
          ticket.state='running';g.running=true;g.run=null;
          // Consume the approval before starting I/O. A second click, timeout or
          // stale approval must never launch a second operation.
          g.pending=null;changed();
          try{
            const result=await run(g.controller.signal);
            check(current(g));
            if(plan.kind==='native'&&result.created){
              const {id,title}=result.created,ref=randomUUID();
              g.refs.set(ref,{id,title,source:plan.service});
              result.created={ref,title};
            }
            ticket.result=result;ticket.state='approved';
          }catch(err){ticket.state='unconfirmed';throw err}
          finally{g.running=false;changed()}
        }
        changed();return status(agent);
      }
      g.pending=null;g.outcome='denied';
      if(action==='approve'){
        g.running=true;g.outcome='running';
        try{
          await b.approve(plan,()=>current(g)&&plan.expires>Date.now());
          g.outcome='approved';
        }catch(err){g.outcome='unconfirmed';throw err}
        finally{g.running=false;changed()}
      }else changed();
    }else check(false);
    return status(agent);
  }
  async function use(agent,op,args,signal){
    const g=grants.get(agent),{job_id,service,query,ref,action,value}=args;
    const source=op==='browser'?'browser':service;
    sweep();
    check(current(g)&&g.job===job_id&&g.sources.includes(source));
    if(op==='result'){
      const ticket=g.requests.get(args.request_id);
      check(ticket&&ticket.service===source);
      return {request_id:args.request_id,...ticket};
    }
    check(!g.running&&g.uses<80);
    const job=room.get(job_id);
    check(job.state==='working'&&job.channel==='mcp');
    const stop=AbortSignal.any([signal,g.controller.signal]);
    stop.throwIfAborted();
    g.uses++;g.running=true;
    let out;
    try{
      if(op==='search'){
        const results=await services.search(source,query,stop);
        out={results:results.map(({id,...meta})=>{
          if(!id)return meta;
          const ref=randomUUID();g.refs.set(ref,{id,source,title:meta.title});return {...meta,ref};
        })};
      }else if(op==='read'){
        const item=g.refs.get(ref);check(item?.source===source);
        out=await services.read(source,item.id,stop,args.range);
      }else if(op==='catalog'){
        out=services.catalog(source,args.offset,args.operation);
      }else if(op==='propose'){
        const {request_id,operation,input}=args;
        const digest=createHash('sha256').update(JSON.stringify([source,operation,ref,input])).digest('hex');
        const prior=g.requests.get(request_id);
        if(prior){
          check(g.digests.get(request_id)===digest);
          return {request_id,...prior};
        }
        check(!g.pending);
        const item=ref?g.refs.get(ref):null;
        check(!ref||item?.source===source);
        const {summary,run}=services.prepare(source,operation,input,item);
        const expires=Math.min(Date.now()+120000,job.deadline,job.expires);
        g.digests.set(request_id,digest);
        g.run=run;
        g.pending={...summary,id:randomUUID(),request_id,expires};
        g.requests.set(request_id,{service:source,operation,state:'pending',expires});
        out={request_id,state:'pending',expires};changed();
      }else{
        const b=windows.get(agent);check(op==='browser'&&b);
        if(action==='status'){
          out={state:g.pending?'pending':g.outcome||'idle'};
        }else{
          check(!g.pending);
          if(['read','up','down'].includes(action)){
            if(action!=='read')await b.scroll(action,g.origin);
            out=await b.observe(g.origin);
          }else{
            const plan=b.proposal(g.origin,action,ref,value);
            g.pending={...plan,id:randomUUID(),expires:Date.now()+60000};g.outcome='pending';
            out={state:'pending',expires:g.pending.expires};changed();
          }
        }
      }
      stop.throwIfAborted();check(current(g));return out;
    }finally{g.running=false}
  }
  return {owner,use,sweep,pending,
    apps(agent,job){
      const g=grants.get(agent);
      if(!current(g)||g.job!==job)return [];
      const info=services.describe();
      return g.sources.filter(s=>s!=='browser').map(service=>{
        const c=info[service];
        return {service,kind:c.kind||'native',name:c.kind?c.label:service,
          search:!c.kind,actions:!!(c.kind||c.write)};
      });
    },
    permissions(agent,job){
      const g=grants.get(agent);
      return current(g)&&g.job===job?[...g.sources]:[];
    },
    release(agent){opening.delete(agent);revoke(agent);windowClose(agent)},
    async close(){
      closed=true;opening.clear();
      for(const id of grants.keys())revoke(id);
      services.close();
      for(const id of windows.keys())windowClose(id);
      await Promise.allSettled([...closing]);
    }
  };
}
