import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHash,randomBytes,randomInt} from 'node:crypto';

import {roster,services,serviceOf,mcpOnly,accountId,directory,resolveName} from './web/accounts.js';
export {roster};
const digest = s => createHash('sha256').update(s).digest('hex');

export function check(condition,error='잘못된 요청입니다.'){
  if (!condition) throw new Error(error);
}
const validText = (s,max=4000) => typeof s==='string' && !!s.trim() && s.length<=max;
export function parseMention(value,names=roster) {
  let text=value.trim(), targets=[];
  while(text.startsWith('@')) {
    const m=text.match(/^@(클로드\s+듀엣\d*|claude\s+duet\d*|(?:(?:chat\s*)?gpt\s*(?:dot|닷)|(?:챗\s*)?지피티\s*닷)\d*|[^\s,]+)(?:[\s,]+|$)/iu);
    const id=m&&resolveName(m[1],names);
    check(id,'호출할 이름을 확인하세요. 본문 중간의 @는 호출하지 않습니다.');
    if (!targets.includes(id)) targets.push(id);
    text=text.slice(m[0].length);
  }
  return {targets,text};
}
export const active=['review','queued','offered','working','uncertain'];
export class Room {
  constructor(file=':memory:',{limit=8,mode='manual',enabled=[],now=Date.now,mcp=false}={}){
    check(Number.isInteger(limit)&&limit>=2&&limit<=100,'호출 예산은 2~100입니다.');
    check(['manual','demo'].includes(mode)&&Array.isArray(enabled)&&enabled.every(id=>serviceOf(id)&&!mcpOnly(id)));
    this.mcp=mcp&&mode==='manual';
    this.mode=mode;
    this.limit=limit;
    this.now=now;
    this.db=new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS probes(job TEXT PRIMARY KEY,expected TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT);
      CREATE TABLE IF NOT EXISTS log(seq INTEGER PRIMARY KEY, at INTEGER, payload TEXT);
      CREATE INDEX IF NOT EXISTS jobEvents ON log(json_extract(payload,'$.job.id'));
      CREATE INDEX IF NOT EXISTS conversations ON log(json_extract(payload,'$.root')) WHERE json_extract(payload,'$.type')='post';
      CREATE TABLE IF NOT EXISTS dedup(actor TEXT, id TEXT, hash TEXT, result TEXT, PRIMARY KEY(actor,id));
      CREATE TABLE IF NOT EXISTS jobs(
        id TEXT PRIMARY KEY, root TEXT, parent TEXT, sender TEXT, target TEXT, prompt TEXT,
        state TEXT, attempts INTEGER DEFAULT 0, deadline INTEGER DEFAULT 0, pass TEXT,
        channel TEXT, created INTEGER, expires INTEGER
      );
      CREATE UNIQUE INDEX IF NOT EXISTS busy ON jobs(target) WHERE state IN ('offered','working','uncertain');
      CREATE INDEX IF NOT EXISTS thread ON jobs(root);
      CREATE TABLE IF NOT EXISTS collaboration(
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, upstream TEXT, request TEXT NOT NULL, replyTo TEXT NOT NULL
      );
      CREATE TEMP TABLE team(id TEXT PRIMARY KEY);
    `);
    this.sql("INSERT OR IGNORE INTO meta VALUES ('mode',?)",mode);
    this.sql("INSERT OR IGNORE INTO meta VALUES ('id',?)",randomUUID());
    this.id=this.one("SELECT v FROM meta WHERE k='id'").v;
    check(this.one("SELECT v FROM meta WHERE k='mode'").v===mode,'시험과 전달 기록은 각각 다른 폴더에 보관하세요.');
    for(const id of [...Object.keys(roster),...enabled,...(this.mcp?['mcp','mcp2','dot','dot2']:[])])this.sql('INSERT OR IGNORE INTO accounts VALUES (?)',id);
    this.refreshRoster();
    this.enabled=new Set(mode==='demo'?Object.keys(this.roster):enabled);
    this.change(()=>{
      // Consent belongs to the current connections, never to a recycled seat.
      this.endTeam();
      for (const j of this.all("SELECT * FROM jobs WHERE state IN ('offered','working')")) {
        if (j.state==='offered') this.set(j,j.attempts>=3?'expired':'queued');
        else this.set(j,'uncertain','재시작 전에 수신한 호출입니다. 결과를 확인하세요.');
      }
    });
  }
  refreshRoster(){
    this.roster=directory(this.all('SELECT id FROM accounts ORDER BY rowid').map(row=>row.id).filter(id=>this.mcp||!mcpOnly(id)));
  }
  has(id){return typeof id==='string'&&Object.hasOwn(this.roster,id)}
  one(q,...p){return this.db.prepare(q).get(...p)}
  all(q,...p){return this.db.prepare(q).all(...p)}
  sql(q,...p){return this.db.prepare(q).run(...p)}
  close(){this.db.close()}
  change(fn){
    this.db.exec('BEGIN IMMEDIATE');
    this.pending=[];
    let result;
    try {result=fn();this.db.exec('COMMIT')}
    catch(e){this.db.exec('ROLLBACK');throw e}
    const events=this.pending;
    this.pending=null;
    if(events.some(e=>e.type==='account'))this.refreshRoster();
    if(events.length) this.notify?.(events);
    return result;
  }
  event(payload){
    const at=this.now();
    const seq=this.sql('INSERT INTO log(at,payload) VALUES(?,?)',at,JSON.stringify(payload)).lastInsertRowid;
    this.pending.push({...payload,at,seq});
  }
  history(after=0,limit=200){
    return this.all('SELECT * FROM log WHERE seq>? ORDER BY seq LIMIT ?',after,limit)
      .map(({seq,at,payload})=>({...JSON.parse(payload),at,seq}));
  }
  returns(actor,after=0,issuedAfter=-1){
    check(this.has(actor) && Number.isSafeInteger(after)&&after>=0);
    return this.all("SELECT seq,at,payload FROM log WHERE seq>? AND json_extract(payload,'$.type')='return' AND json_extract(payload,'$.recipient')=? AND coalesce(json_extract(payload,'$.assignedSeq'),0)>? ORDER BY seq LIMIT 100",after,actor,issuedAfter)
      .map(({seq,at,payload})=>({...JSON.parse(payload),at,seq}));
  }
  get(id){return this.one('SELECT * FROM jobs WHERE id=?',id)}
  isProbe(j){return !!this.one('SELECT 1 FROM probes WHERE job=?',j.id)}
  members(){return this.all('SELECT id FROM team ORDER BY rowid').map(r=>r.id)}
  flow(j){return this.one('SELECT * FROM collaboration WHERE id=?',j.id)}
  endTeam(){
    this.sql('DELETE FROM team');
    for(const j of this.all("SELECT * FROM jobs WHERE id IN (SELECT id FROM collaboration) AND state IN ('queued','offered','working','uncertain')")){
      this.set(j,'cancelled','자율 협업을 종료했습니다.');
    }
  }
  view(j){
    const {pass,deadline,...v}=j,flow=this.flow(j);
    return {...v,probe:this.isProbe(j),...(flow?{kind:flow.kind,replyTo:flow.replyTo}:{})};
  }
  set(j,state,reason='',deadline=0,channel=j.channel){
    this.sql("UPDATE jobs SET state=?,deadline=?,channel=?,pass=CASE WHEN ?='working' THEN pass ELSE NULL END WHERE id=?",
      state,deadline,channel,state,j.id);
    this.event({type:'state',job:this.view(this.get(j.id)),reason});
  }
  queue({root,parent=null,sender,targets,prompt,review=false,expected,automatic=false,resume,initiative=false}){
    check(Array.isArray(targets)&&targets.length&&targets.every(id=>this.has(id)&&id!==sender),'수신자를 확인하세요.');
    check(validText(prompt),'요청은 1~4000자로 입력하세요.');
    const to=[...new Set(targets)];
    const used=this.one('SELECT count(*) n FROM jobs WHERE root=?',root).n;
    if(used+to.length>this.limit){
      this.event({type:'blocked',root,parent,sender,targets:to,text:prompt,reason:'호출 예산을 초과해 다음 요청을 보류했습니다.'});
      return [];
    }
    const ids=[];
    for(const target of to) {
      const id=randomUUID(),members=this.members();
      const auto=automatic&&members.includes(target)&&(sender==='user'||members.includes(sender));
      const state=review&&!auto?'review':'queued';
      this.sql('INSERT INTO jobs(id,root,parent,sender,target,prompt,state,created,expires) VALUES(?,?,?,?,?,?,?,?,?)',
        id,root,parent,sender,target,prompt,state,this.now(),this.now()+86400000);
      if(expected)this.sql('INSERT INTO probes VALUES (?,?)',id,expected);
      if(auto)this.sql('INSERT INTO collaboration VALUES (?,?,?,?,?)',id,initiative?'initiative':resume?'reflect':'request',
        resume?resume.upstream:parent,resume?.request??prompt,resume?.replyTo??sender);
      this.event({type:'state',job:this.view(this.get(id)),reason:''});
      ids.push(id);
    }
    return ids;
  }
  command(actor,c,via='worker'){
    check(actor==='user'||this.has(actor));
    check(c && typeof c.id==='string' && /^[a-zA-Z0-9_-]{8,100}$/.test(c.id),'요청 ID가 필요합니다.');
    const hash=digest(JSON.stringify(c));
    return this.change(()=>{
      const old=this.one('SELECT * FROM dedup WHERE actor=? AND id=?',actor,c.id);
      if(old){check(old.hash===hash,'이미 사용한 ID입니다.');return JSON.parse(old.result)}
      const result=this.perform(actor,c,via);
      this.sql('INSERT INTO dedup VALUES (?,?,?,?)',actor,c.id,hash,JSON.stringify(result));
      return result;
    });
  }
  perform(actor,c,via){
    const user=actor==='user';
    if(c.op==='team'){
      check(user&&this.mode==='manual');
      const ids=c.members;
      check(Array.isArray(ids)&&ids.length!==1&&new Set(ids).size===ids.length&&
        ids.every(id=>this.has(id)&&this.enabled.has(id)),'연결할 계정을 두 개 이상 선택하세요.');
      this.endTeam();
      for(const id of ids)this.sql('INSERT INTO team VALUES (?)',id);
      this.event({type:'team',members:ids});
      if(c.starter){
        check(ids.includes(c.starter)&&this.limit>=3,'먼저 말을 걸 참여자와 호출 한도를 확인하세요.');
        const root=randomUUID(),en=c.lang==='en';
        const prompt=en?'Choose a useful, non-personal discussion topic and one teammate. Ask them a specific question, then review the reply and summarize your conclusion. Use no prior chats or external tools.':
          '개인정보나 기존 대화를 사용하지 말고, 함께 논의할 실용적인 주제와 동료 한 명을 직접 고르세요. 구체적인 질문을 보내고 회신을 검토해 결론을 정리하세요. 외부 도구는 사용하지 마세요.';
        this.event({type:'post',root,sender:c.starter,text:en?'Team discussion':'자율 토론',targets:[],via:'initiative'});
        const jobs=this.queue({root,sender:'user',targets:[c.starter],prompt,automatic:true,initiative:true});
        return {members:ids,root,jobs};
      }
      return {members:ids};
    }
    if(c.op==='addAccount'){
      check(user&&this.mode==='manual'&&typeof c.service==='string'&&Object.hasOwn(services,c.service)&&(this.mcp||!mcpOnly(c.service)));
      let n=2;
      while(this.has(accountId(c.service,n)))n++;
      check(n<=99,'서비스별 계정은 99개까지입니다.');
      const account=accountId(c.service,n);
      this.sql('INSERT INTO accounts VALUES (?)',account);
      this.event({type:'account',account});
      return {account};
    }
    if(c.op==='probe'){
      check(user&&this.mode==='manual'&&Array.isArray(c.to)&&c.to.length>0&&c.to.length<=this.limit&&
        c.to.every(id=>this.has(id))&&new Set(c.to).size===c.to.length,'시험할 계정과 호출 한도를 확인하세요.');
      const root=randomUUID();
      const en=c.lang==='en';
      this.event({type:'post',root,sender:actor,text:en?'Verify each account with a distinct code.':'계정마다 다른 번호로 회신을 확인합니다.',targets:c.to,via:'user'});
      const jobs=c.to.flatMap(id=>{
        const tag='AC-'+id.toUpperCase()+'-'+randomBytes(5).toString('hex').toUpperCase();
        const a=randomInt(11,60),b=randomInt(10,41);
        const prompt=en?'Connection test for '+id+'. Without tools or saving anything, calculate '+a+' + '+b+'. Reply on one line with '+tag+' followed by a space and the answer.':this.roster[id]+' 연결 시험입니다. 외부 도구나 저장 기능을 쓰지 말고 '+a+' + '+b+'를 계산해 주세요. 한 줄로 '+tag+' 뒤에 공백 하나와 계산 결과만 적어 주세요.';
        return this.queue({root,sender:actor,targets:[id],prompt,expected:tag+' '+(a+b)});
      });
      return {root,jobs};
    }
    if (c.op==='post') {
      check(validText(c.text),'본문은 1~4000자로 입력하세요.');
      if(!user){
        check(this.enabled.has(actor));
        const recent=this.one("SELECT count(*) n FROM jobs WHERE sender=? AND parent IS NULL AND created>?",actor,this.now()-60000);
        check(recent.n<3,'새 호출은 분당 3건까지입니다.');
        check(Array.isArray(c.to)&&c.to.length===1,'새 작업은 한 명에게만 요청할 수 있습니다.');
      }
      // Grouping is owner-only presentation metadata. Each post keeps its own
      // call budget, routing and payload. Prior text never travels with it.
      const context={};
      if(c.conversation!==undefined){
        check(user&&typeof c.conversation==='string'&&c.conversation.length===36&&
          this.one("SELECT 1 FROM log WHERE json_extract(payload,'$.type')='post' AND json_extract(payload,'$.root')=? AND json_extract(payload,'$.conversation') IS NULL",c.conversation),'기존 대화를 선택하세요.');
        context.conversation=c.conversation;
      }
      const parsed=user?parseMention(c.text,this.roster):{text:c.text,targets:c.to};
      if(c.recipients!==undefined){
        check(user&&Array.isArray(c.recipients)&&c.recipients.every(k=>this.has(k)),'수신자를 확인하세요.');
        if(!parsed.targets.length)parsed.targets=[...new Set(c.recipients)];
      }
      const {text,targets}=parsed;
      check(validText(text),'호출할 내용을 적어 주세요.');
      const root=randomUUID();
      this.event({type:'post',root,...context,sender:actor,text,targets,via:user?'user':via});
      return {root,jobs:targets.length?this.queue({root,sender:actor,targets,prompt:text,review:!user,automatic:true}):[]};
    }
    if (c.op==='stop'){
      check(user);
      let n=0;
      for(const j of this.all("SELECT * FROM jobs WHERE state IN ('queued','review','offered','working','uncertain')")){
        if(!c.root||j.root===c.root){this.set(j,'cancelled','사용자 중지');n++}
      }
      if(!c.root&&this.members().length){this.endTeam();this.event({type:'team',members:[]})}
      return {cancelled:n};
    }
    check(typeof c.job==='string');
    const j=this.get(c.job);
    check(j && (user||j.target===actor) && active.includes(j.state),'이미 닫혔거나 접근할 수 없는 호출입니다.');
    if(c.op==='cancel'){check(user);this.set(j,'cancelled','사용자 취소');return {}}
    check(this.has(j.target)&&(!j.sender||j.sender==='user'||this.has(j.sender)),'보류된 서비스의 요청은 취소만 가능합니다.');
    check(j.expires>this.now(),'호출이 만료되었습니다.');
    if(c.op==='approve'){
      check(user&&j.state==='review');
      this.set(j,'queued','사용자 전달 승인');
      return {};
    }
    if(c.op==='take'){
      check(user&&!this.flow(j)&&j.state==='queued'&&this.next(j.target)?.id===j.id,'앞선 요청을 먼저 처리하세요.');
      this.set(j,'working','직접 전달을 시작했습니다.',j.expires,'manual');
      return {};
    }
    if(c.op==='ack'){
      check(!user&&j.state==='offered'&&j.attempts===c.attempt&&j.channel===via && j.deadline>this.now(),'수신 기한이 지났습니다.');
      this.set(j,'working','어댑터 수신',Math.min(this.now()+600000,j.expires),via);
      return {};
    }
    check(j.state==='working'||(user&&j.state==='uncertain'),'수신 확인이 먼저 필요합니다.');
    if(!user) check(j.channel===via && j.deadline>this.now() && (via==='ticket'||j.attempts===c.attempt));
    const probe=this.one('SELECT expected FROM probes WHERE job=?',j.id);
    if(probe)check(c.op==='finish'&&typeof c.text==='string'&&c.text.trim().replace(/\s+/g,' ')===probe.expected&&
      !c.to?.length,'계정별 시험 번호와 계산 결과를 확인하세요. 시험에는 다음 담당을 지정할 수 없습니다.');
    const flow=this.flow(j),replyTo=flow?.replyTo??j.sender;
    if(flow)check(!user,'자율 협업 요청은 연결된 계정에서 처리하세요.');
    const auto=!!flow&&!user&&via!=='ticket';
    if(c.share!=null&&c.share!==''){
      check(replyTo!=='user'&&validText(c.share,2000)&&['progress','finish'].includes(c.op));
      const assignedSeq=this.one("SELECT min(seq) n FROM log WHERE json_extract(payload,'$.job.id')=?",j.id).n;
      this.event({type:'return',assigned:j.created,assignedSeq,root:j.root,jobId:j.id,sender:j.target,recipient:replyTo,
        text:c.share,stage:auto&&c.to?.length?'progress':c.op,via:user?'manual':via});
    }
    if(c.op==='progress'){
      check(validText(c.text,1000));
      this.event({type:'progress',root:j.root,jobId:j.id,sender:j.target,text:c.text,via:user?'manual':via});
      return {};
    }
    check(c.op==='finish'&&validText(c.text),'답을 1~4000자로 입력하세요.');
    const to=c.to??[];
    check(Array.isArray(to));
    this.event({type:'result',probe:!!probe,root:j.root,jobId:j.id,sender:j.target,text:c.text,via:user?'manual':via,targets:to});
    this.set(j,'done');
    // A delegate can ask a third party, then resume its own assignment. Only
    // the final shared text returns up one level. Never bounce a return forever.
    let jobs=[];
    if(to.length){
      jobs=this.queue({root:j.root,parent:j.id,sender:j.target,targets:to,prompt:c.prompt,
        review:this.mode!=='demo'||user,automatic:auto});
    }else if(auto&&c.share&&replyTo!=='user'){
      const prior=flow.upstream?this.flow({id:flow.upstream}):null;
      jobs=this.queue({root:j.root,parent:j.id,sender:j.target,targets:[replyTo],prompt:c.share,automatic:true,
        resume:prior??{request:flow.request,replyTo:'user',upstream:null}});
    }
    return {root:j.root,jobs};
  }
  next(target){
    if(!this.has(target))return;
    if(this.one("SELECT 1 FROM jobs WHERE target=? AND state IN ('offered','working','uncertain')",target)) return;
    return this.one("SELECT * FROM jobs WHERE target=? AND state='queued' AND expires>? AND (sender='user' OR sender IN (SELECT id FROM accounts)) ORDER BY rowid LIMIT 1",target,this.now());
  }
  offer(target,channel='worker'){
    const j=this.next(target);
    if(!j||!this.enabled.has(target)) return;
    return this.change(()=>{
      this.sql('UPDATE jobs SET attempts=attempts+1 WHERE id=?',j.id);
      this.set(j,'offered','',this.now()+(channel==='http'?30000:3000),channel);
      return this.delivery(this.get(j.id));
    });
  }
  delivery(j){
    const flow=this.flow(j);
    const extra=flow?{kind:flow.kind,replyTo:flow.replyTo,request:flow.request,team:this.members(),
      remaining:this.limit-this.one('SELECT count(*) n FROM jobs WHERE root=?',j.root).n,returnDepth:0}:{};
    // A client should reserve enough budget to bring the result back through
    // all outstanding reviewers before asking a further question.
    for(let step=flow;step&&step.replyTo!=='user';step=step.upstream?this.flow({id:step.upstream}):null)
      extra.returnDepth++;
    if(flow?.kind==='reflect'){
      // Restore just the question this recipient sent, even across a nested
      // delegation. A grandchild's private prompt must never cross that boundary.
      let child=this.get(j.parent);
      while(this.flow(child)?.kind==='reflect'){
        const next=this.get(child.parent);
        child=this.get(this.flow(next).upstream);
        check(child&&child.root===j.root);
      }
      check(child.sender===j.target);
      extra.question=child.prompt;
    }
    return {probe:this.isProbe(j),job:j.id,root:j.root,parent:j.parent,from:j.sender,recipient:j.target,prompt:j.prompt,attempt:j.attempts,...extra};
  }
  issue(id){
    const j=this.get(id);
    check(j&&!this.flow(j)&&j.state==='queued'&&this.next(j.target)?.id===id,'이 호출은 링크를 만들 수 없습니다.');
    const secret=randomBytes(32).toString('base64url');
    this.change(()=>{
      this.sql('UPDATE jobs SET pass=? WHERE id=?',digest(secret),id);
      this.set(j,'working','회신 페이지 발급 · 앱 수신 미확인',Math.min(this.now()+900000,j.expires),'ticket');
    });
    return secret;
  }
  ticket(secret){
    check(typeof secret==='string'&&secret.length===43);
    const j=this.one("SELECT * FROM jobs WHERE pass=? AND state='working' AND channel='ticket' AND deadline>?",digest(secret),this.now());
    check(j,'유효하지 않은 회신 링크입니다.');
    return j;
  }
  tick(){
    const due=this.all("SELECT * FROM jobs WHERE state IN ('review','queued','offered','working') AND (expires<=? OR (deadline>0 AND deadline<=?))",this.now(),this.now());
    if(due.length)this.change(()=>{
      for(const j of due){
        if(j.state==='working')this.set(j,'uncertain','결과 불명 · 외부 처리 여부 확인 필요');
        else if(j.expires<=this.now()||j.attempts>=3)this.set(j,'expired','수신 기한 만료');
        else this.set(j,'queued','수신 미확인 · 재전달 대기');
      }
    });
  }
}
