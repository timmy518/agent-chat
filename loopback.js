import {randomInt} from 'node:crypto';

// An OS-assigned port on Windows can be rejected by Chrome and fetch (e.g.
// 10080). For automatic allocation choose from the dynamic/private range.
export async function bindLoopback(server,port=0){
  for(let i=0;;i++){
    try{
      await new Promise((resolve,reject)=>{
        const done=()=>{server.off('error',fail);resolve()};
        const fail=error=>{server.off('listening',done);reject(error)};
        server.once('error',fail);
        server.listen(port===0?randomInt(49152,65536):port,'127.0.0.1',done);
      });
      return 'http://127.0.0.1:'+server.address().port;
    }catch(error){
      if(port!==0||i>=9||!['EACCES','EADDRINUSE'].includes(error.code))throw error;
    }
  }
}
