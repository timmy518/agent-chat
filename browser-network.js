import {createServer} from 'node:http';
import {createConnection} from 'node:net';
import {once} from 'node:events';
import {lookup} from 'node:dns/promises';
import {BlockList,isIP} from 'node:net';
import {randomUUID} from 'node:crypto';
import {check} from './core.js';

const v4=new BlockList(),v6=new BlockList();
for(const group of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12',
  '192.0.0.0/24','192.0.2.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24',
  '224.0.0.0/3','::/3','2001:db8::/32','2002::/16','4000::/2','8000::/1']){
  const [ip,prefix]=group.split('/');
  if(isIP(ip)===6)v6.addSubnet(ip,Number(prefix),'ipv6');else v4.addSubnet(ip,Number(prefix));
}
export function publicSite(raw){
  check(typeof raw==='string'&&raw.length<=2048);
  const u=new URL(raw);
  check(u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&u.hostname.includes('.')&&
    !isIP(u.hostname)&&!/(^|\.)(localhost|local|internal|home|lan)\.?$/i.test(u.hostname));
  return u;
}
function routable(ips){
  return ips.length>0&&ips.every(({address,family})=>isIP(address)===family&&
    (family===6?!v6.check(address,'ipv6'):family===4&&!v4.check(address)));
}
export async function publicAddresses(host,resolve=lookup){
  const ips=await resolve(host,{all:true});
  check(routable(ips));
  return ips;
}
export async function publicHost(host,resolve=lookup){
  return routable(await resolve(host,{all:true}));
}

// A route handler can miss redirect targets. Make a second check at the socket
// boundary. Only a single temporary context can ask for a TLS tunnel. The
// destination is a checked numeric address, TLS stays end to end in Chrome.
export async function browserNetwork(resolve=lookup,{offline=false}={}){
  const cache=new Map(),sockets=new Set();
  let closed=false;
  async function addresses(host){
    const prior=cache.get(host);
    if(prior&&prior.until>Date.now())return prior.task;
    if(cache.size>200)cache.clear();
    const task=Promise.resolve().then(()=>resolve(host,{all:true})).then(ips=>routable(ips)?ips:[]).catch(()=>[]);
    cache.set(host,{until:Date.now()+30000,task});
    return task;
  }
  const allowed=async raw=>(await addresses(publicSite(raw).hostname)).length>0;
  const username='session',password=randomUUID();
  const auth='Basic '+Buffer.from(username+':'+password).toString('base64');
  const server=createServer((req,res)=>{res.writeHead(403);res.end()});
  function track(socket){
    sockets.add(socket);
    socket.on('error',()=>socket.destroy());
    socket.once('close',()=>sockets.delete(socket));
  }
  server.on('connection',track);
  server.on('connect',async(req,client,head)=>{
    try{
      if(req.headers['proxy-authorization']!==auth){
        client.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="session"\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      check(!offline&&!closed&&sockets.size<500&&/^[a-z0-9.-]+:443$/i.test(req.url));
      const host=publicSite('https://'+req.url).hostname;
      const ips=await addresses(host);
      check(ips.length&&!closed&&!client.destroyed);
      const peer=createConnection({host,port:443,autoSelectFamily:true,
        lookup:(_name,options,done)=>options.all?done(null,ips):done(null,ips[0].address,ips[0].family)});
      track(peer);
      client.once('close',()=>peer.destroy());peer.once('close',()=>client.destroy());
      peer.setTimeout(12000,()=>peer.destroy());
      peer.once('connect',()=>{
        peer.setTimeout(0);
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if(head.length)peer.write(head);
        peer.pipe(client);client.pipe(peer);
      });
    }catch{client.destroy()}
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  return {
    allowed,proxy:{server:'http://127.0.0.1:'+server.address().port,username,password,bypass:'<-loopback>'},
    close(){
      if(closed)return;
      closed=true;server.close();cache.clear();
      for(const s of sockets)s.destroy();
    }
  };
}
