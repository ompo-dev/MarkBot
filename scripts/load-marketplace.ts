import {Pool} from "pg";
import {randomUUID,createHash} from "node:crypto";
import {writeFile} from "node:fs/promises";
import {Agent,request} from "node:http";
import {categories} from "../packages/domain";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load"))throw Error("ISOLATION_REQUIRED");
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:3});
const base="http://api:3000";
const socketLimit=Number(process.env.MARKBOT_LOAD_SOCKETS??128);
if(!Number.isInteger(socketLimit)||socketLimit<1||socketLimit>512)throw Error("INVALID_SOCKET_LIMIT");
const agent=new Agent({keepAlive:true,maxSockets:socketLimit,maxFreeSockets:socketLimit,maxTotalSockets:socketLimit});
// Reuse bounded persistent HTTP connections; fetch's global scheduler alone
// does not guarantee socket reuse during long sustained runs.
function requestJson(path:string,method:string,headers:Record<string,string>,body?:string):Promise<{status:number,data:any}>{
 return new Promise((resolve,reject)=>{
  const req=request(base+path,{method,agent,headers:{...headers,...(body===undefined?{}:{"Content-Length":String(Buffer.byteLength(body))})},signal:AbortSignal.timeout(180000)},res=>{
   const chunks:Buffer[]=[];
   res.on("data",chunk=>chunks.push(Buffer.from(chunk)));
   res.on("error",reject);
   res.on("end",()=>{try{resolve({status:res.statusCode??0,data:JSON.parse(Buffer.concat(chunks).toString("utf8"))})}catch(e){reject(e)}});
  });
  req.on("error",reject);req.end(body);
 });
}
const tiers=(process.env.MARKBOT_LOAD_TIERS??"2000,5000,10000").split(",").map(Number);
if(!tiers.every(n=>[2000,5000,10000].includes(n)))throw Error("INVALID_TIERS");
const resultFile=process.env.MARKBOT_LOAD_RESULT??"benchmark.json";
if(!/^[a-zA-Z0-9_-]+\.json$/.test(resultFile))throw Error("INVALID_RESULT_FILE");
const cohortLimit=Number(process.env.MARKBOT_LOAD_COHORT??5000);
const soakSeconds=Number(process.env.MARKBOT_LOAD_SOAK_SECONDS??0);
if(!Number.isInteger(cohortLimit)||cohortLimit<1||cohortLimit>5000||!Number.isFinite(soakSeconds)||soakSeconds<0||soakSeconds>3600)throw Error("INVALID_LOAD_OPTIONS");
const results:any[]=[];
const errors:Record<string,number>={};
const sha=(x:string)=>createHash("sha256").update(x).digest("hex");
const token=()=>sha(randomUUID()+randomUUID());
type User={id:string;token:string;role:string};
type Sample={ms:number;status:number;code:string;expected:boolean};
let samples:Record<string,Sample[]>={},inflight=0,peak=0;
let phases:any[]=[];
const iso=(t:number)=>new Date(t).toISOString();
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const rules={categories:[...categories],days:[0,1,2,3,4,5,6],startHour:0,endHour:24,weeklyLimit:7,minPayoutCents:0};
const stats=(xs:Sample[])=>{const times=xs.map(x=>x.ms).sort((a,b)=>a-b);const q=(p:number)=>Math.round(times[Math.max(0,Math.ceil(p*times.length)-1)]??0);return {requests:xs.length,ok:xs.filter(x=>x.status>=200&&x.status<300).length,expectedErrors:xs.filter(x=>x.expected).length,unexpected:xs.filter(x=>!x.expected&&(x.status<200||x.status>=300)).length,p50:q(.5),p95:q(.95),p99:q(.99),max:q(1),errors:Object.fromEntries([...new Set(xs.filter(x=>x.status>=400||x.status===0).map(x=>x.code))].map(k=>[k,xs.filter(x=>x.code===k).length]))}};
async function call(label:string,path:string,u?:User,body?:any,method=body===undefined?"GET":"POST",expected:number[]=[],key?:string){
 const start=performance.now();inflight++;peak=Math.max(peak,inflight);
 let status=0,code="NETWORK",data:any;
 try{const res=await requestJson(path,method,{...(u?{Authorization:"Bearer "+u.token}:{}),...(body!==undefined?{"Content-Type":"application/json"}:{}),...(key?{"Idempotency-Key":key}:{})},body===undefined?undefined:JSON.stringify(body));status=res.status;data=res.data;code=data?.error??String(status);return status>=200&&status<300?data:null}
 catch(e){code=e instanceof Error?String((e as any).code??e.name)+":"+e.message.slice(0,160):"NETWORK";return null}
 finally{inflight--;const isExpected=expected.includes(status);(samples[label]??=[]).push({ms:performance.now()-start,status,code,expected:isExpected});if(!isExpected&&(status<200||status>=300))errors[label+":"+code]=(errors[label+":"+code]??0)+1}
}
async function phase(name:string,users:any[],fn:(u:any,i:number)=>Promise<unknown>){const start=performance.now();const settled=await Promise.allSettled(users.map(fn));const elapsed=(performance.now()-start)/1000;const rejected=settled.filter(x=>x.status==="rejected");for(const r of rejected){const k=name+":"+String((r as PromiseRejectedResult).reason).slice(0,120);errors[k]=(errors[k]??0)+1}const row={phase:name,actors:users.length,seconds:+elapsed.toFixed(2),rejected:rejected.length,metrics:await call("phase_metrics","/__load/metrics")};phases.push(row);console.log(JSON.stringify({...row,metrics:undefined}));return elapsed}
async function seed(n:number){const users=Array.from({length:n},(_,i)=>({id:randomUUID(),token:token(),role:i%2===0?"ADVERTISER":"ADMIN"}));users.push({id:randomUUID(),token:token(),role:"OPERATOR"});for(let i=0;i<users.length;i+=500){const batch=users.slice(i,i+500);await pool.query("INSERT INTO users(id,name,role,token_hash,verified_at,dm_opt_in) SELECT x.id,'load synthetic',x.role,x.hash,now(),true FROM jsonb_to_recordset($1::jsonb) AS x(id text,role text,hash text)",[JSON.stringify(batch.map(u=>({id:u.id,role:u.role,hash:sha(u.token)})))])}return {users:users.slice(0,n),op:users[n]}}
async function upload(u:User,i:number,video=false){
 const bytes=video?Buffer.concat([Buffer.from([0,0,0,12,102,116,121,112,105,115,111,109]),Buffer.from(u.id+":"+i)]):Buffer.concat([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0xkAAAAASUVORK5CYII=","base64"),Buffer.from(u.id+":"+i)]);
 const body=new FormData();body.append("file",new File([bytes],video?"fixture.mp4":"fixture.png",{type:video?"video/mp4":"image/png"}));
 const start=performance.now();inflight++;peak=Math.max(peak,inflight);let status=0,code="NETWORK";try{const r=await fetch(base+"/v1/media",{method:"POST",headers:{Authorization:"Bearer "+u.token},body,signal:AbortSignal.timeout(90000)});status=r.status;const d=await r.json();code=d.error??String(status);return r.ok?{ref:d.ref,kind:d.kind}:null}catch(e){code=e instanceof Error?String((e as any).code??e.name)+":"+e.message.slice(0,160):"NETWORK";return null}finally{inflight--; (samples.upload??=[]).push({ms:performance.now()-start,status,code,expected:false})}
}
async function run(n:number){
 samples={};peak=0;phases=[];const started=performance.now();const startClock=Date.now();await call("control","/__load/clock",undefined,{now:startClock});
 const {users,op}=await seed(n);const pairs=Array.from({length:n/2},(_,i)=>({i,adv:users[i*2],admin:users[i*2+1],geo:{country:"Brasil",state:"RS",city:"Load "+n+" "+i},category:categories[i%categories.length],format:["TEXT","IMAGE","VIDEO","BUTTONS","LIST","CTA","CAROUSEL"][i%7],decision:Math.floor(i/7)%7===0?"reject":Math.floor(i/7)%7===1?"request-changes":"approve",seen:new Set<string>(),content:null as any,c:null as any,d:null as any,rev:null as any,conn:null as any}));
 const at=iso(startClock+48*3600000),second=iso(startClock+96*3600000);
 const journeys=new Map<string,number>();const mark=(k:string)=>journeys.set(k,(journeys.get(k)??0)+1);
 // Barrier burst: all N logical users issue an authenticated request concurrently.
 await phase("authenticated_burst",users,u=>call("auth_read","/v1/me",u));
 await phase("mixed_create",users,async(u,i)=>{const p=pairs[Math.floor(i/2)];if(u.role==="ADMIN"){
  p.conn=await call("connection_create","/v1/admin/connections/pairing-intents",u,{});if(!p.conn)return;
  p.d=await call("group_create","/v1/admin/destinations",u,{name:"Synthetic "+p.i,externalId:"load:"+n+":"+p.i,geo:p.geo,category:p.category,members:1000,mode:"SIMULATED",connectionId:p.conn.id,rules,kind:["GROUP","COMMUNITY_SUBGROUP","COMMUNITY_ANNOUNCEMENTS","CHANNEL"][p.i%4]});if(p.d)mark("groups_created");
 }else{
  p.c=await call("campaign_create","/v1/campaigns",u,{title:"Synthetic "+p.i,category:p.category,geo:p.geo,desiredAudience:1000,budgetCents:60000,scheduledAt:at,mode:"SIMULATED",...(p.i%11===0?{recurringSlots:[at,second]}:{})}, "POST",[],randomUUID());if(p.c)mark("campaigns_created");
 }});
 await phase("mixed_edits_and_creatives",users,async(u,i)=>{const p=pairs[Math.floor(i/2)];if(u.role==="ADMIN"){if(p.d){await call("group_rules","/v1/admin/destinations/"+p.d.id+"/rules",u,{...rules,minPayoutCents:100},"PUT");await call("group_list","/v1/admin/destinations",u);}return;}
  if(!p.c)return;const media:any[]=[];if(["IMAGE","VIDEO","CAROUSEL"].includes(p.format)){const count=p.format==="CAROUSEL"?2:1;for(let j=0;j<count;j++){const m=await upload(u,j,p.format==="VIDEO");if(!m)return;media.push(m)}}
  const content:any={text:"Synthetic offer",presentation:p.format,media};if(p.format==="BUTTONS"||p.format==="LIST")content.actions=["Comprar","Saiba mais"];if(p.format==="CTA"){content.link="https://example.com/offer";content.ctaLabel="Comprar"}if(p.format==="CAROUSEL"){content.format="CAROUSEL";content.cardTexts=["A","B"];content.cardLinks=["https://example.com/a","https://example.com/b"];}
  p.content=content;const path="/v1/campaigns/"+p.c.id;p.rev=await call("creative_create",path+"/creative-revisions",u,content);if(!p.rev)return;
  if(p.i%5===0)p.rev=await call("creative_edit",path+"/creative-revisions",u,{...content,text:"Edited offer"});
  if(!p.rev)return;await call("preview",path+"/preview",u,{});
  if(p.i%13===0){await call("chat_cancel","/v1/chat",u,{message:"CANCELAR"});mark("draft_cancel_commands");if(await call("campaign_cancel",path+"/cancel",u,{}))mark("campaigns_cancelled");return;}
  if(await call("creative_approve",path+"/approve-creative",u,{revisionId:p.rev.id,hash:p.rev.hash}))mark("creatives_approved");
 });
 // All non-cancelled advertisers proceed through the marketplace by default.
 const cohort=pairs.filter(p=>p.c&&p.d&&p.rev&&p.i%13!==0).slice(0,cohortLimit);
 await phase("verify_groups",pairs.filter(p=>p.d),async p=>{if(await call("group_verify","/v1/operator/destinations/"+p.d.id+"/verify",op,{}))mark("groups_verified")});
 await phase("match",cohort,p=>call("match","/v1/campaigns/"+p.c.id+"/match",p.adv,{}));
 const decide=async(p:typeof pairs[number],action:string)=>{const ns=await call("notifications","/v1/notifications",p.admin);let found=0;for(const item of ns??[]){if(!item.proposal_id||p.seen.has(item.proposal_id))continue;p.seen.add(item.proposal_id);found++;await call("notification_ack","/v1/notifications/"+item.id+"/ack",p.admin,{});const r=await call("decision_"+action,"/v1/proposals/"+item.proposal_id+"/"+action,p.admin,{});if(r)mark(action);await call("duplicate_decision","/v1/proposals/"+item.proposal_id+"/"+action,p.admin,{},"POST",[409]);}if(!found)throw Error("MISSING_PROPOSALS")};
 await phase("decisions",cohort,p=>decide(p,p.decision));
 await phase("rejected_rematch",cohort.filter(p=>p.decision==="reject"),async p=>{const r=await call("rejected_rematch","/v1/campaigns/"+p.c.id+"/match",p.adv,{});if(r?.status!=="NO_INVENTORY"||r.offers!==0)throw Error("REJECTED_REMATCH_INVALID");mark("rejected_reconciled")});
 const changed=cohort.filter(p=>p.decision==="request-changes");
 await phase("requested_changes",changed,async p=>{const path="/v1/campaigns/"+p.c.id;const rev=await call("requested_revision",path+"/creative-revisions",p.adv,{...p.content,text:"Revised after administrator request"});if(!rev)return;await call("requested_preview",path+"/preview",p.adv,{});if(!await call("requested_approve",path+"/approve-creative",p.adv,{revisionId:rev.id,hash:rev.hash}))return;if(!await call("requested_rematch",path+"/match",p.adv,{}))return;await decide(p,"approve");mark("changes_resubmitted")});
 await phase("checkout",cohort.filter(p=>p.decision!=="reject"),async p=>{const path="/v1/campaigns/"+p.c.id;const q=await call("quote",path+"/quote",p.adv);if(!q)return;const pay=await call("checkout",path+"/checkout",p.adv,{hash:q.hash});if(!pay)return;const event={providerRef:pay.providerRef,amountCents:pay.amountCents,eventId:randomUUID()};if(await call("payment_confirm","/v1/operator/payments/confirm",op,event)){mark("paid");await call("payment_duplicate","/v1/operator/payments/confirm",op,event);}});
 for(const offset of [48,96,168]){await call("clock","/__load/clock",undefined,{now:startClock+offset*3600000});await call("worker_tick","/__load/tick",undefined,{});}
 await phase("report_burst",users,async(u,i)=>{const p=pairs[Math.floor(i/2)];if(u.role==="ADVERTISER"&&p.c){const r=await call("campaign_report","/v1/campaigns/"+p.c.id+"/report",u);if(r){if(JSON.stringify(r).includes('"destination_id"')||JSON.stringify(r).includes('"placements"'))mark("privacy_violation");if(r.simulatedPublications)mark("published_campaigns");}}else if(u.role==="ADMIN")await call("admin_earnings","/v1/admin/earnings",u);else await call("campaign_list","/v1/campaigns",u);});
 await phase("pause_revoke",pairs.filter(p=>p.d),async(p,i)=>{if(await call("group_pause_revoke","/v1/admin/destinations/"+p.d.id+(i%2?"/pause":"/revoke"),p.admin,{}))mark("groups_paused_or_revoked")});
 const soakUntil=performance.now()+soakSeconds*1000;let soakRound=0;
 while(performance.now()<soakUntil){const batch=Array.from({length:512},(_,i)=>users[(soakRound*512+i)%users.length]);await phase("soak_"+(++soakRound),batch,u=>call("soak_auth","/v1/me",u));await sleep(100);}
 const drainStart=performance.now();
 let pending=Number((await pool.query("SELECT count(*) FROM job_outbox WHERE completed_at IS NULL")).rows[0].count);
 while(pending&&performance.now()-drainStart<180000){await call("queue_relay","/__load/relay",undefined,{});await sleep(300);pending=Number((await pool.query("SELECT count(*) FROM job_outbox WHERE completed_at IS NULL")).rows[0].count);}
 // Database invariants on all synthetic data; SQL not used to mutate business states.
 const checks=(await pool.query("SELECT (SELECT count(*)::int FROM proposals WHERE gross_cents<>admin_cents+platform_cents OR platform_cents-costs_cents<200) AS invalid_money,(SELECT count(*)::int FROM (SELECT proposal_id FROM ledger GROUP BY proposal_id HAVING sum(amount_cents)<>0) x) AS unbalanced_ledger,(SELECT count(*)::int FROM (SELECT destination_id,slot_at FROM proposals WHERE status IN ('HELD','PAYMENT_LOCK','BOOKED','PUBLISHED','SETTLED') GROUP BY 1,2 HAVING count(*)>1) x) AS duplicate_reservations,(SELECT count(*)::int FROM deliveries WHERE evidence->>'realPublication'='true') AS real_publications,(SELECT count(*)::int FROM deliveries) AS deliveries,(SELECT count(*)::int FROM proposals WHERE status='SETTLED') AS settled,(SELECT count(*)::int FROM job_outbox WHERE completed_at IS NULL) AS queued_outbox")).rows[0];
 const stateChecks=(await pool.query("SELECT (SELECT count(*)::int FROM campaigns c WHERE c.status='WAIT_ADMIN' AND NOT EXISTS(SELECT 1 FROM proposals p WHERE p.campaign_id=c.id AND p.status IN ('OFFERED','HELD'))) AS stuck_wait_admin,(SELECT count(*)::int FROM campaigns WHERE status='CANCELLED') AS cancelled,(SELECT count(*)::int FROM campaigns WHERE status='COMPLETED') AS completed,(SELECT count(*)::int FROM job_failures WHERE retried_at IS NULL) AS failed_jobs")).rows[0];
 const relay=await call("queue_relay","/__load/relay",undefined,{});const telemetry=await call("telemetry","/__load/metrics");
 const elapsed=(performance.now()-started)/1000;const allSamples=Object.values(samples).flat();
 const projection=(await pool.query("SELECT count(*)::int AS projection_mismatch FROM (SELECT l.account,p.destination_id AS shard,sum(l.amount_cents) AS cents FROM ledger l JOIN proposals p ON p.id=l.proposal_id WHERE l.account LIKE 'ADMIN:%' GROUP BY 1,2) x FULL JOIN admin_ledger_totals t USING(account,shard) WHERE COALESCE(x.cents,0)<>COALESCE(t.amount_cents,0)")).rows[0];
 const result={users:n,peakInFlight:peak,socketLimit,seconds:+elapsed.toFixed(2),rps:+(allSamples.length/elapsed).toFixed(2),...stats(allSamples),cohort:cohort.length,journeys:Object.fromEntries(journeys),checks:{...checks,...stateChecks,...projection},drainSeconds:+((performance.now()-drainStart)/1000).toFixed(2),soakSeconds,phases,relay,telemetry,operations:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,stats(v)]))};
 results.push(result);await writeFile("/results/"+resultFile,JSON.stringify({results,errors},null,2));console.log("TIER "+JSON.stringify({...result,operations:undefined,telemetry:undefined,relay:undefined,phases:undefined}));
}
try{await pool.query("CREATE EXTENSION IF NOT EXISTS pg_stat_statements");for(const n of tiers)await run(n);const queries=(await pool.query("SELECT left(query,200) AS query,calls,round(total_exec_time::numeric,1) AS total_ms,round(mean_exec_time::numeric,3) AS mean_ms FROM pg_stat_statements WHERE query NOT LIKE '%pg_stat_statements%' ORDER BY total_exec_time DESC LIMIT 15")).rows;await writeFile("/results/"+resultFile,JSON.stringify({results,errors,queries},null,2));console.log("DONE "+JSON.stringify(queries));if(Object.keys(errors).length||results.some(r=>r.unexpected||r.checks.invalid_money||r.checks.unbalanced_ledger||r.checks.duplicate_reservations||r.checks.real_publications||r.checks.queued_outbox||r.checks.stuck_wait_admin||r.checks.failed_jobs||r.checks.projection_mismatch))process.exitCode=1;}finally{agent.destroy();await pool.end()}
