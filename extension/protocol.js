export function duetURL(value){
  try{
    const u=new URL(value);
    return u.origin==='https://claude.ai'&&!u.username&&!u.password&&/^\/duet(?:\/|$)/.test(u.pathname);
  }catch{return false}
}

export function parseCode(value){
  if(typeof value!=='string'||value.length>64)return;
  const m=/^AC(W?)1:([1-9]\d{0,4}):(duet(?:[2-9]|[1-9]\d)?):([A-Za-z0-9_-]{43})$/.exec(value);
  if(m&&Number(m[2])<=65535)return {port:Number(m[2]),agent:m[3],token:m[4],...(m[1]?{wakeOnly:true}:{})};
}

export function validId(id){
  return typeof id==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
}

export function validAsk({body,marker}){
  return typeof marker==='string'&&/^AC[a-f0-9]{24}$/.test(marker)&&
    typeof body==='string'&&body.length<=100000&&body.includes(marker)&&
    !/[\p{Cc}\u2028\u2029]/u.test(body);
}

export function validLine(line,marker){
  const start=marker+' ',end=' END'+marker;
  return typeof line==='string'&&line.length<25000&&line.startsWith(start)&&line.endsWith(end)&&
    !/[\p{Cc}\u2028\u2029]/u.test(line)&&!!line.slice(start.length,-end.length).trim();
}
