import IORedis from "ioredis";
import {randomUUID} from "node:crypto";
import {cloudKey,sealCloud,openCloud} from "./cloud-crypto";
import {readBoundedBody,RequestSecurity} from "./request-security";
import {DomainError} from "../packages/domain";

export const rpcQueue="markbot:cloud:v1:requests",rpcAvatarQueue="markbot:cloud:v1:avatars",rpcReady="markbot:cloud:v1:ready",rpcLock="markbot:cloud:v1:lock";
const replyKey=(id:string)=>"markbot:cloud:v1:reply:"+id;
export const cloudUnavailable=(error:string,status=503)=>Response.json({error},{status,headers:{"Cache-Control":"no-store"}});
export const anonymousConnector=(enabled:boolean)=>Response.json({status:"IDLE",enabled,connections:[],qrAvailable:false,code:null,saved:false,...(!enabled?{reason:"PERSISTENT_CONNECTOR_REQUIRED"}:{})},{headers:{"Cache-Control":"no-store"}});
export const validRpcId=(id:string)=>/^[a-f0-9-]{36}$/.test(id);
export type RpcRequest={url:string;method:string;headers:[string,string][];body?:string;deadline:number};
type RpcResponse={status:number;headers:[string,string][];body:string};
const security=new RequestSecurity(true);
export const rpcRedis=(url:string,blocking=false)=>new IORedis(url,{maxRetriesPerRequest:0,enableOfflineQueue:false,lazyConnect:true,connectTimeout:4000,...(!blocking?{commandTimeout:4000}:{})});
function requestHeaders(request:Request):[string,string][]{
 const result:[string,string][]=[];
 for(const name of ["authorization","content-type","origin","sec-fetch-site","idempotency-key"]){
  const value=request.headers.get(name);if(value)result.push([name,value]);
 }
 const browser=request.headers.get("cookie")?.match(/(?:^|;\s*)(__Host-markbot_cloud=[a-f0-9]{64})(?:;|$)/)?.[1];
 if(browser)result.push(["cookie",browser]);
 return result;
}
export async function callCloudDaemon(request:Request){
 let client:IORedis|undefined,waiter:IORedis|undefined;
 try{
  security.admit(request,"cloud-edge");
  const key=cloudKey(process.env.MARKBOT_CLOUD_KEY,"rpc"),url=process.env.REDIS_URL!;
  client=rpcRedis(url);client.on("error",()=>{});await client.connect();
  if(!await client.get(rpcReady))return new URL(request.url).pathname==="/v1/connector/whatsapp"&&request.method==="GET"?anonymousConnector(false):cloudUnavailable("PERSISTENT_CONNECTOR_REQUIRED");
  const body=request.body?Buffer.from(await readBoundedBody(request,64*1024)).toString("base64"):undefined;
  const id=randomUUID(),payload:RpcRequest={url:request.url,method:request.method,headers:requestHeaders(request),body,deadline:Date.now()+25000};
  const isAvatar=request.method==="GET"&&/^\/v1\/connector\/whatsapp\/groups\/[a-f0-9-]{36}\/avatar$/.test(new URL(request.url).pathname);
  const queued=await client.eval("if redis.call('exists',KEYS[2])==0 or redis.call('llen',KEYS[1])>=32 then return 0 end redis.call('lpush',KEYS[1],ARGV[1]); redis.call('expire',KEYS[1],30); return 1",2,isAvatar?rpcAvatarQueue:rpcQueue,rpcReady,id+":"+sealCloud(key,"request:"+id,payload));
  if(Number(queued)!==1)return cloudUnavailable("CONNECTOR_BUSY",503);
  waiter=rpcRedis(url,true);waiter.on("error",()=>{});await waiter.connect();
  const result=await waiter.brpop(replyKey(id),26);
  if(!result)return cloudUnavailable("CONNECTOR_RESULT_UNCONFIRMED",504);
  const answer=openCloud<RpcResponse>(key,"response:"+id,result[1]);
  return new Response(answer.body?new Uint8Array(Buffer.from(answer.body,"base64")):null,{status:answer.status,headers:answer.headers});
 }catch(error){return error instanceof DomainError?cloudUnavailable(error.message,error.status):cloudUnavailable("CONNECTOR_UNAVAILABLE");}
 finally{waiter?.disconnect();client?.disconnect();}
}
export async function serveRpcMessage(client:IORedis,key:Buffer,message:string,handle:(request:Request)=>Promise<Response>){
 const split=message.indexOf(":"),id=message.slice(0,split);
 if(!validRpcId(id))return;
 let payload:RpcRequest;
 try{payload=openCloud<RpcRequest>(key,"request:"+id,message.slice(split+1));}catch{return;}
 if(!Number.isFinite(payload.deadline)||payload.deadline<Date.now())return;
 if(await client.set("markbot:cloud:v1:seen:"+id,"1","EX",60,"NX")!=="OK")return;
 let response:Response;
 try{response=await handle(new Request(payload.url,{method:payload.method,headers:payload.headers,body:payload.body?new Uint8Array(Buffer.from(payload.body,"base64")):undefined}));}
 catch(error){response=error instanceof DomainError?cloudUnavailable(error.message,error.status):cloudUnavailable("CONNECTOR_REQUEST_FAILED");}
 const bytes=await response.arrayBuffer();
 const answer:RpcResponse=bytes.byteLength>1024*1024?{status:503,headers:[["Content-Type","application/json"]],body:Buffer.from('{"error":"RESPONSE_TOO_LARGE"}').toString("base64")}:{status:response.status,headers:Array.from(response.headers.entries()),body:Buffer.from(bytes).toString("base64")};
 await client.multi().lpush(replyKey(id),sealCloud(key,"response:"+id,answer)).expire(replyKey(id),30).exec();
}
