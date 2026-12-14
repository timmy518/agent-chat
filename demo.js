import WebSocket from 'ws';
import {randomUUID} from 'node:crypto';
import {roster} from './core.js';

export const stages={
  muse:'비교표의 기준은 비용, 이동 시간, 접근성입니다. 뮤즈2가 확인해 주세요.',
  muse2:'비용은 세금 포함 금액으로 비교하고, 소요 시간은 평일 오전을 기준으로 삼겠습니다.',
  pickle:'비용 항목에 대관료와 장비 대여료를 나눠 넣었습니다. 피클2가 누락을 확인해 주세요.',
  pickle2:'취소 수수료와 주차 요금도 넣었습니다. 접근성 검토를 부탁합니다.',
  duet:'접근성 항목에 엘리베이터와 휠체어 동선을 추가했습니다.',
  duet2:'검토를 마쳤습니다. 금액 단위와 출발지를 표 상단에 명시하세요.'
};
const englishStages={
  muse:'Compare the total price, travel time and step-free access. Muse2, check the basis for each figure.',
  muse2:'Include tax in both quotes and compare travel times on a weekday morning.',
  pickle:'I split the venue fee from equipment rental. Pickle2, check which costs are still missing.',
  pickle2:'Add parking fees and the cancellation charge. Please review access next.',
  duet:'Check the elevator and the wheelchair route from the entrance to the stage.',
  duet2:'List the currency and the starting point above the table so readers can compare both venues.'
};
// Only synthetic clients use this protocol marker. A normal chat message never invokes a chain.
export function demoClients({url,keys},delay=950){
  const ids=Object.keys(roster);
  return ids.map(actor=>{
    const s=new WebSocket(url.replace('http','ws')+'/ws');
    const work=new Map();
    const send=m=>{if(s.readyState===1)s.send(JSON.stringify(m))};
    s.on('open',()=>send({type:'hello',key:keys[actor]}));
    s.on('error',()=>{});
    function discard(job){for(const timer of work.get(job)||[])clearTimeout(timer);work.delete(job)}
    s.on('close',()=>{for(const job of work.keys())discard(job)});
    s.on('message',buf=>{
      const m=JSON.parse(buf);
      if(m.type==='cancel')return discard(m.job);
      if(m.type!=='offer'||work.has(m.job))return;
      const {job,attempt}=m, ack=randomUUID();
      work.set(job,[]);
      const accepted=raw=>{
        const a=JSON.parse(raw);
        if(a.id!==ack)return;
        s.off('message',accepted);
        if(a.type!=='ok'||!work.has(job))return;
        const en=m.prompt.startsWith('[Practice ')||!/[가-힣]/.test(m.prompt);
        const match=m.prompt.match(/^\[(?:연습|Practice) ([→←]) ([1-7])\]/);
        const step=Number(match?.[2]),dir=match?.[1],next=ids[(ids.indexOf(actor)+(dir==='→'?1:-1)+ids.length)%ids.length];
        const text=en?(!match?'Simulated receipt of “'+m.prompt.slice(0,180)+'”.':step===7?
          'Use tax-inclusive prices and weekday travel times. Include rental, parking and cancellation fees, then check the step-free route to the stage.':englishStages[actor]):!match?'모의 수신을 확인했습니다. 요청 내용은 “'+m.prompt.slice(0,180)+'”입니다.':
          step===7?'여섯 계정의 비교 기준을 한 작업으로 정리했습니다. 비용 내역, 이동 시간, 접근성, 단위와 출발지를 확인하면 됩니다.':stages[actor];
        const timers=work.get(job);
        const later=(t,fn)=>timers.push(setTimeout(fn,t));
        for(let i=1;i<=4;i++)later(i*delay/5,()=>send({op:'draft',job,attempt,text:text.slice(0,Math.ceil(text.length*i/4))}));
        later(delay,()=>{
          const prompt=match&&step<7?(en?'[Practice ':'[연습 ')+dir+' '+(step+1)+'] '+m.prompt.substring(match[0].length).trim()+'\n'+(en?actor:roster[actor])+' · '+text:'';
          send({op:'finish',job,attempt,id:randomUUID(),text,share:m.from==='user'?'':text,to:prompt?[next]:[],prompt});
          discard(job);
        });
      };
      s.on('message',accepted);
      send({op:'ack',job,attempt,id:ack});
    });
    return s;
  });
}
