import {openDb} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {buildApp} from "../apps/api/index";
import {InventoryMemo} from "../packages/pricing/cache";
import {DistributedAdmission} from "./distributed-admission";
import {ReadSide} from "../packages/db/read-side";
import {WorkerLease} from "../packages/db/redis";
import {RequestSecurity} from "./request-security";
import {anonymousConnector,callCloudDaemon,rpcRedis,rpcReady} from "./cloud-rpc";
let application:Promise<ReturnType<typeof buildApp>>|undefined;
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
  return buildApp(new Market(db,undefined,undefined,memo),undefined,lease,undefined,reads,undefined,new RequestSecurity(true),distributed);
 }catch(e){distributed.close();lease.close();memo.close();await reads.close();await db.close();throw e;}
}
export async function cloudHandle(request:Request){
 const path=new URL(request.url).pathname;
 // Serverless instances never start live sockets, local onboarding,
 // real payment webhooks, or ephemeral filesystem media storage.
 if(path.startsWith("/v1/local/")||path.startsWith("/webhooks/")||path.startsWith("/r/"))return unavailable("CLOUD_FEATURE_DISABLED",403);
 if(path.startsWith("/v1/media")||path.includes("/creative-media/")||path.includes("/pix-settings"))return unavailable("PERSISTENT_STORAGE_REQUIRED");
 if(path.startsWith("/v1/")&&process.env.MARKBOT_CLOUD_KEY&&cloudConfiguration(process.env))return callCloudDaemon(request);
 // Anonymous visitors can discover pairing availability without learning any
 // account state. A serverless deployment cannot create a persistent socket.
 if(path==="/v1/connector/whatsapp"&&request.method==="GET"&&!request.headers.has("authorization"))return anonymousConnector(false);
 if(path.startsWith("/v1/connector/whatsapp")&&request.method!=="GET")return unavailable("PERSISTENT_CONNECTOR_REQUIRED");
 if(path!=="/health"&&!path.startsWith("/v1/"))return unavailable("NOT_FOUND",404);
 try{
  if(!application)application=initialize().catch(e=>{application=undefined;throw e;});
  const response=await (await application).handle(request);
  if(path==="/health"&&response.ok&&process.env.MARKBOT_CLOUD_KEY){
   const redis=rpcRedis(process.env.REDIS_URL!);redis.on("error",()=>{});
   let connectorReady=false;try{await redis.connect();connectorReady=!!await redis.get(rpcReady);}catch{}finally{redis.disconnect();}
   return Response.json({...await response.json(),realWhatsApp:connectorReady,connectorReady},{headers:{"Cache-Control":"no-store"}});
  }
  return response;
 }catch(e){console.error("Cloud application unavailable",e instanceof Error?e.name:"unknown");return unavailable("CLOUD_CONFIGURATION_OR_DEPENDENCY_UNAVAILABLE");}
}
