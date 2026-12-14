import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHash,randomBytes} from 'node:crypto';

export const roster = Object.freeze({muse:'뮤즈',pickle:'피클',click:'클릭',keyring:'키링',duet:'클로드듀엣'});
const digest = s => createHash('sha256').update(s).digest('hex');
const agents = Object.keys(roster);
export function check(condition,error='잘못된 요청입니다.'){
  if (!condition) throw new Error(error);
}
const validText = (s,max=4000) => typeof s==='string' && !!s.trim() && s.length<=max;
export function parseMention(value) {
  let text=value.trim(), targets=[];
  while(text.startsWith('@')) {
    const m=text.match(/^@(클로드\s+듀엣|claude\s+duet|[^\s,]+)(?:[\s,]+|$)/iu);
    const name=m?.[1].toLowerCase().replace(/\s+/g,'').replace(/^claudeduet$/,'duet');
    const id=agents.find(k=>k===name || roster[k]===name || (k==='duet' && name==='듀엣'));
    check(id,'호출할 이름을 확인하세요. 본문 중간의 @는 호출하지 않습니다.');
    if (!targets.includes(id)) targets.push(id);
    text=text.slice(m[0].length);
  }
  return {targets,text};
}
export const active=['review','queued','offered','working','uncertain'];
export class Room {
  constructor(file=':memory:',{limit=6,mode='manual',enabled=[],now=Date.now}={}){
    check(Number.isInteger(limit)&&limit>=2&&limit<=10,'호출 예산은 2~10입니다.');
    check(['manual','demo'].includes(mode)&&Array.isArray(enabled)&&enabled.every(x=>agents.includes(x)));
    this.mode=mode;
    this.limit=limit;
    this.enabled=new Set(mode==='demo'?agents:enabled);
    this.now=now;
    this.db=new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT);
      CREATE TABLE IF NOT EXISTS log(seq INTEGER PRIMARY KEY, at INTEGER, payload TEXT);
      CREATE TABLE IF NOT EXISTS dedup(actor TEXT, id TEXT, hash TEXT, result TEXT, PRIMARY KEY(actor,id));
      CREATE TABLE IF NOT EXISTS jobs(
        id TEXT PRIMARY KEY, root TEXT, parent TEXT, sender TEXT, target TEXT, prompt TEXT,
        state TEXT, attempts INTEGER DEFAULT 0, deadline INTEGER DEFAULT 0, pass TEXT,
        channel TEXT, created INTEGER, expires INTEGER
      );
      CREATE UNIQUE INDEX IF NOT EXISTS busy ON jobs(target) WHERE state IN ('offered','working','uncertain');
      CREATE INDEX IF NOT EXISTS thread ON jobs(root);
    `);
    this.sql("INSERT OR IGNORE INTO meta VALUES ('mode',?)",mode);
    this.sql("INSERT OR IGNORE INTO meta VALUES ('id',?)",randomUUID());
    this.id=this.one("SELECT v FROM meta WHERE k='id'").v;
    check(this.one("SELECT v FROM meta WHERE k='mode'").v===mode,'시험과 전달 기록은 각각 다른 폴더에 보관하세요.');
    this.change(()=>{
      for (const j of this.all("SELECT * FROM jobs WHERE state IN ('offered','working')")) {
        if (j.state==='offered') this.set(j,j.attempts>=3?'expired':'queued');
        else this.set(j,'uncertain','재시작 전에 수신한 호출입니다. 결과를 확인하세요.');
      }
    });
  }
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
  returns(actor,after=0,since=0){
    check(agents.includes(actor) && Number.isSafeInteger(after)&&after>=0);
    return this.all("SELECT seq,at,payload FROM log WHERE seq>? AND json_extract(payload,'$.type')='return' AND json_extract(payload,'$.recipient')=? AND coalesce(json_extract(payload,'$.assigned'),0)>=? ORDER BY seq LIMIT 100",after,actor,since)
      .map(({seq,at,payload})=>({...JSON.parse(payload),at,seq}));
  }
  get(id){return this.one('SELECT * FROM jobs WHERE id=?',id)}
  view(j){const {pass,deadline,...v}=j;return v}
  set(j,state,reason='',deadline=0,channel=j.channel){
    this.sql("UPDATE jobs SET state=?,deadline=?,channel=?,pass=CASE WHEN ?='working' THEN pass ELSE NULL END WHERE id=?",
      state,deadline,channel,state,j.id);
    this.event({type:'state',job:this.view(this.get(j.id)),reason});
  }
  queue({root,parent=null,sender,targets,prompt,review=false}){
    check(Array.isArray(targets)&&targets.length&&targets.every(id=>agents.includes(id)&&id!==sender),'수신자를 확인하세요.');
    check(validText(prompt),'요청은 1~4000자로 입력하세요.');
    const to=[...new Set(targets)];
    const used=this.one('SELECT count(*) n FROM jobs WHERE root=?',root).n;
    if(used+to.length>this.limit){
      this.event({type:'blocked',root,parent,sender,targets:to,text:prompt,reason:'호출 예산을 초과해 다음 요청을 보류했습니다.'});
      return [];
    }
    const ids=[];
    for(const target of to) {
      const id=randomUUID(),state=review?'review':'queued';
      this.sql('INSERT INTO jobs(id,root,parent,sender,target,prompt,state,created,expires) VALUES(?,?,?,?,?,?,?,?,?)',
        id,root,parent,sender,target,prompt,state,this.now(),this.now()+86400000);
      this.event({type:'state',job:this.view(this.get(id)),reason:''});
      ids.push(id);
    }
    return ids;
  }
  command(actor,c,via='worker'){
    check(actor==='user'||agents.includes(actor));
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
    if (c.op==='post') {
      check(validText(c.text),'본문은 1~4000자로 입력하세요.');
      if(!user){
        check(this.enabled.has(actor));
        const recent=this.one("SELECT count(*) n FROM jobs WHERE sender=? AND parent IS NULL AND created>?",actor,this.now()-60000);
        check(recent.n<3,'새 호출은 분당 3건까지입니다.');
        check(Array.isArray(c.to)&&c.to.length===1,'새 작업은 한 명에게만 요청할 수 있습니다.');
      }
      const {text,targets}=user?parseMention(c.text):{text:c.text,targets:c.to};
      check(validText(text),'호출할 내용을 적어 주세요.');
      const root=randomUUID();
      this.event({type:'post',root,sender:actor,text,targets,via:user?'user':via});
      return {root,jobs:targets.length?this.queue({root,sender:actor,targets,prompt:text,review:!user}):[]};
    }
    if (c.op==='stop'){
      check(user);
      let n=0;
      for(const j of this.all("SELECT * FROM jobs WHERE state IN ('queued','review','offered','working','uncertain')")){
        if(!c.root||j.root===c.root){this.set(j,'cancelled','사용자 중지');n++}
      }
      return {cancelled:n};
    }
    check(typeof c.job==='string');
    const j=this.get(c.job);
    check(j && (user||j.target===actor) && active.includes(j.state),'이미 닫혔거나 접근할 수 없는 호출입니다.');
    if(c.op==='cancel'){check(user);this.set(j,'cancelled','사용자 취소');return {}}
    check(j.expires>this.now(),'호출이 만료되었습니다.');
    if(c.op==='approve'){
      check(user&&j.state==='review');
      this.set(j,'queued','사용자 전달 승인');
      return {};
    }
    if(c.op==='take'){
      check(user&&j.state==='queued'&&this.next(j.target)?.id===j.id,'앞선 요청을 먼저 처리하세요.');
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
    if(c.share!=null&&c.share!==''){
      check(j.sender!=='user'&&validText(c.share,2000)&&['progress','finish'].includes(c.op));
      this.event({type:'return',assigned:j.created,root:j.root,jobId:j.id,sender:j.target,recipient:j.sender,text:c.share,stage:c.op,via:user?'manual':via});
    }
    if(c.op==='progress'){
      check(validText(c.text,1000));
      this.event({type:'progress',root:j.root,jobId:j.id,sender:j.target,text:c.text,via:user?'manual':via});
      return {};
    }
    check(c.op==='finish'&&validText(c.text),'답을 1~4000자로 입력하세요.');
    const to=c.to??[];
    check(Array.isArray(to));
    this.event({type:'result',root:j.root,jobId:j.id,sender:j.target,text:c.text,via:user?'manual':via,targets:to});
    this.set(j,'done');
    const jobs=to.length?this.queue({root:j.root,parent:j.id,sender:j.target,targets:to,prompt:c.prompt,
      review:this.mode!=='demo'||user}):[];
    return {root:j.root,jobs};
  }
  next(target){
    if(this.one("SELECT 1 FROM jobs WHERE target=? AND state IN ('offered','working','uncertain')",target)) return;
    return this.one("SELECT * FROM jobs WHERE target=? AND state='queued' AND expires>? ORDER BY rowid LIMIT 1",target,this.now());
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
  delivery(j){return {job:j.id,root:j.root,parent:j.parent,from:j.sender,recipient:j.target,prompt:j.prompt,attempt:j.attempts}}
  issue(id){
    const j=this.get(id);
    check(j&&j.state==='queued'&&this.next(j.target)?.id===id,'이 호출은 링크를 만들 수 없습니다.');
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
