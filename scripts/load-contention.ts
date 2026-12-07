import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {openDb,one,all} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {DomainError,id,hours} from "../packages/domain";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||process.env.MARKBOT_CONNECTOR_LAB!=="false")throw Error("ISOLATION_REQUIRED");
const db=await openDb(),now=Date.now(),m=new Market(db,()=>now);
const rules={categories:["FOOD"],days:[0,1,2,3,4,5,6],startHour:0,endHour:24,weeklyLimit:7,dailyLimit:3,gapHours:4,minPayoutCents:0};
const N=100;
async function fixture(autoApprove:boolean){
 const admin=await m.createUser("Contention admin","ADMIN"),op=await m.createUser("Contention operator","OPERATOR");
 const conn=await m.createConnection(admin),geo={country:"Brasil",state:"RS",city:"Contention "+id()};
 const d=await m.createDestination(admin,{name:"Shared group",externalId:"shared:"+id(),category:"FOOD",geo,members:1000,mode:"SIMULATED",connectionId:conn.id,rules:{...rules,autoApprove}});
 await m.verifyDestination(op,d.id);
 const campaigns=await Promise.all(Array.from({length:N},async(_,i)=>{
  const adv=await m.createUser("Contention advertiser","ADVERTISER");
  const c=await m.createCampaign(adv,{title:"Shared "+i,category:"FOOD",geo,desiredAudience:1000,budgetCents:60000,scheduledAt:new Date(now+hours(48+i%2)).toISOString(),mode:"SIMULATED"});
  const rev=await m.addCreative(adv,c.id,{text:"Shared inventory",media:[]});
  await m.approveCreative(adv,c.id,rev.id,rev.hash);
  if(autoApprove){
   const p=await m.checkoutUpfront(adv,c.id,60000,true);
   const payment=await one(db,"SELECT provider_ref FROM payments WHERE id=$1",[p.id]);
   await m.payment(op,payment.provider_ref,60000,id());
  }
  return {adv,c};
 }));
 await Promise.all(campaigns.map(({adv,c})=>m.match(adv,c.id)));
 const offered=await all(db,"SELECT p.id,o.id AS notification FROM proposals p JOIN outbox o ON o.proposal_id=p.id WHERE p.destination_id=$1 AND p.status='OFFERED'",[d.id]);
 if(!autoApprove){
  assert.equal(offered.length,N);
  await Promise.all(offered.map(p=>m.ack(admin,p.notification)));
  const decisions=await Promise.allSettled(offered.map(p=>m.decide(admin,p.id,"APPROVE")));
  assert.equal(decisions.filter(r=>r.status==="fulfilled").length,1);
  for(const r of decisions)if(r.status==="rejected")assert.ok(r.reason instanceof DomainError&&r.reason.code==="DESTINATION_UNAVAILABLE",String(r.reason));
 }
 const held=await all(db,"SELECT * FROM proposals WHERE destination_id=$1 AND status='HELD'",[d.id]);
 assert.equal(held.length,1);
 return {campaigns:N,offered:offered.length,held:held.length,autoApprove};
}
try{
 const manual=await fixture(false),automatic=await fixture(true);
 const rows=await all(db,"SELECT p.destination_id FROM proposals p JOIN proposals x ON x.destination_id=p.destination_id AND x.id>p.id AND abs(extract(epoch FROM (p.slot_at-x.slot_at)))<14400 WHERE p.status='HELD' AND x.status='HELD'");
 assert.equal(rows.length,0);
 const result={manual,automatic,overlappingHolds:rows.length,passed:true};
 await writeFile("/results/contention-final.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await db.close()}
