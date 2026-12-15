// These are starter operations, not claims of full provider API coverage.
// The owner sees the exact routes before configuring any credential.
const get=(name,path,query={})=>({name,path,method:'GET',example:{query}});
const post=(name,path,body)=>({name,path,method:'POST',example:{body}});
const graph='https://graph.microsoft.com/v1.0';
const ms=(label,scope,...routes)=>({label,url:graph,routes,auth:'oauth',oauth:{
  login:'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  token:'https://login.microsoftonline.com/common/oauth2/v2.0/token',scope}});
const api=(label,url,routes,auth='bearer',header)=>({label,url,routes,auth,header});
export const servers={
  learn:{label:'Microsoft Learn',url:'https://learn.microsoft.com/api/mcp',auth:'none'},
  openaidocs:{label:'OpenAI Docs',url:'https://developers.openai.com/mcp',auth:'none'},
  canva:{label:'Canva',url:'https://api.canva.com/connect/v1/mcp'},
  docsend:{label:'Dropbox DocSend',url:'https://docsend.com/mcp'},
  airtablemcp:{label:'Airtable',url:'https://mcp.airtable.com/mcp'},
  slackmcp:{label:'Slack',url:'https://mcp.slack.com/mcp'},
  hubspotmcp:{label:'HubSpot',url:'https://mcp.hubspot.com/'},
  supabase:{label:'Supabase',url:'https://mcp.supabase.com/mcp'},
  notionmcp:{label:'Notion',url:'https://mcp.notion.com/mcp'},
  figmamcp:{label:'Figma',url:'https://mcp.figma.com/mcp'},
  linearmcp:{label:'Linear',url:'https://mcp.linear.app/mcp'},
  atlassian:{label:'Atlassian',url:'https://mcp.atlassian.com/v2/mcp'},
  stripe:{label:'Stripe',url:'https://mcp.stripe.com/'},
  cloudflare:{label:'Cloudflare',url:'https://mcp.cloudflare.com/mcp'},
  githubmcp:{label:'GitHub',url:'https://api.githubcopilot.com/mcp/',auth:'bearer'}
};
export const presets={
  slack:api('Slack','https://slack.com/api',[get('channels','/conversations.list',{limit:20}),
    get('history','/conversations.history',{channel:'CHANNEL_ID',limit:10}),post('message','/chat.postMessage',{channel:'CHANNEL_ID',text:'Message'})]),
  github:api('GitHub','https://api.github.com',[get('search','/search/repositories',{q:'topic:javascript',per_page:10}),
    get('issues','/repos/{owner}/{repo}/issues',{state:'open',per_page:10}),post('create_issue','/repos/{owner}/{repo}/issues',{title:'Issue',body:'Details'})]),
  gitlab:api('GitLab','https://gitlab.com/api/v4',[get('projects','/projects',{membership:true}),get('issues','/projects/{id}/issues')],'header','Private-Token'),
  jira:api('Jira Cloud','https://YOUR-SITE.atlassian.net/rest/api/3',[get('issues','/search/jql',{jql:'assignee = currentUser() ORDER BY updated DESC',fields:'summary,status',maxResults:20}),
    get('issue','/issue/{key}')],'basic'),
  confluence:api('Confluence','https://YOUR-SITE.atlassian.net/wiki/api/v2',[get('pages','/pages',{limit:10}),get('page','/pages/{id}',{'body-format':'storage'})],'basic'),
  linear:api('Linear','https://api.linear.app',[post('graphql','/graphql',{query:'{ viewer { id name } }'})],'header','Authorization'),
  asana:api('Asana','https://app.asana.com/api/1.0',[get('workspaces','/workspaces'),get('projects','/projects',{workspace:'WORKSPACE_ID',limit:20}),get('tasks','/projects/{project}/tasks')]),
  todoist:api('Todoist','https://api.todoist.com/api/v1',[get('projects','/projects'),get('tasks','/tasks'),post('add','/tasks',{content:'Task'})]),
  clickup:api('ClickUp','https://api.clickup.com/api/v2',[get('workspaces','/team'),get('spaces','/team/{team}/space'),get('tasks','/list/{list}/task')],'header','Authorization'),
  trello:api('Trello','https://api.trello.com/1',[get('boards','/members/me/boards'),get('cards','/boards/{id}/cards')],'header','Authorization'),
  dropbox:api('Dropbox','https://api.dropboxapi.com/2',[post('list','/files/list_folder',{path:'',limit:20}),post('search','/files/search_v2',{query:'report'})]),
  box:api('Box','https://api.box.com/2.0',[get('root','/folders/0/items'),get('items','/folders/{id}/items'),get('search','/search',{query:'report'})]),
  figma:api('Figma','https://api.figma.com/v1',[get('file','/files/{key}',{depth:1}),get('comments','/files/{key}/comments')],'header','X-Figma-Token'),
  airtable:api('Airtable','https://api.airtable.com/v0',[get('bases','/meta/bases'),get('records','/{base}/{table}',{maxRecords:20})]),
  hubspot:api('HubSpot','https://api.hubapi.com/crm/v3',[get('contacts','/objects/contacts',{limit:10}),get('companies','/objects/companies',{limit:10})]),
  zoom:api('Zoom','https://api.zoom.us/v2',[get('meetings','/users/me/meetings'),get('meeting','/meetings/{id}')]),
  discord:api('Discord','https://discord.com/api/v10',[get('servers','/users/@me/guilds'),get('channels','/guilds/{id}/channels')],'header','Authorization'),
  kakao:api('Kakao Search','https://dapi.kakao.com/v2/search',[get('web','/web',{query:'Korea'}),get('blog','/blog',{query:'Korea'})],'header','Authorization'),
  youtube:api('YouTube','https://www.googleapis.com/youtube/v3',[get('search','/search',{part:'snippet',q:'music',maxResults:10})],'header','X-Goog-Api-Key'),
  chat:api('Google Chat','https://chat.googleapis.com/v1',[get('spaces','/spaces'),get('messages','/spaces/{space}/messages')]),
  outlook:ms('Outlook Mail','Mail.Read',get('messages','/me/messages',{$top:10,$select:'id,subject,from,receivedDateTime'}),get('message','/me/messages/{id}')),
  mscalendar:ms('Outlook Calendar','Calendars.Read',get('events','/me/events',{$top:20}),get('event','/me/events/{id}')),
  onedrive:ms('OneDrive','Files.Read',get('root','/me/drive/root/children'),get('items','/me/drive/items/{id}/children')),
  teams:ms('Microsoft Teams','Team.ReadBasic.All',get('teams','/me/joinedTeams')),
  onenote:ms('OneNote','Notes.Read',get('notebooks','/me/onenote/notebooks'),get('pages','/me/onenote/pages')),
  sharepoint:ms('SharePoint','Sites.Read.All',get('search','/sites',{search:'intranet'}),get('lists','/sites/{id}/lists')),
  excel:ms('Microsoft Excel','Files.ReadWrite',get('worksheets','/me/drive/items/{id}/workbook/worksheets'),get('tables','/me/drive/items/{id}/workbook/tables')),
  mstodo:ms('Microsoft To Do','Tasks.Read',get('lists','/me/todo/lists'),get('tasks','/me/todo/lists/{id}/tasks'))
};

// Parse local OpenAPI JSON only. Ignore server URLs, security definitions,
// remote references and examples containing data supplied by the spec author.
export function importRoutes(doc,filter=''){
  if(!doc||!(String(doc.openapi).startsWith('3.')||doc.swagger==='2.0')||!doc.paths)throw Error('OpenAPI');
  const routes=[],names=new Set();
  const resolve=o=>{
    if(!o?.$ref)return o;
    if(!/^#\/(?:components\/(?:schemas|parameters|requestBodies)|definitions|parameters)\/[\w.-]+$/.test(o.$ref))return;
    return o.$ref.slice(2).split('/').reduce((p,k)=>p&&Object.hasOwn(p,k)?p[k]:undefined,doc);
  };
  function sample(s,d=0){
    if(d>=3)return '';
    s=resolve(s);
    if(s?.type==='boolean')return false;
    if(['number','integer'].includes(s?.type))return 1;
    if(s?.type==='array')return [sample(s.items,d+1)];
    if(s?.properties)return Object.fromEntries(Object.entries(s.properties).filter(([k])=>
      !s.required?.length||s.required.includes(k)).slice(0,6).map(([k,v])=>[k,sample(v,d+1)]));
    return s?.type==='object'?{}:'';
  }
  for(const [path,methods] of Object.entries(doc.paths)){
    for(const method of ['get','post','put','patch','delete']){
      const op=methods?.[method];if(!op)continue;
      if(!/^\/[a-z0-9._~:@/{}$()-]*$/i.test(path)||path.includes('//')||path.includes('..'))continue;
      let name=String(op.operationId||method+'_'+path).replace(/[^a-zA-Z0-9_.:-]+/g,'_').slice(0,100);
      if(filter&&!((method+' '+path+' '+name).toLowerCase().includes(filter.trim().toLowerCase())))continue;
      if(!name||names.has(name)||['constructor','prototype','__proto__'].includes(name))name=method+'_'+routes.length+'_'+name;
      names.add(name);
      const params=[...(methods.parameters||[]),...(op.parameters||[])].map(resolve).filter(Boolean);
      const query=Object.fromEntries(params.filter(p=>p.in==='query'&&p.required).map(p=>[p.name,sample(p.schema||p)]));
      const schema=resolve(op.requestBody)?.content?.['application/json']?.schema||params.find(p=>p.in==='body')?.schema;
      const example={query};
      if(method!=='get'&&schema)example.body=sample(schema);
      routes.push({name,method:method.toUpperCase(),path,example});
      if(routes.length>100)throw Error('Narrow the path filter');
    }
  }
  if(!routes.length)throw Error('No routes');
  return routes;
}
