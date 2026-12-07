import {Pool} from "pg";
import {randomUUID,createHash} from "node:crypto";
import {writeFile} from "node:fs/promises";
import {categories} from "../packages/domain";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load"))throw Error("ISOLATION_REQUIRED");
const db=new Pool({connectionString:process.env.DATABASE_URL,max:4});
const base="http://api:3000",now=Date.now()+10*86400000;
const resultFile=process.env.MARKBOT_LOAD_RESULT??"adversarial-final.json";
if(!/^[a-zA-Z0-9_-]+\.json$/.test(resultFile))throw Error("INVALID_RESULT_FILE");
const hash=(s:string)=>createHash("sha256").update(s).digest("hex");
const make=(role:string)=>({id:randomUUID(),token:hash(randomUUID()+randomUUID()),role});
const op=make("OPERATOR");
const pairs=Array.from({length:100},(_,i)=>({i,adv:make("ADVERTISER"),admin:make("ADMIN"),other:make("ADMIN")}));
const timings:Record<string,number[]>={},failures:Record<string,number>={},outcomes:Record<string,number>={};
const inc=(m:Record<string,number>,k:string)=>{m[k]=(m[k]??0)+1};
async function req(label:string,path:string,u?:ReturnType<typeof make>,body?:unknown,method=body===undefined?"GET":"POST",key?:string){
 const t=performance.now();try{
 const r=await fetch(base+path,{method,headers:{...(u?{Authorization:"Bearer "+u.token}:{}),...(body!==undefined?{"Content-Type":"application/json"}:{}),...(key?{"Idempotency-Key":key}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
 return {status:r.status,data:await r.json()};
 }finally{(timings[label]??=[]).push(performance.now()-t)}
}
async function ok(label:string,path:string,u?:ReturnType<typeof make>,body?:unknown,method?:string,key?:string){
 const r=await req(label,path,u,body,method,key);if(r.status>=300)throw Error(label+":"+r.status+":"+r.data?.error);return r.data;
}
const rules={categories:[...categories],days:[0,1,2,3,4,5,6],startHour:0,endHour:24,weeklyLimit:7,minPayoutCents:0};
const clock=(t:number)=>ok("clock","/__load/clock",undefined,{now:t});
try{
 await clock(now);
 const users=[op,...pairs.flatMap(p=>[p.adv,p.admin,p.other])];
 await db.query("INSERT INTO users(id,name,role,token_hash,verified_at,dm_opt_in) SELECT x.id,'load adversarial',x.role,x.hash,now(),true FROM jsonb_to_recordset($1::jsonb) AS x(id text,role text,hash text)",[JSON.stringify(users.map(u=>({id:u.id,role:u.role,hash:hash(u.token)})))]);
 const prepared=(await Promise.allSettled(pairs.map(async p=>{
 const geo={country:"Brasil",state:"RS",city:"Race "+p.i},category=categories[p.i%categories.length],at=new Date(now+48*3600000).toISOString();
 const conn=await ok("connection","/v1/admin/connections/pairing-intents",p.admin,{});
 const groupInput={name:"Race "+p.i,externalId:"race:"+p.i,geo,category,members:1000,mode:"SIMULATED",connectionId:conn.id,rules,kind:"GROUP"};
 const groupRace=await Promise.all([req("group_race","/v1/admin/destinations",p.admin,groupInput),req("group_race","/v1/admin/destinations",p.admin,groupInput)]);
 const groupSuccess=groupRace.filter(r=>r.status===200);
 if(groupSuccess.length!==1||groupRace.filter(r=>r.status===409).length!==1)throw Error("GROUP_RACE_INVALID");
 inc(outcomes,"group_race");const d=groupSuccess[0].data;
 await ok("verify","/v1/operator/destinations/"+d.id+"/verify",op,{});
 const input={title:"Race "+p.i,category,geo,desiredAudience:1000,budgetCents:30000,scheduledAt:at,mode:"SIMULATED"},key=randomUUID();
 const twins=await Promise.all([req("idempotency_create","/v1/campaigns",p.adv,input,"POST",key),req("idempotency_create","/v1/campaigns",p.adv,input,"POST",key)]);
 const success=twins.filter(r=>r.status<300);
 if(!success.length||new Set(success.map(r=>r.data.id)).size!==1)inc(failures,"duplicate_create");else inc(outcomes,"idempotent_create");
 const c=success[0].data,path="/v1/campaigns/"+c.id;
 const revisions=await Promise.all([ok("creative_race",path+"/creative-revisions",p.adv,{text:"Race ad A",presentation:"TEXT",media:[]}),ok("creative_race",path+"/creative-revisions",p.adv,{text:"Race ad B",presentation:"TEXT",media:[]})]);
 const rev=revisions.sort((a,b)=>b.revision-a.revision)[0],stale=revisions[1];
 if(rev.revision!==2||stale.revision!==1)throw Error("CREATIVE_RACE_INVALID");
 const staleResult=await req("stale_approval",path+"/approve-creative",p.adv,{revisionId:stale.id,hash:stale.hash});
 if(staleResult.status!==409)throw Error("STALE_APPROVAL_ACCEPTED");
 inc(outcomes,"creative_race");inc(outcomes,"stale_approval_rejected");
 await ok("approve_creative",path+"/approve-creative",p.adv,{revisionId:rev.id,hash:rev.hash});
 return {...p,c,d,path};
 }))).flatMap(x=>x.status==="fulfilled"?[x.value]:(inc(failures,String(x.reason).slice(0,120)),[]));
 const offers=(await Promise.allSettled(prepared.map(async p=>{
 await ok("match",p.path+"/match",p.adv,{});
 const n=(await ok("notifications","/v1/notifications",p.admin)).find((x:any)=>x.proposal_id);
 if(!n)throw Error("MISSING_PROPOSAL");
 await ok("ack","/v1/notifications/"+n.id+"/ack",p.admin,{});
 const path="/v1/proposals/"+n.proposal_id;
 const denied=await req("cross_admin",path+"/approve",p.other,{});
 inc(outcomes,"cross_admin_"+denied.status);if(denied.status!==404&&denied.status!==403)inc(failures,"cross_admin_allowed");
 return {...p,proposal:path};
 }))).flatMap(x=>x.status==="fulfilled"?[x.value]:(inc(failures,String(x.reason).slice(0,120)),[]));
 await Promise.all(offers.filter(p=>p.i<50).map(async p=>{
 const r=await Promise.all([req("race_approve",p.proposal+"/approve",p.admin,{}),req("race_reject",p.proposal+"/reject",p.admin,{})]);
 inc(outcomes,"race_"+r.map(x=>x.status).join("_"));
 if(r.filter(x=>x.status<300).length!==1||r.filter(x=>x.status===409).length!==1)inc(failures,"race_invariant");
 }));
 const held=await db.query("SELECT campaign_id FROM proposals WHERE status='HELD'");
 const heldIds=new Set(held.rows.map(r=>r.campaign_id));
 await Promise.all(offers.filter(p=>heldIds.has(p.c.id)).map(async p=>{
 const q=await ok("race_quote",p.path+"/quote",p.adv);
 const twin=await Promise.all([req("checkout_race",p.path+"/checkout",p.adv,{hash:q.hash}),req("checkout_race",p.path+"/checkout",p.adv,{hash:q.hash})]);
 const wins=twin.filter(x=>x.status<300);
 if(wins.length!==1||twin.filter(x=>x.status===409).length!==1){inc(failures,"checkout_race");return;}
 inc(outcomes,"checkout_race");
 const pay=wins[0].data,event={providerRef:pay.providerRef,amountCents:pay.amountCents,eventId:randomUUID()};
 const payments=await Promise.all([req("payment_race","/v1/operator/payments/confirm",op,event),req("payment_race","/v1/operator/payments/confirm",op,event)]);
 if(payments.some(x=>x.status!==200)||payments.filter(x=>x.data.duplicate===true).length!==1){inc(failures,"payment_race");return;}
 inc(outcomes,"payment_race");
 const cancel=await req("paid_cancel",p.path+"/cancel",p.adv,{});
 if(cancel.status!==409)inc(failures,"paid_cancel_allowed");else inc(outcomes,"paid_cancel_blocked");
 }));
 await clock(now+4*3600000);
 await Promise.all(offers.filter(p=>p.i>=50).map(async p=>{
 const r=await req("expired_before_worker",p.proposal+"/approve",p.admin,{});inc(outcomes,"expired_"+r.status);if(r.status!==409)inc(failures,"expired_accepted");
 }));
 await ok("tick","/__load/tick",undefined,{});
 await Promise.all(offers.filter(p=>p.i>=50).map(async p=>{
 const r=await req("expired_after_worker",p.proposal+"/approve",p.admin,{});inc(outcomes,"expired_after_"+r.status);if(r.status!==409)inc(failures,"expired_after_accepted");
 }));
 const chat=offers.slice(0,25);
 await Promise.all(chat.map(async p=>{
 await ok("chat_preview","/v1/chat",p.adv,{message:"PREVIA "+p.c.id});
 await ok("chat_cancel","/v1/chat",p.adv,{message:"CANCELAR"});
 const r=await db.query("SELECT state FROM conversations WHERE user_id=$1",[p.adv.id]);
 if(r.rows[0]?.state==="MENU")inc(outcomes,"conversation_reset");else inc(failures,"conversation_not_reset");
 }));
 const checks=(await db.query("SELECT (SELECT count(*)::int FROM campaigns c WHERE c.status='WAIT_ADMIN' AND c.scheduled_at<now()+interval '20 days' AND EXISTS(SELECT 1 FROM proposals p WHERE p.campaign_id=c.id) AND NOT EXISTS(SELECT 1 FROM proposals p WHERE p.campaign_id=c.id AND p.status IN ('OFFERED','HELD','BOOKED','PAYMENT_LOCK'))) AS wait_admin_without_open_offers,(SELECT count(*)::int FROM proposals WHERE gross_cents<>admin_cents+platform_cents) AS invalid_money,(SELECT count(*)::int FROM (SELECT proposal_id FROM ledger GROUP BY 1 HAVING sum(amount_cents)<>0) x) AS unbalanced_ledger,(SELECT count(*)::int FROM (SELECT advertiser_id,title FROM campaigns WHERE title LIKE 'Race %' GROUP BY 1,2 HAVING count(*)>1) x) AS duplicate_campaigns")).rows[0];
 const operations=Object.fromEntries(Object.entries(timings).map(([k,v])=>{v.sort((a,b)=>a-b);return [k,{count:v.length,p50:Math.round(v[Math.ceil(v.length*.5)-1]),p95:Math.round(v[Math.ceil(v.length*.95)-1]),p99:Math.round(v[Math.ceil(v.length*.99)-1])}]}));
 const result={pairs:pairs.length,prepared:prepared.length,offers:offers.length,outcomes,failures,checks,operations};
 await writeFile("/results/"+resultFile,JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 if(prepared.length!==pairs.length||offers.length!==pairs.length||Object.keys(failures).length||Object.values(checks).some(v=>Number(v)!==0))process.exitCode=1;
}finally{await db.end()}
