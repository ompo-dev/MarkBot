import {openDb} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {buildApp} from "../apps/api/index";
import {Jobs} from "../packages/jobs";
import {InventoryMemo} from "../packages/pricing/cache";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||process.env.MARKBOT_CONNECTOR_LAB!=="false"||process.env.MARKBOT_AI_AVAILABLE!=="false")throw Error("ISOLATION_REQUIRED");
const db=await openDb();let clock=Date.now();const memo=new InventoryMemo(process.env.REDIS_URL);const market=new Market(db,()=>clock,undefined,memo);
const jobs=new Jobs(db,process.env.REDIS_URL!,"markbot-test-load");
await jobs.start("market",()=>market.tick(),false);
await jobs.start("whatsapp",async()=>({simulated:true}),false);
const app=buildApp(market,undefined,undefined,undefined,undefined,jobs)
 .post("/__load/clock",({body})=>{const t=Number((body as any).now);if(!Number.isFinite(t))throw Error("INVALID_CLOCK");clock=t;return {clock}})
 .post("/__load/tick",async()=>{await market.tick();return {ok:true}})
 .post("/__load/relay",async()=>{await jobs.relay();return jobs.status()})
 .get("/__load/metrics",async()=>({db:db.metrics,solverCache:memo.metrics,queues:await jobs.status(),memory:process.memoryUsage(),cpu:process.cpuUsage(),uptime:process.uptime()}));
app.listen({hostname:"0.0.0.0",port:3000});
console.log("Isolated load API ready");
