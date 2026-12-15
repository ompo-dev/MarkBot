import {openDb} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {buildApp} from "../apps/api/index";
import {InventoryMemo} from "../packages/pricing/cache";
import {DistributedAdmission} from "./distributed-admission";
import {ReadSide} from "../packages/db/read-side";
import {WorkerLease} from "../packages/db/redis";
import {RequestSecurity} from "./request-security";
import {anonymousConnector,callCloudDaemon,rpcRedis,rpcReady} from "./cloud-rpc";
import {DomainError} from "../packages/domain";
import type {DashboardAuthorize} from "./next-dashboard-cache";
let application:Promise<Awaited<ReturnType<typeof initialize>>>|undefined;
const cacheSecurity=new RequestSecurity(true);
const unavailable=(error:string,status=503)=>Response.json({error},{status,headers:{"Cache-Control":"no-store"}});
export function cloudConfiguration(env:Record<string,string|undefined>){
 return env.MARKBOT_MODE==="cloud-sandbox"&&env.MARKBOT_DB_MANAGED_SCHEMA==="true"&&!!env.DATABASE_URL&&!!env.MARKBOT_DB_CA_PEM&&!!env.REDIS_URL&&env.MARKBOT_CONNECTOR_LAB!=="true"&&env.MARKBOT_LOCAL_QR!=="true";
}
async function initialize(){
 if(!cloudConfiguration(process.env))throw Error("CLOUD_CONFIGURATION_REQUIRED");
 const db=await openDb(),memo=new InventoryMemo(process.env.REDIS_URL);
 const distributed=new DistributedAdmission(process.env.REDIS_URL!);
 const lease=new WorkerLease(process.env.REDIS_URL!);
 const reads=new ReadSide(db);
 try{
  await distributed.connect();
  if(await lease.ping()!=="PONG")throw Error("REDIS_UNAVAILABLE");
  const market=new Market(db,undefined,undefined,memo);
  return {app:buildApp(market,undefined,lease,undefined,reads,undefined,new RequestSecurity(true),distributed),market,distributed};
 }catch(e){distributed.close();lease.close();memo.close();await reads.close();await db.close();throw e;}
}
const getApplication=()=>application??=initialize().catch(e=>{application=undefined;throw e;});
const authorizeDashboard:DashboardAuthorize=async(request,token,localOnly)=>{
 cacheSecurity.admit(request,"dashboard-edge");
 const {market,distributed}=await getApplication(),path=new URL(request.url).pathname;
 await distributed.take("global",4000,5000);
 const charged=cacheSecurity.beforeAuth("dashboard-edge",token,false,path);
 if(!charged)await distributed.take("unknown-auth",300,600);
 else await distributed.account(charged,false,path);
 let actor;try{actor=await market.actor(token,localOnly);}catch(e){if(e instanceof DomainError&&e.status===401)cacheSecurity.authFailure("dashboard-edge",token);throw e;}
 cacheSecurity.authSuccess(token,actor.id);
 if(charged!==actor.id){cacheSecurity.account(actor.id,false,path);await distributed.account(actor.id,false,path);}
 return actor;
};
export async function cloudHandle(request:Request,cache?: (request:Request,authorize:DashboardAuthorize,origin:()=>Promise<Response>)=>Promise<Response>){
 const path=new URL(request.url).pathname;
 // Serverless instances never start live sockets, local onboarding,
 // real payment webhooks, or ephemeral filesystem media storage.
 if(path.startsWith("/v1/local/")||path.startsWith("/webhooks/")||path.startsWith("/r/"))return unavailable("CLOUD_FEATURE_DISABLED",403);
 if(path.startsWith("/v1/media")||path.includes("/creative-media/")||path.includes("/pix-settings"))return unavailable("PERSISTENT_STORAGE_REQUIRED");
 if(path.startsWith("/v1/")&&process.env.MARKBOT_CLOUD_KEY&&cloudConfiguration(process.env)){
  // Do not capture a NextRequest proxy inside the framework's cache scope.
  if(cache&&request.method==="GET"){const safeRequest=new Request(request.url,{method:"GET",headers:new Headers(request.headers)});return cache(safeRequest,authorizeDashboard,()=>callCloudDaemon(safeRequest));}
  return callCloudDaemon(request);
 }
 // Anonymous visitors can discover pairing availability without learning any
 // account state. A serverless deployment cannot create a persistent socket.
 if(path==="/v1/connector/whatsapp"&&request.method==="GET"&&!request.headers.has("authorization"))return anonymousConnector(false);
 if(path.startsWith("/v1/connector/whatsapp")&&request.method!=="GET")return unavailable("PERSISTENT_CONNECTOR_REQUIRED");
 if(path!=="/health"&&!path.startsWith("/v1/"))return unavailable("NOT_FOUND",404);
 try{
  const response=await (await getApplication()).app.handle(request);
  if(path==="/health"&&response.ok&&process.env.MARKBOT_CLOUD_KEY){
   const redis=rpcRedis(process.env.REDIS_URL!);redis.on("error",()=>{});
   let connectorReady=false;try{await redis.connect();connectorReady=!!await redis.get(rpcReady);}catch{}finally{redis.disconnect();}
   return Response.json({...await response.json(),realWhatsApp:connectorReady,connectorReady},{headers:{"Cache-Control":"no-store"}});
  }
  return response;
 }catch(e){console.error("Cloud application unavailable",e instanceof Error?e.name:"unknown");return unavailable("CLOUD_CONFIGURATION_OR_DEPENDENCY_UNAVAILABLE");}
}
