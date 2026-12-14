import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {draft,readReply,emailDraft} from '../web/relay.js';
import {roster} from '../core.js';
test('relay templates across all six accounts, email without addressee and no header injection',()=>{
  for(const target of Object.keys(roster)){
    const job={id:randomUUID(),target,prompt:'한글 💬\r\nTo: unexpected@example.invalid'};
    const text=draft(job,roster),mail=emailDraft(job,roster);
    const [header,body]=mail.split('\r\n\r\n');
    assert(!/^To:/mi.test(header));assert.match(header,/X-Unsent: 1/);
    assert.equal(Buffer.from(body,'base64').toString().replace(/\r/g,''),text.replace(/\r/g,''));
    assert.equal(readReply('ROOM/1 '+job.id+'\n본문 @뮤즈',job,roster).to,'');
  }
});
test('only explicit, matching job replies suggest a next call',()=>{
  const job={id:randomUUID(),target:'muse'},first='ROOM/1 '+job.id+'\n답변\nNEXT ';
  assert.deepEqual(readReply(first+'뮤즈2\n공개 부분',job,roster),{text:'답변',to:'muse2',prompt:'공개 부분'});
  for(const s of ['ROOM/1 other\nno',first+'뮤즈\n자기 호출',first+'user\n권한',first+'뮤즈2\n요청\nNEXT 피클',first+'키링\n보류'])
    assert.throws(()=>readReply(s,job,roster));
});
