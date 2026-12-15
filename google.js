// A separate desktop OAuth grant per product. Drive metadata is used to find
// documents by name. Only the selected product can fetch their contents.
import {check} from './core.js';
const fileTypes={sheets:'spreadsheet',docs:'document',slides:'presentation'};
const mime='application/vnd.google-apps.';
const drive='https://www.googleapis.com/drive/v3/files';
const sheets='https://sheets.googleapis.com/v4/spreadsheets';
const docs='https://docs.googleapis.com/v1/documents';
const slides='https://slides.googleapis.com/v1/presentations';
const calendar='https://www.googleapis.com/calendar/v3/calendars/primary/events';
const tasks='https://tasks.googleapis.com/tasks/v1/lists/@default/tasks';
const people='https://people.googleapis.com/v1/people';
export const gmail='https://gmail.googleapis.com/gmail/v1/users/me';
const scopes={sheets:'spreadsheets',docs:'documents',slides:'presentations',drive:'drive',
  calendar:'calendar.events',tasks:'tasks',contacts:'contacts',gmail:'gmail'};
export const googleServices=Object.keys(scopes);
export function googleScopes(service,write){
  check(googleServices.includes(service));
  const selected=service==='gmail'?['gmail.readonly',...(write?['gmail.compose']:[])]:
    service==='drive'?['drive.readonly',...(write?['drive.file']:[])]:
    [scopes[service]+(write?'':'.readonly'),...(Object.hasOwn(fileTypes,service)?['drive.metadata.readonly']:[])];
  return selected.map(s=>'https://www.googleapis.com/auth/'+s);
}
const query=(url,params)=>url+'?'+new URLSearchParams(params);
const cut=(s,n=400)=>String(s||'').replace(/\0/g,'').slice(0,n);
const time=t=>t?.dateTime||t?.date||'';
const contactFields='names,emailAddresses,phoneNumbers,organizations';
const contactInfo=p=>[...(p.emailAddresses||[]),...(p.phoneNumbers||[]),...(p.organizations||[])].map(v=>v.value||v.name).filter(Boolean).join(' · ');
export async function googleSearch(service,q,get){
  const all=q==='*';
  switch(service){
    case 'calendar':{
      const data=await get(query(calendar,{...(all?{}:{q}),singleEvents:true,orderBy:'startTime',
        timeMin:new Date().toISOString(),maxResults:20}));
      return (data.items||[]).map(e=>({id:e.id,title:cut(e.summary||'—'),detail:cut([time(e.start),e.location].filter(Boolean).join(' · '))}));
    }
    case 'tasks':{
      const data=await get(query(tasks,{maxResults:100,showCompleted:false}));
      return (data.items||[]).filter(t=>all||[t.title,t.notes].join(' ').toLowerCase().includes(q.toLowerCase()))
        .slice(0,20).map(t=>({id:t.id,title:cut(t.title),detail:cut(t.due)}));
    }
    case 'contacts':{
      const url=term=>query(people+':searchContacts',{query:term,readMask:contactFields,pageSize:15});
      await get(url(''));
      const data=await get(url(q));
      return (data.results||[]).map(({person:p})=>({id:p.resourceName.split('/').at(-1),
        title:cut(p.names?.[0]?.displayName||'—'),detail:cut(contactInfo(p))}));
    }
    default:{
      check(service==='drive'||Object.hasOwn(fileTypes,service));
      const filters=['trashed = false'];
      if(!all)filters.push("name contains '"+q.replace(/\\/g,'\\\\').replace(/'/g,"\\'")+"'");
      if(service!=='drive')filters.push("mimeType = '"+mime+fileTypes[service]+"'");
      const data=await get(query(drive,{q:filters.join(' and '),pageSize:15,orderBy:'modifiedTime desc',
        supportsAllDrives:true,includeItemsFromAllDrives:true,fields:'files(id,name,mimeType,modifiedTime)'}));
      return (data.files||[]).map(f=>({id:f.id,title:cut(f.name),detail:cut(f.mimeType+' · '+f.modifiedTime)}));
    }
  }
}
function textRuns(value,out=[]){
  if(!value||typeof value!=='object')return out;
  if(typeof value.textRun?.content==='string')out.push(value.textRun.content);
  else for(const child of Object.values(value))textRuns(child,out);
  return out;
}
export function sheetRange(range){
  check(typeof range==='string'&&range.length<=180&&!/[\x00-\x1f\x7f]/.test(range)&&
    /^(?:(?:'(?:[^']|'')+'|[^'!:]+)!)?[A-Za-z]{1,3}[1-9]\d{0,6}(?::[A-Za-z]{1,3}[1-9]\d{0,6})?$/.test(range));
  return encodeURIComponent(range);
}
export async function googleRead(service,id,range,get){
  let text='',partial=false;
  switch(service){
    case 'sheets':{
      const root=sheets+'/'+id;
      const info=await get(query(root,{fields:'sheets(properties(title))'}));
      const names=info.sheets.map(s=>s.properties.title);
      const a1=range??'A1:Z50';
      const data=await get(root+'/values/'+sheetRange(a1));
      const rows=data.values||[];
      text=JSON.stringify({tabs:names,range:data.range||a1,values:rows});
      return {text:text.slice(0,10000),partial:text.length>10000,range:data.range||a1};
    }
    case 'docs':{
      const data=await get(docs+'/'+id+'?includeTabsContent=true');
      text=textRuns(data.tabs||data.body).join('');break;
    }
    case 'slides':{
      const data=await get(slides+'/'+id);
      text=(data.slides||[]).map((s,i)=>'['+(i+1)+'] '+textRuns(s.pageElements).join('')).join('\n');break;
    }
    case 'drive':{
      const url=drive+'/'+id;
      const f=await get(query(url,{fields:'name,mimeType,description,webViewLink,modifiedTime',supportsAllDrives:true}));
      const format={document:'text/plain',presentation:'text/plain',spreadsheet:'text/csv'}[f.mimeType?.slice(mime.length)];
      text=JSON.stringify(f);
      if(f.mimeType?.startsWith(mime)&&format){
        text+='\n'+await get(query(url+'/export',{mimeType:format}),true);
        partial=format==='text/csv';
      }else if(/^(?:text\/|application\/json$)/.test(f.mimeType))text+='\n'+await get(url+'?alt=media&supportsAllDrives=true',true);
      else partial=true;
      break;
    }
    case 'calendar':{
      const e=await get(calendar+'/'+id);
      text=[e.summary,time(e.start),time(e.end),e.location,e.description,e.htmlLink].filter(Boolean).join('\n');break;
    }
    case 'tasks':{
      const t=await get(tasks+'/'+id);
      text=[t.title,t.due,t.status,t.notes].filter(Boolean).join('\n');break;
    }
    case 'contacts':{
      const p=await get(query(people+'/'+id,{personFields:contactFields}));
      text=[p.names?.[0]?.displayName,contactInfo(p)].filter(Boolean).join('\n');break;
    }
    default:check(false);
  }
  return {text:text.slice(0,10000),partial:partial||text.length>10000};
}

// All mutations go through prepareNative first. The exact arguments displayed
// in the review are copied before the server can issue any provider request.
export const nativeOps={
  notion:{append:{text:'Paragraph'},create:{title:'Subpage title'}},
  gmail:{draft:{to:'name@example.com',subject:'Subject',text:'Body'},send:{to:'name@example.com',subject:'Subject',text:'Body'}},
  sheets:{create:{title:'Workbook'},append:{range:'A1:B1',values:[['item',1]]},update:{range:'A1:B1',values:[['item',1]]}},
  docs:{create:{title:'Document'},append:{text:'Paragraph'}},
  slides:{create:{title:'Presentation'},add_slide:{title:'Slide title',text:'Slide body'}},
  drive:{folder:{title:'Folder'}},
  calendar:{create:{title:'Meeting',start:'2030-01-02T10:00:00+09:00',end:'2030-01-02T11:00:00+09:00'}},
  tasks:{create:{title:'Task',notes:'Details'}},
  contacts:{create:{name:'Name',email:'name@example.com'}}
};
export const needsRef=(service,op)=>service==='notion'||['update','append','add_slide'].includes(op);
function email(s){
  check(/^[A-Za-z0-9_+.-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,63}$/.test(s)&&s.length<=254);
}
function message({to,subject,text}){
  email(to);check(!/[\r\n]/.test(subject)&&subject.length<=180);
  const encode=s=>Buffer.from(s).toString('base64');
  const title=Array.from(subject).reduce((a,c)=>{
    if(Buffer.byteLength(a.at(-1)+c)>42)a.push('');
    a[a.length-1]+=c;return a;
  },['']).map(s=>'=?UTF-8?B?'+encode(s)+'?=').join('\r\n ');
  const raw=['To: '+to,'Subject: '+title,'MIME-Version: 1.0','Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64','',encode(text).match(/.{1,76}/g).join('\r\n')].join('\r\n');
  return {raw:Buffer.from(raw).toString('base64url')};
}
export function prepareNative(service,op,args,id){
  check(Object.hasOwn(nativeOps,service)&&Object.hasOwn(nativeOps[service],op));
  const fields=Object.keys(nativeOps[service][op]);
  check(Object.keys(args).length===fields.length);
  for(const name of fields){
    if(name==='values'){
      const rows=args.values;
      check(Array.isArray(rows)&&rows.length>=1&&rows.length<=200&&rows.every(row=>
        Array.isArray(row)&&row.length>0&&row.length<=100&&row.every(v=>typeof v==='boolean'||typeof v==='string'||Number.isFinite(v))));
    }else check(typeof args[name]==='string'&&args[name].trim()&&args[name].length<=(name==='text'?6000:500));
  }
  check(needsRef(service,op)?typeof id==='string'&&/^[\w-]{1,200}$/.test(id):!id);
  const {title,text,range,values}=args;
  const post=(url,body,method='POST')=>({url,body,method});
  switch(service){
    case 'notion':{
      const rich=content=>[{type:'text',text:{content}}];
      if(op==='create')return post('https://api.notion.com/v1/pages',{parent:{page_id:id},properties:{title:{type:'title',title:rich(title)}}});
      check(text.length<=2000);
      return post('https://api.notion.com/v1/blocks/'+id+'/children',{children:[
        {object:'block',type:'paragraph',paragraph:{rich_text:rich(text)}}]},'PATCH');
    }
    case 'gmail':return op==='send'?post(gmail+'/messages/send',message(args)):post(gmail+'/drafts',{message:message(args)});
    case 'sheets':{
      if(op==='create')return post(sheets,{properties:{title}});
      const append=op==='append',url=sheets+'/'+id+'/values/'+sheetRange(range);
      return post(url+(append?':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS':'?valueInputOption=RAW'),
        {range,majorDimension:'ROWS',values},append?'POST':'PUT');
    }
    case 'docs':return op==='create'?post(docs,{title}):post(docs+'/'+id+':batchUpdate',
      {requests:[{insertText:{endOfSegmentLocation:{},text}}]});
    case 'slides':{
      if(op==='create')return post(slides,{title});
      const slide='slide_'+crypto.randomUUID(),shape='box_'+crypto.randomUUID();
      const size=magnitude=>({magnitude,unit:'PT'});
      return post(slides+'/'+id+':batchUpdate',{requests:[
        {createSlide:{objectId:slide,slideLayoutReference:{predefinedLayout:'BLANK'}}},
        {createShape:{objectId:shape,shapeType:'TEXT_BOX',elementProperties:{pageObjectId:slide,
          size:{width:size(600),height:size(300)},transform:{scaleX:1,scaleY:1,translateX:36,translateY:36,unit:'PT'}}}},
        {insertText:{objectId:shape,text:title+'\n'+text,insertionIndex:0}}]});
    }
    case 'drive':return post(drive,{name:title,mimeType:mime+'folder'});
    case 'calendar':{
      for(const date of [args.start,args.end])check(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/.test(date));
      check(Date.parse(args.end)>Date.parse(args.start));
      return post(calendar,{summary:title,start:{dateTime:args.start},end:{dateTime:args.end}});
    }
    case 'tasks':return post(tasks,{title,notes:args.notes});
    case 'contacts':email(args.email);return post(people+':createContact',{names:[{givenName:args.name}],emailAddresses:[{value:args.email}]});
    default:check(false);
  }
}
