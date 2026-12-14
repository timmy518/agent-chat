import {duetURL} from './protocol.js';
import {attach} from './duet.js';

// Only an action click grants access. Never look up a different active tab.
chrome.action.onClicked.addListener(async tab=>{
  let target='invalid';
  if(duetURL(tab.url)&&Number.isInteger(tab.id)&&tab.status==='complete'&&!tab.pendingUrl){
    try{
      const name=crypto.randomUUID();
      const [frame]=await chrome.scripting.executeScript({
        target:{tabId:tab.id,frameIds:[0]},world:'ISOLATED',func:attach,args:[tab.url,name]
      });
      if(frame.frameId===0&&frame.documentId&&frame.result==='ok')
        target=[tab.id,frame.documentId,name].join('/');
      else if(frame.result==='busy')target='busy';
    }catch{/* The tab may have closed or lost its temporary permission. */}
  }
  // No page address, pairing code or prompt goes in this URL.
  await chrome.windows.create({type:'popup',width:452,height:540,
    url:chrome.runtime.getURL('panel.html')+'#'+target});
});
