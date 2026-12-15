import {requireThat} from "../../packages/domain";

export type AvatarImage={bytes:Uint8Array;mime:string};
const maxBytes=256*1024;
function avatarMime(bytes:Uint8Array){
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg";
 if(bytes.length>=8&&Buffer.from(bytes.subarray(0,8)).toString("hex")==="89504e470d0a1a0a")return "image/png";
 if(bytes.length>=12&&Buffer.from(bytes.subarray(0,4)).toString()==="RIFF"&&Buffer.from(bytes.subarray(8,12)).toString()==="WEBP")return "image/webp";
 return null;
}
export async function fetchGroupAvatar(source:string,fetcher:(url:URL,options:RequestInit)=>Promise<Response>=fetch):Promise<AvatarImage>{
 const url=new URL(source);
 requireThat(url.protocol==="https:"&&!url.username&&!url.password&&!url.port&&(url.hostname==="whatsapp.net"||url.hostname.endsWith(".whatsapp.net")||url.hostname==="whatsapp.com"||url.hostname.endsWith(".whatsapp.com")),"AVATAR_SOURCE_NOT_ALLOWED",404);
 const response=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(4000),headers:{Accept:"image/jpeg,image/png,image/webp"}});
 requireThat(response.ok&&response.body,"AVATAR_NOT_AVAILABLE",404);
 const size=Number(response.headers.get("content-length")??0);
 if(size>maxBytes){await response.body.cancel();requireThat(false,"AVATAR_TOO_LARGE",404);}
 const reader=response.body.getReader(),chunks:Uint8Array[]=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>maxBytes){await reader.cancel();requireThat(false,"AVATAR_TOO_LARGE",404);}chunks.push(value);}}finally{reader.releaseLock();}
 const bytes=new Uint8Array(Buffer.concat(chunks)),mime=avatarMime(bytes);
 requireThat(mime,"AVATAR_NOT_AVAILABLE",404);
 return {bytes,mime};
}
