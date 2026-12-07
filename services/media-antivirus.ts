import {createConnection} from "node:net";
import {DomainError} from "../packages/domain";
let active=0;
// Optional local scanner, never upload media to an external scanning service.
// If a scanner is required, no file is accepted on scanner failure.
export async function scanMedia(bytes:Buffer, socketPath=process.env.MARKBOT_CLAMD_SOCKET){
 if(!socketPath){
  if(process.env.MARKBOT_ANTIVIRUS_REQUIRED==="true")throw new DomainError("MEDIA_SCANNER_UNAVAILABLE",503);
  return;
 }
 if(!socketPath.startsWith("/")||active>=2)throw new DomainError("MEDIA_SCANNER_UNAVAILABLE",503);
 active++;
 try{
  await new Promise<void>((resolve,reject)=>{
   const s=createConnection({path:socketPath});
   let response="",finished=false,sentComplete=false;
   const timer=setTimeout(()=>finish(new DomainError("MEDIA_SCANNER_UNAVAILABLE",503)),10000);
   function finish(error?:Error){if(finished)return;finished=true;clearTimeout(timer);s.destroy();error?reject(error):resolve();}
   s.on("error",()=>finish(new DomainError("MEDIA_SCANNER_UNAVAILABLE",503)));
   s.on("close",()=>finish(new DomainError("MEDIA_SCANNER_UNAVAILABLE",503)));
   s.on("data",chunk=>{
    response+=chunk.toString("utf8");
    if(response.length>1024)return finish(new DomainError("MEDIA_SCANNER_UNAVAILABLE",503));
    if(response.includes("\0")){
     const answer=response.split("\0")[0];
     if(answer==="stream: OK"&&sentComplete)finish();
     else if(answer.endsWith(" FOUND"))finish(new DomainError("MEDIA_SCAN_REJECTED",400));
     else finish(new DomainError("MEDIA_SCANNER_UNAVAILABLE",503));
    }
   });
   s.once("connect",async()=>{
    try{
     s.write("zINSTREAM\0");
     const chunkSize=65536;
     for(let i=0;i<bytes.length&&!finished;i+=chunkSize){
      const part=bytes.subarray(i,i+chunkSize),header=Buffer.alloc(4);header.writeUInt32BE(part.length);
      await new Promise<void>((ok,fail)=>s.write(Buffer.concat([header,part]),e=>e?fail(e):ok()));
     }
     if(!finished){sentComplete=true;s.write(Buffer.alloc(4));}
    }catch{finish(new DomainError("MEDIA_SCANNER_UNAVAILABLE",503));}
   });
  });
 }finally{active--;}
}
