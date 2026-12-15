import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {openDb,all} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {hours,id,geoMatches} from "../packages/domain";
import {selectInventory} from "../packages/pricing/inventory";
import {observedDemand} from "../packages/pricing/demand";
import {pricingFactors,quoteV2} from "../packages/pricing";
import {InventoryMemo} from "../packages/pricing/cache";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||process.env.MARKBOT_CONNECTOR_LAB!=="false"||process.env.MARKBOT_AI_AVAILABLE!=="false")throw Error("ISOLATION_REQUIRED");
const db=await openDb(),now=Date.now(),memo=new InventoryMemo(process.env.REDIS_URL),m=new Market(db,()=>now,undefined,memo);
const geo={city:"Wide "+id()},at=new Date(now+hours(48)).toISOString();
const N=1000;
const rules={categories:["FOOD"],days:[0,1,2,3,4,5,6],startHour:0,endHour:24,weeklyLimit:7,dailyLimit:3,gapHours:4,minPayoutCents:0};
try{
 const admin=await m.createUser("Wide admin","ADMIN"),op=await m.createUser("Wide operator","OPERATOR"),conn=await m.createConnection(admin);
 for(let start=0;start<N;start+=100){
  await Promise.all(Array.from({length:Math.min(100,N-start)},async(_,j)=>{
   const i=start+j;
   const d=await m.createDestination(admin,{name:"Wide "+i,externalId:"wide:"+id(),category:"FOOD",geo:i%10===0?{city:"Other "+id()}:geo,members:50+i%950,mode:"SIMULATED",connectionId:conn.id,rules:{...rules,minNoticeHours:i%7===0?72:12}});
   if(i%13!==0)await m.verifyDestination(op,d.id);
  }));
 }
 const input={category:"FOOD",geo,scheduledAt:at,desiredAudience:10000,budgetCents:300000,creative:{presentation:"TEXT"}};
 const c={category:input.category,geo,scheduled_at:at,mode:"SIMULATED"};
 let before=db.metrics!.reads,t=performance.now();
 const candidates=[];
 for(const d of await all(db,"SELECT * FROM destinations WHERE state='ACTIVE' AND mode='SIMULATED'")){
  if(!geoMatches(geo,d.geo))continue;
  const r=await m.rule(db,d.id);
  if(r&&await m.eligible(db,c,d,r))candidates.push({d,r});
 }
 const config=await m.pricingConfig(db),available=candidates.reduce((s,x)=>s+x.d.members,0);
 const demand=await observedDemand(db,c,available,input.desiredAudience,now);
 const priced=candidates.map(({d,r})=>({d,price:quoteV2(d.members,r.share_bps,r.rules.minPayoutCents,pricingFactors(geo,Date.parse(at),now,input.creative,demand.scarcity,1),config.parameters)}));
 const expected=selectInventory(priced,input.budgetCents,input.desiredAudience,false);
 const reference={ms:performance.now()-t,reads:db.metrics!.reads-before,eligible:candidates.length,coverage:expected.coverage,cost:expected.cost,count:expected.selected.length,optimal:expected.optimal};
 const samples=[];
 for(let i=0;i<7;i++){
  before=db.metrics!.reads;t=performance.now();
  const result=await m.estimateInventory(input);
  assert.equal(result.coverage,expected.coverage);assert.equal(result.cost,expected.cost);assert.equal(result.count,expected.selected.length);assert.equal(result.optimal,expected.optimal);
  samples.push({ms:performance.now()-t,reads:db.metrics!.reads-before});
 }
 const adv=await m.createUser("Wide advertiser","ADVERTISER"),campaign=await m.createCampaign(adv,{category:input.category,geo,scheduledAt:at,desiredAudience:input.desiredAudience,budgetCents:input.budgetCents,title:"Wide matching",mode:"SIMULATED"});
 const rev=await m.addCreative(adv,campaign.id,{text:"Wide benchmark",media:[],presentation:"TEXT"});await m.approveCreative(adv,campaign.id,rev.id,rev.hash);
 before=db.metrics!.reads;t=performance.now();const matched=await m.match(adv,campaign.id);
 assert.equal(matched.offers,expected.selected.length);assert.equal(matched.estimatedCents,expected.cost);assert.equal(matched.potentialAudience,expected.coverage);
 const match={ms:performance.now()-t,reads:db.metrics!.reads-before,...matched};
 assert.ok(memo.metrics.hits>=6);
 const secondMemo=new InventoryMemo(process.env.REDIS_URL),secondMarket=new Market(db,()=>now,undefined,secondMemo);
 try{
  // The write is asynchronous; allow the second client to establish its connection.
  await Bun.sleep(150);
  const shared=await secondMarket.estimateInventory(input);
  assert.equal(shared.cost,expected.cost);assert.equal(secondMemo.metrics.redisHits,1);
  const chosen=expected.selected[0].d.id;
  await m.pauseDestination(admin,chosen);
  const after=await secondMarket.estimateInventory(input);
  assert.equal(secondMemo.metrics.misses,1);
  assert.ok(after.count>0);
 }finally{secondMemo.close();}
 let burst:null|Record<string,unknown>=null;
 if(process.argv.includes("--burst")){
  // All advertisers compete for the same active inventory, not disjoint cities.
  const count=24;
  const buyers=await Promise.all(Array.from({length:count},async()=>{
   const actor=await m.createUser("Wide burst advertiser","ADVERTISER");
   const c=await m.createCampaign(actor,{category:input.category,geo,scheduledAt:at,desiredAudience:input.desiredAudience,budgetCents:input.budgetCents,title:"Wide burst",mode:"SIMULATED"});
   const r=await m.addCreative(actor,c.id,{text:"Wide shared market",media:[],presentation:"TEXT"});await m.approveCreative(actor,c.id,r.id,r.hash);
   return {actor,c};
  }));
  const started=performance.now();
  const runs=await Promise.all(buyers.map(async({actor,c})=>{
   const t=performance.now(),r=await m.match(actor,c.id);
   assert.ok(r.estimatedCents<=input.budgetCents&&r.offers>0);
   return {campaign:c.id,ms:performance.now()-t,...r};
  }));
  const elapsedMs=performance.now()-started,latencies=runs.map(r=>r.ms).sort((a,b)=>a-b);
  const ids=buyers.map(x=>x.c.id);
  const offers=await all(db,"SELECT p.id,p.destination_id,p.campaign_id,p.slot_at,o.id AS notification_id FROM proposals p JOIN outbox o ON o.proposal_id=p.id WHERE p.campaign_id=ANY($1::text[]) AND p.status='OFFERED' AND o.kind='PROPOSAL'",[ids]);
  assert.equal(offers.length,runs.reduce((s,r)=>s+r.offers,0));
  assert.equal(new Set(offers.map(o=>o.campaign_id+":"+o.destination_id+":"+o.slot_at)).size,offers.length);
  const grouped=new Map<string,typeof offers>();
  for(const o of offers){const k=o.destination_id+":"+o.slot_at;grouped.set(k,[...(grouped.get(k)??[]),o]);}
  const rivals=[...grouped.values()].find(o=>o.length>=2);
  assert.ok(rivals,"SHARED_MARKET_MUST_HAVE_COMPETING_OFFERS");
  const pair=rivals.slice(0,2);
  await Promise.all(pair.map(o=>m.ack(admin,o.notification_id)));
  const race=await Promise.allSettled(pair.map(o=>m.decide(admin,o.id,"APPROVE")));
  assert.equal(race.filter(r=>r.status==="fulfilled").length,1);
  const rejection=race.find(r=>r.status==="rejected");
  assert.ok(rejection?.status==="rejected"&&String(rejection.reason).includes("DESTINATION_UNAVAILABLE"));
  const duplicates=await all(db,"SELECT destination_id,slot_at FROM proposals WHERE campaign_id=ANY($1::text[]) AND status IN ('HELD','PAYMENT_LOCK','BOOKED','PUBLISHED','SETTLED') GROUP BY 1,2 HAVING count(*)>1",[ids]);
  assert.equal(duplicates.length,0);
  burst={campaigns:count,elapsedMs,p50:latencies[Math.ceil(count*.5)-1],p95:latencies[Math.ceil(count*.95)-1],p99:latencies[count-1],offers:offers.length,budgetViolations:0,duplicateReservations:duplicates.length,competingApprovalAccepted:1,competingApprovalRejected:1};
 }
 const result={destinations:N,reference,samples,match,burst,cache:memo.metrics,redisCrossProcessHit:true,changedInventoryCacheMiss:true,passed:true};
 await writeFile("/results/matching-wide.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{memo.close();await db.close()}
