import IORedis from "ioredis";
import {DomainError,hash} from "../packages/domain";

// Fixed-size, expiring token bucket. Redis TIME avoids clock skew across API
// replicas; all updates of a single bucket are atomic. No raw tokens or IPs
// are written to Redis. The local limiter remains the first admission layer.
const script=`
local t=redis.call('TIME')
local now=tonumber(t[1])*1000+math.floor(tonumber(t[2])/1000)
local old=redis.call('HMGET',KEYS[1],'tokens','at')
local rate=tonumber(ARGV[1])
local burst=tonumber(ARGV[2])
local tokens=math.min(burst,(tonumber(old[1]) or burst)+math.max(0,now-(tonumber(old[2]) or now))*rate/1000)
local allowed=0
if tokens>=1 then tokens=tokens-1 allowed=1 end
redis.call('HSET',KEYS[1],'tokens',tokens,'at',now)
redis.call('PEXPIRE',KEYS[1],math.ceil(burst/rate*1000)+1000)
return allowed
`;
export class DistributedAdmission {
 private redis:IORedis;
 readonly metrics={allowed:0,denied:0,unavailable:0};
 constructor(url:string,private namespace="markbot:admission:v1"){
  this.redis=new IORedis(url,{enableOfflineQueue:false,maxRetriesPerRequest:0,commandTimeout:250,lazyConnect:true});
  this.redis.on("error",()=>{});
 }
 async connect(){await this.redis.connect();}
 async take(scope:string,rate:number,burst:number){
  let result:unknown;
  try{result=await this.redis.eval(script,1,this.namespace+":"+hash(scope),rate,burst);}
  catch{this.metrics.unavailable++;throw new DomainError("ADMISSION_UNAVAILABLE",503);}
  if(Number(result)!==1){this.metrics.denied++;throw new DomainError("RATE_LIMITED",429);}
  this.metrics.allowed++;
 }
 async account(id:string,write:boolean,path:string){
  await this.take("account:"+id+":"+write,write?20:60,write?40:120);
  if(path.endsWith("/match")||write&&(path.startsWith("/v1/connector/whatsapp/")||["/v1/advertiser/web-campaigns/estimate","/v1/advertiser/locations/cep"].includes(path)))await this.take("costly:"+id,2,8);
 }
 close(){this.redis.disconnect();}
}
