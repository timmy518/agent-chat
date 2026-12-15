// The original unnumbered IDs belong to slot 1 forever, including in old databases.
export const services=Object.freeze({muse:'뮤즈',pickle:'피클',duet:'클로드듀엣',dot:'ChatGPT Dot',mcp:'MCP'});
export const accountPattern=/^(muse|pickle|duet|dot|mcp)(?:[2-9]|[1-9]\d)?$/;
export const serviceOf=id=>typeof id==='string'?id.match(accountPattern)?.[1]:undefined;
export const mcpOnly=id=>['dot','mcp'].includes(serviceOf(id));
export const accountId=(service,n)=>n===1?service:service+n;
export function accountName(id){
  const service=serviceOf(id);
  if(!service)throw Error('계정 ID를 확인하세요.');
  return services[service]+(id.slice(service.length)||'1');
}
export function directory(ids){
  return Object.freeze(Object.fromEntries([...new Set(ids)].map(id=>[id,accountName(id)])));
}
export const roster=directory(['muse','pickle','duet'].flatMap(id=>[id,id+'2']));
export function resolveName(value,names=roster){
  const name=value.trim().replace(/^@/,'').toLowerCase().replace(/^(?:claude\s*duet|클로드\s*듀엣|듀엣)/u,'duet')
    .replace(/^(?:(?:chat\s*)?gpt\s*(?:dot|닷)|(?:챗\s*)?지피티\s*닷|닷)/u,'dot');
  for(const [key,label] of Object.entries(services)){
    if(!name.startsWith(key)&&!name.startsWith(label))continue;
    const suffix=name.slice(name.startsWith(key)?key.length:label.length);
    const id=key+(suffix==='1'?'':suffix);
    if(serviceOf(id)&&Object.hasOwn(names,id))return id;
  }
}
