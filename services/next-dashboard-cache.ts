import {unstable_cache} from "next/cache";
import type IORedis from "ioredis";
import type {Actor} from "../packages/campaigns/market";
import {DomainError} from "../packages/domain";
import {cloudKey} from "./cloud-crypto";
import {dashboardRevision,dashboardScope,dashboardTTL,dashboardRedisKey,decodeSnapshot,encodeSnapshot} from "./dashboard-cache";
import {rpcRedis,rpcReady,cloudUnavailable} from "./cloud-rpc";

let client:IORedis|undefined,connecting:Promise<void>|undefined;
async function redis(){
 if(!client){client=rpcRedis(process.env.REDIS_URL!);client.on("error",()=>{});}
 if(client.status!=="ready"){
  if(!connecting){const current=client;connecting=current.connect().finally(()=>{connecting=undefined});}
  await connecting;
 }
 return client;
}
class Uncacheable extends Error{constructor(readonly response:Response){super("DASHBOARD_NOT_CACHEABLE");}}
export type DashboardAuthorize=(request:Request,token:string,localOnly:boolean)=>Promise<Actor>;
export async function nextDashboard(request:Request,authorize:DashboardAuthorize,origin:()=>Promise<Response>){
 const path=new URL(request.url).pathname;
 if(request.method!=="GET"||!["/v1/admin/overview","/v1/advertiser/overview"].includes(path)||process.env.MARKBOT_REMOTE_HOST===new URL(request.url).host)return origin();
 const cookie=request.headers.get("cookie")?.match(/(?:^|;\s*)__Host-markbot_cloud=([a-f0-9]{64})(?:;|$)/)?.[1];
 const bearer=request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 const token=cookie??bearer;if(!token)return origin();
 // Authentication is always fresh from the primary; never use a cache as
 // proof of identity, membership, expiry, or permission.
 let actor:Actor;
 try{actor=await authorize(request,token,!!cookie);}catch(e){return e instanceof DomainError?cloudUnavailable(e.message,e.status):cloudUnavailable("AUTH_UNAVAILABLE");}
 const scope=dashboardScope(request,actor,token);if(!scope)return origin();
 let cache:IORedis,version:string,key:Buffer;
 const revision=async(c:IORedis)=>{const [ready,rev]=await c.mget(rpcReady,dashboardRevision);return ready&&rev?ready+":"+rev:null;};
 try{cache=await redis();const value=await revision(cache);if(!value)return origin();version=value;key=cloudKey(process.env.MARKBOT_CLOUD_KEY,"dashboard-cache");}
 catch{return origin();}
 const redisKey=dashboardRedisKey(scope);
 let source="NEXT";
 let originResponse:Response|undefined;
 const load=async()=>{
  // Redis is the shared L2 cache. Next caches only encrypted payloads.
  let existing:string|null=null;try{existing=await cache.get(redisKey);}catch{}
  if(decodeSnapshot(key,scope,version,existing)!==null){source="REDIS";return existing!;}
  source="ORIGIN";
  const response=await origin();originResponse=response;
  if(!response.ok||response.headers.has("set-cookie")||!response.headers.get("content-type")?.includes("application/json"))throw new Uncacheable(response);
  const body=await response.clone().text();
  try{if(JSON.parse(body).groupReadError)throw new Uncacheable(response);}catch(e){if(e instanceof Uncacheable)throw e;throw new Uncacheable(response);}
  const sealed=encodeSnapshot(key,scope,version,body);
  if(!sealed||await revision(cache)!==version)throw new Uncacheable(response);
  try{await cache.set(redisKey,sealed,"EX",dashboardTTL);}catch{}
  return sealed;
 };
 try{
  // Versioned keys prevent a stale Next entry being used after a committed
  // write, even across serverless instances. The bucket bounds SWR exposure.
  const sealed=await unstable_cache(load,["markbot-dashboard-v1",scope,version,String(Math.floor(Date.now()/(dashboardTTL*1000)))],{revalidate:dashboardTTL})();
  const body=decodeSnapshot(key,scope,version,sealed);
  if(body===null||await revision(cache)!==version)return origin();
  return new Response(body,{headers:{"Content-Type":"application/json","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Permissions-Policy":"camera=(), microphone=(), geolocation=()","Cross-Origin-Resource-Policy":"same-origin","X-MarkBot-Cache":source}});
 }catch(e){if(e instanceof Uncacheable)return e.response;return originResponse??origin();}
}
