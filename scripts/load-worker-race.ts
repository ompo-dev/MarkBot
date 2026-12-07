import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {openDb,one} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {id,hours} from "../packages/domain";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||process.env.MARKBOT_CONNECTOR_LAB!=="false"||process.env.MARKBOT_AI_AVAILABLE!=="false")throw Error("ISOLATION_REQUIRED");
const db=await openDb();
let clock=Date.now();const at=clock+hours(48),m=new Market(db,()=>clock),m2=new Market(db,()=>clock);
const title="Worker race "+id(),N=64;
const op=await m.createUser("Worker race operator","OPERATOR");
try{
 const created=await Promise.all(Array.from({length:N},async(_,i)=>{
  const a=await m.createUser("Worker race admin","ADMIN"),b=await m.createUser("Worker race advertiser","ADVERTISER");
  const conn=await m.createConnection(a),geo={city:title+" "+i};
  const d=await m.createDestination(a,{name:"Worker race",externalId:"worker-race:"+id(),category:"FOOD",geo,members:1000,mode:"SIMULATED",connectionId:conn.id,rules:{categories:["FOOD"],days:[0,1,2,3,4,5,6],startHour:0,endHour:24,weeklyLimit:7,minPayoutCents:0}});
  await m.verifyDestination(op,d.id);
  const c=await m.createCampaign(b,{title,category:"FOOD",geo,desiredAudience:1000,budgetCents:60000,scheduledAt:new Date(at).toISOString(),mode:"SIMULATED"});
  const r=await m.addCreative(b,c.id,{text:"Synthetic race",media:[]});await m.approveCreative(b,c.id,r.id,r.hash);await m.match(b,c.id);
  const n=(await m.notifications(a)).find(x=>x.proposal_id)!;await m.ack(a,n.id);await m.decide(a,n.proposal_id,"APPROVE");
  const q=await m.getQuote(b,c.id),p=await m.checkout(b,c.id,q.hash);await m.payment(op,p.providerRef,p.amountCents,id());
  return c.id;
 }));
 clock=at;
 const started=performance.now(),published=await Promise.all([m.tick(),m2.tick()]);
 const publishMs=performance.now()-started;
 assert.equal(published.reduce((s,x)=>s+x.processed,0),N);
 clock=at+hours(73);
 const settled=await Promise.all([m.tick(),m2.tick()]);
 assert.equal(settled.reduce((s,x)=>s+x.settled,0),N);
 const counts=await one(db,"SELECT count(*)::int AS deliveries,count(*) FILTER(WHERE l.status='SETTLED')::int AS settled,count(*) FILTER(WHERE j.state='SIMULATED')::int AS journal FROM deliveries l JOIN proposals p ON p.id=l.proposal_id LEFT JOIN executor_journal j ON j.delivery_id=l.id WHERE p.campaign_id=ANY($1::text[])",[created]);
 assert.deepEqual(counts,{deliveries:N,settled:N,journal:N});
 const bad=await one(db,"SELECT count(*)::int AS n FROM (SELECT l.proposal_id FROM ledger l JOIN proposals p ON p.id=l.proposal_id WHERE p.campaign_id=ANY($1::text[]) GROUP BY l.proposal_id HAVING sum(l.amount_cents)<>0 OR count(*)<>5) x",[created]);
 assert.equal(bad.n,0);
 const mismatches=async()=>Number((await one(db,"SELECT count(*)::int AS n FROM (SELECT l.account,p.destination_id AS shard,sum(l.amount_cents) AS cents FROM ledger l JOIN proposals p ON p.id=l.proposal_id WHERE l.account LIKE 'ADMIN:%' GROUP BY 1,2) x FULL JOIN admin_ledger_totals t USING(account,shard) WHERE COALESCE(x.cents,0)<>COALESCE(t.amount_cents,0)")).n);
 assert.equal(await mismatches(),0);
 // Recreate the legacy pre-projection state only in this isolated database.
 const managed=process.env.MARKBOT_DB_MANAGED_SCHEMA==="true";
 if(!managed){
  await db.tx(async q=>{await q.query("DELETE FROM admin_ledger_totals");await q.query("DELETE FROM projection_migrations WHERE name='admin_ledger_totals_v1'")});
  for(let i=0;i<2;i++){const migrated=await openDb();await migrated.close();assert.equal(await mismatches(),0);}
 }
 const result={campaigns:N,concurrentTicks:2,publishMs,published,settled,counts,ledgerMismatch:bad.n,projectionMismatch:await mismatches(),backfillAndRestart:!managed,restrictedRole:managed};
 await writeFile("/results/worker-race.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await db.close()}
