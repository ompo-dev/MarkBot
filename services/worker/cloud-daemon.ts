import {randomUUID} from "node:crypto";
import {all,openDb} from "../../packages/db";
import {Market,type Actor} from "../../packages/campaigns/market";
import {Jobs} from "../../packages/jobs";
import {InventoryMemo} from "../../packages/pricing/cache";
import {ReadSide} from "../../packages/db/read-side";
import {WorkerLease} from "../../packages/db/redis";
import {buildApp} from "../../apps/api";
import {ConnectionService} from "../whatsapp-connector/connection-service";
import {DestinationStore} from "../whatsapp-connector/destinations";
import {SessionStore} from "../whatsapp-connector/session-store";
import {PostgresSessionStorage} from "../whatsapp-connector/postgres-session-store";
import {SelfChat} from "../whatsapp-connector/self-chat";
import {DistributedAdmission} from "../distributed-admission";
import {RequestSecurity} from "../request-security";
import {CloudPairing} from "../cloud-pairing";
import {cloudKey} from "../cloud-crypto";
import {dashboardRevision,invalidateOnCommit,newDashboardRevision} from "../dashboard-cache";
import {rpcRedis,rpcQueue,rpcAvatarQueue,rpcReady,rpcLock,serveRpcMessage} from "../cloud-rpc";
import {OfficialAssistant,RedisOfficialConversations} from "../whatsapp-connector/official-assistant";
import {OfficialCustomerIdentity} from "../whatsapp-connector/official-customer-identity";
import {OfficialCustomerFlow} from "../whatsapp-connector/official-customer-flow";
import {routeLinkedOfficial} from "../whatsapp-connector/linked-official";

const env=process.env,url=env.REDIS_URL;
if(env.MARKBOT_MODE!=="cloud-sandbox"||env.MARKBOT_DB_MANAGED_SCHEMA!=="true"||!env.DATABASE_URL||!env.MARKBOT_DB_CA_PEM||!url||env.MARKBOT_LOCAL_QR==="true")throw Error("CLOUD_DAEMON_CONFIGURATION_REQUIRED");
const key=cloudKey(env.MARKBOT_CLOUD_KEY,"rpc"),storageKey=cloudKey(env.MARKBOT_CLOUD_KEY,"session-store");
const redis=rpcRedis(url),receiver=rpcRedis(url,true);
redis.on("error",()=>{});receiver.on("error",()=>{});
await redis.connect();await receiver.connect();
const instance=randomUUID();
// One socket owner globally, including during rolling deployments.
while(await redis.set(rpcLock,instance,"PX",30000,"NX")!=="OK")await Bun.sleep(3000);
let ready=false,stopping=false;
const renew=async()=>Number(await redis.eval("if redis.call('get',KEYS[1])~=ARGV[1] then return 0 end redis.call('pexpire',KEYS[1],30000); if ARGV[2]=='1' then redis.call('set',KEYS[2],ARGV[1],'PX',12000) end return 1",2,rpcLock,rpcReady,instance,ready&&!stopping?"1":"0"))===1;
const heartbeat=setInterval(()=>{void renew().then(ok=>{if(!ok)process.exit(1)}).catch(()=>process.exit(1));},5000);
const bumpDashboard=()=>redis.set(dashboardRevision,newDashboardRevision());
await bumpDashboard();
const db=invalidateOnCommit(await openDb(),bumpDashboard);
await db.query("SELECT 1 FROM cloud_connector_sessions LIMIT 1");
const memo=new InventoryMemo(url),market=new Market(db,undefined,undefined,memo);
const storage=new PostgresSessionStorage(db,storageKey);
const connector=new ConnectionService(new SessionStore("/tmp/markbot-connector",storage),undefined,()=>true,new DestinationStore(db));
connector.officialConversationChannel=true;
const lease=new WorkerLease(url),selfChat=new SelfChat(market,connector),reads=new ReadSide(db),jobs=new Jobs(db,url);
// The media vault is not deployed yet. Do not download or persist attachments
// on the daemon's disposable filesystem.
connector.onSelfMedia=undefined;connector.onSelfMediaBatch=undefined;
const distributed=new DistributedAdmission(url);
await distributed.connect();
const officialStore=new RedisOfficialConversations(redis,cloudKey(env.MARKBOT_CLOUD_KEY,"official-conversations"));
const customerIdentities=new OfficialCustomerIdentity(db,cloudKey(env.MARKBOT_CLOUD_KEY,"official-customer-identity"));
// Reassociate previously paired numbers on daemon recovery as well as fresh
// QR pairings; an old browser session must not strand pre-existing campaigns.
connector.onVerifiedConnected=async(actor,phone)=>{await customerIdentities.attachPairedAdmin(actor,phone);};
const customerFlow=new OfficialCustomerFlow(market,connector,customerIdentities);
const officialAssistant=new OfficialAssistant(
 officialStore,
 async peer=>{await distributed.take("official:peer:"+peer,0.15,4);await distributed.take("official:global",0.25,5);},
 async owner=>!!(await all(db,"SELECT id FROM users WHERE id=$1 AND active=true AND role='ADMIN'",[owner])).length,
 undefined,
 (input,request)=>customerFlow.receive(input,request)
);
connector.onOfficialMessage=async input=>{
 if(await routeLinkedOfficial(input,selfChat,officialStore,scope=>distributed.take("official:linked:"+scope,0.5,6)))return;
 await officialAssistant.receive(input);
};
const app=buildApp(market,connector,lease,selfChat,reads,jobs,new RequestSecurity(true),distributed);
const pairing=new CloudPairing(db,connector,r=>app.handle(r),(scope,rate,burst)=>distributed.take(scope,rate,burst),(actor,phone)=>customerIdentities.attachPairedAdmin(actor,phone).then(()=>{}));
const handleRpc=async(request:Request)=>{
 const response=await pairing.handle(request);
 if(response.ok&&request.method!=="GET"&&new URL(request.url).pathname.startsWith("/v1/connector/whatsapp/")){
  try{await bumpDashboard();}catch{console.warn("Dashboard invalidation unavailable; hard TTL applies");}
 }
 return response;
};
const owners=await all(db,"SELECT DISTINCT u.id,u.name,u.role FROM users u JOIN cloud_connector_sessions s ON s.owner_id=u.id WHERE u.role='ADMIN' AND (u.active=true OR u.session_expires_at>now()) LIMIT 32");
for(const row of owners){const actor=row as Actor;for(const cid of await storage.resumable(actor.id)){try{await connector.start(actor,{consent:true,resume:true,connectionId:cid});}catch{console.warn("Saved connector could not be resumed");}}}
let lastCleanup=0;
let lastOfficialReady:boolean|undefined;
await jobs.start("market",async()=>{
 await market.tick();
 if(Date.now()-lastCleanup>=60000){
  const officialReady=await connector.officialReady();
  if(lastOfficialReady!==officialReady){console[officialReady?"log":"warn"](officialReady?"Official MarkBot WhatsApp connected":"Official MarkBot WhatsApp unavailable; check server session");lastOfficialReady=officialReady;}
  await db.query("DELETE FROM ai_self_sessions WHERE expires_at<=now()");
  await db.query("DELETE FROM ai_self_menus WHERE expires_at<=now()");
  await db.query("DELETE FROM ai_self_events WHERE created_at<now()-interval '7 days'");
  const expired=await all(db,"SELECT id,name,role FROM users WHERE active=false AND verified_at IS NULL AND role='ADMIN' AND name='Administrador WhatsApp' AND session_expires_at<=now() LIMIT 32");
  for(const row of expired){const actor=row as Actor;try{await connector.disconnect(actor,"all");await db.query("DELETE FROM users WHERE id=$1 AND active=false AND verified_at IS NULL AND role='ADMIN' AND name='Administrador WhatsApp'",[actor.id]);}catch{console.warn("Expired pairing cleanup deferred");}}
  lastCleanup=Date.now();
 }
});
await jobs.start("whatsapp",()=>selfChat.flush());
let relay:Promise<void>|undefined;
const relayTimer=setInterval(()=>{if(!stopping&&!relay)relay=jobs.relay().catch(()=>console.error("Cloud outbox relay failed")).finally(()=>{relay=undefined});},2000);
let inFlight:Promise<void>|undefined;
// Group photos are read-only and bounded. Do not make pairing/status wait for
// WhatsApp CDN downloads, even when many group rows become visible together.
const avatarReceivers=[rpcRedis(url,true),rpcRedis(url,true)];
for(const client of avatarReceivers){client.on("error",()=>{});await client.connect();}
const avatarLoops:Promise<void>[]=[];
const shutdown=async()=>{
 if(stopping)return;stopping=true;ready=false;
 await redis.eval("if redis.call('get',KEYS[1])==ARGV[1] then redis.call('del',KEYS[1]) end",1,rpcReady,instance).catch(()=>{});
 receiver.disconnect();for(const client of avatarReceivers)client.disconnect();clearInterval(relayTimer);
 await inFlight?.catch(()=>{});await Promise.allSettled(avatarLoops);await relay?.catch(()=>{});
 await jobs.close();await connector.close();await reads.close();memo.close();distributed.close();lease.close();await db.close();
 clearInterval(heartbeat);
 await redis.eval("if redis.call('get',KEYS[1])==ARGV[1] then redis.call('del',KEYS[1]) end",1,rpcLock,instance).catch(()=>{});
 redis.disconnect();process.exit(0);
};
process.on("SIGINT",()=>void shutdown());process.on("SIGTERM",()=>void shutdown());
ready=true;if(!await renew())throw Error("CLOUD_DAEMON_LEASE_LOST");
console.log("MarkBot cloud daemon ready: WhatsApp and BullMQ");
for(const client of avatarReceivers)avatarLoops.push((async()=>{
 while(!stopping){
  const item=await client.brpop(rpcAvatarQueue,2).catch(error=>{if(stopping)return null;throw error});
  if(!item||stopping)continue;
  if(!await renew())throw Error("CLOUD_DAEMON_LEASE_LOST");
  await serveRpcMessage(redis,key,item[1],request=>request.method==="GET"&&/^\/v1\/connector\/whatsapp\/groups\/[a-f0-9-]{36}\/avatar$/.test(new URL(request.url).pathname)?pairing.handle(request):Promise.resolve(Response.json({error:"INVALID_AVATAR_REQUEST"},{status:403})));
 }
})().catch(error=>{if(!stopping){console.error("Cloud avatar receiver failed",error instanceof Error?error.name:"unknown");process.exit(1);}}));
while(!stopping){
 const item=await receiver.brpop(rpcQueue,2).catch(error=>{if(stopping)return null;throw error;});
 if(!item||stopping)continue;
 if(!await renew())throw Error("CLOUD_DAEMON_LEASE_LOST");
 inFlight=serveRpcMessage(redis,key,item[1],handleRpc);
 try{await inFlight;}finally{inFlight=undefined;}
}
