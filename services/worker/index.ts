import {openDb} from "../../packages/db";
import {Market} from "../../packages/campaigns/market";
import {Jobs} from "../../packages/jobs";
import {writeFile} from "node:fs/promises";
import {InventoryMemo} from "../../packages/pricing/cache";
const db=await openDb(),url=process.env.REDIS_URL;
if(!url)throw Error("REDIS_URL_REQUIRED");
const memo=new InventoryMemo(url),m=new Market(db,undefined,undefined,memo);
const jobs=new Jobs(db,url);
let lastCleanup=0;
await jobs.start("market",async()=>{await m.tick();if(Date.now()-lastCleanup>=60000){await db.query("DELETE FROM ai_self_sessions WHERE expires_at<=now()");await db.query("DELETE FROM ai_self_menus WHERE expires_at<=now()");await db.query("DELETE FROM ai_self_events WHERE created_at<now()-interval '7 days'");lastCleanup=Date.now();}});
let active:Promise<void>|undefined,stopping=false;
function relay(){if(active||stopping)return;active=(async()=>{try{await jobs.relay();await writeFile("/tmp/markbot-worker-health",String(Date.now()))}catch(e){console.error("outbox relay failed",e instanceof Error?e.name:"unknown")}finally{active=undefined}})();}
relay();
const timer=setInterval(relay,2000);
console.log("MarkBot market worker ready");
const shutdown=async()=>{if(stopping)return;stopping=true;clearInterval(timer);await active;await jobs.close();memo.close();await db.close();process.exit(0)};
process.on("SIGINT",shutdown);process.on("SIGTERM",shutdown);
