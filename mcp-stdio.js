// One process per local connector. No credentials, task history or configuration
// files are read. Preserve the SDK's newline-delimited messages in both directions.
import WebSocket,{createWebSocketStream} from 'ws';
const port=Number(process.argv[2]);
if(!Number.isInteger(port)||port<1||port>65535)throw Error('Usage: node mcp-stdio.js <local hub port>');
const ws=new WebSocket('ws://127.0.0.1:'+port+'/mcp-stdio',{
  handshakeTimeout:3500,followRedirects:false,perMessageDeflate:false,maxPayload:4194304
});
const stream=createWebSocketStream(ws);
function stop(){
  process.stdin.unpipe(stream);
  process.stdin.pause();
  ws.terminate();
}
ws.on('error',()=>{process.exitCode=1;console.error('Open Agent Chat with --mcp-local and check the port.')});
ws.once('close',stop);
for(const io of [process.stdin,process.stdout,stream])io.on('error',stop);
process.stdin.pipe(stream).pipe(process.stdout);
