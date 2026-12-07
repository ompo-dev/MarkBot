import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {openDb,one} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {ReadSide} from "../packages/db/read-side";
import {buildApp} from "../apps/api/index";
import {id,hours} from "../packages/domain";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||process.env.MARKBOT_CONNECTOR_LAB!=="false"||process.env.MARKBOT_AI_AVAILABLE!=="false")throw Error("ISOLATION_REQUIRED");
const db=await openDb();
const mode=process.argv[2]??"check";
const waitFor=async(f:()=>Promise<boolean>)=>{for(let i=0;i<120;i++){if(await f())return;await Bun.sleep(250)}throw Error("STACK_TIMEOUT")};
try{
 if(mode==="seed"){
  // The seed clock represents a past transaction sequence; the actual worker
  // subsequently sees a delivery due at the real current clock.
  const m=new Market(db,()=>Date.now()-hours(49));
  const a=await m.createUser("Infra review admin","ADMIN"),b=await m.createUser("Infra review advertiser","ADVERTISER"),op=await m.createUser("Infra review operator","OPERATOR");
  const conn=await m.createConnection(a),geo={city:"Worker "+id()};
  const d=await m.createDestination(a,{name:"Worker persistent fixture",externalId:"worker:"+id(),category:"FOOD",geo,members:1000,mode:"SIMULATED",connectionId:conn.id,rules:{categories:["FOOD"],days:[0,1,2,3,4,5,6],startHour:0,endHour:24,weeklyLimit:7,minPayoutCents:0}});
  await m.verifyDestination(op,d.id);
  const c=await m.createCampaign(b,{title:"Infra review due",category:"FOOD",geo,desiredAudience:1000,budgetCents:60000,scheduledAt:new Date(Date.now()-1000).toISOString(),mode:"SIMULATED"});
  const r=await m.addCreative(b,c.id,{text:"Synthetic worker test",media:[]});await m.approveCreative(b,c.id,r.id,r.hash);
  await m.match(b,c.id);
  const n=(await m.notifications(a)).find(x=>x.proposal_id)!;await m.ack(a,n.id);await m.decide(a,n.proposal_id,"APPROVE");
  const q=await m.getQuote(b,c.id),p=await m.checkout(b,c.id,q.hash);await m.payment(op,p.providerRef,p.amountCents,id());
  console.log("SEEDED",c.id);
 }else if(mode==="worker"){
  await waitFor(async()=>!!await one(db,"SELECT l.id FROM deliveries l JOIN proposals p ON p.id=l.proposal_id JOIN campaigns c ON c.id=p.campaign_id WHERE c.title='Infra review due' AND l.status='PUBLISHED' AND l.evidence->>'mode'='SIMULATED'"));
  console.log("REAL WORKER PUBLISHED");
 }else{
  const m=new Market(db);
  const user=await m.createUser("Replica test advertiser","ADVERTISER");
  for(let i=0;i<60;i++)await m.createCampaign(user,{title:"Report fixture "+i,category:"FOOD",geo:{},desiredAudience:1000,budgetCents:60000,scheduledAt:new Date(Date.now()+hours(48)).toISOString(),mode:"SIMULATED"});
  const before=db.metrics!.reads;
  const reports=await m.reports(user);
  const statements=db.metrics!.reads-before;
  assert.equal(reports.length,60);assert.equal(statements,7);
  const fallback=new ReadSide(db,"postgres://127.0.0.1:1/unavailable");
  try{
   const app=buildApp(m,undefined,undefined,undefined,fallback);
   const started=performance.now();
   const rs=await Promise.all(Array.from({length:40},()=>app.handle(new Request("http://localhost/v1/campaigns",{headers:{Authorization:"Bearer "+user.token}}))));
   assert.ok(rs.every(r=>r.status===200));assert.equal(fallback.metrics.replicaFallbacks,40);
   assert.equal((await rs[0].json() as any[]).length,60);
   const summary=await app.handle(new Request("http://localhost/v1/advertiser/overview?view=summary&limit=10",{headers:{Authorization:"Bearer "+user.token}}));
   assert.equal(summary.status,200);const page=await summary.json() as any;
   assert.equal(page.campaigns.length,10);assert.equal(page.page.total,60);assert.equal(page.summary.totalCampaigns,60);assert.equal(page.page.more,true);
   const full=await app.handle(new Request("http://localhost/v1/advertiser/overview?campaignId="+page.campaigns[0].id,{headers:{Authorization:"Bearer "+user.token}}));
   assert.equal(full.status,200);assert.equal((await full.json() as any).campaigns.length,1);
   assert.equal((await app.handle(new Request("http://localhost/v1/does-not-exist"))).status,404);
   assert.equal((await app.handle(new Request("http://localhost/v1/campaigns",{method:"POST",headers:{Authorization:"Bearer "+user.token,"Content-Type":"application/json"},body:"{"}))).status,400);
   const read=new ReadSide(db);
   try{
    await waitFor(async()=>!!(await read.run(q=>one(q,"SELECT pg_is_in_recovery() AS standby")))?.standby);
    const replicated=await read.run(q=>one(q,"SELECT count(*)::int AS n FROM campaigns WHERE advertiser_id=$1",[user.id]));
    assert.equal(replicated.n,60);
    await assert.rejects(read.run(q=>q.query("DELETE FROM campaigns WHERE false")),/READ_MODEL_WRITE_FORBIDDEN/);
    const replicaIdentity=await one(db,"SELECT usename,state FROM pg_stat_replication WHERE application_name='markbot-read'");
    assert.equal(replicaIdentity?.usename,"markbot_replication");assert.equal(replicaIdentity?.state,"streaming");
    const result={campaigns:reports.length,reportQueries:statements,fallbackRequests:rs.length,fallbackMs:Math.round(performance.now()-started),replicaReads:read.metrics.replicaReads,replicated:replicated.n,invalidHttpStatusPassed:true,summaryPageSize:page.campaigns.length,lazyDetailPassed:true,replicaIdentity:replicaIdentity.usename};
    await writeFile("/results/stack-review.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
   }finally{await read.close()}
  }finally{await fallback.close()}
 }
}finally{await db.close()}
