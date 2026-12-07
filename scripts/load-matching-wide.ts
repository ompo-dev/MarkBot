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
 const result={destinations:N,reference,samples,match,cache:memo.metrics,redisCrossProcessHit:true,changedInventoryCacheMiss:true,passed:true};
 await writeFile("/results/matching-wide.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{memo.close();await db.close()}
