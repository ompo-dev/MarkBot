import {randomUUID} from "node:crypto";
import {writeFile} from "node:fs/promises";
import {openDb,one} from "../packages/db";
import {Jobs} from "../packages/jobs";

if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||process.env.MARKBOT_CONNECTOR_LAB!=="false"||process.env.MARKBOT_AI_AVAILABLE!=="false")throw Error("ISOLATION_REQUIRED");
const db=await openDb();
const jobs=new Jobs(db,process.env.REDIS_URL!,"markbot-test-queue-"+randomUUID(),{attempts:2,backoff:{type:"exponential",delay:50},removeOnComplete:{age:86400,count:1000},removeOnFail:false});
const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));
const pending=async()=>Number((await one(db,"SELECT count(*)::int AS n FROM job_outbox WHERE completed_at IS NULL")).n);
const waitFor=async(fn:()=>Promise<boolean>)=>{const limit=performance.now()+15000;while(performance.now()<limit){if(await fn())return;await sleep(50)}throw Error("QUEUE_TEST_TIMEOUT")};
const seed=async(n:number)=>db.query("INSERT INTO job_outbox(id,queue,kind) SELECT x,'market','tick' FROM unnest($1::text[]) AS x",[Array.from({length:n},()=>randomUUID())]);
let attempts=0,permanentFailure=false;
try{
 if(await pending())throw Error("TEST_REQUIRES_EMPTY_OUTBOX");
 await jobs.start("market",async()=>{attempts++;if(permanentFailure||attempts===1)throw Error("INJECTED_TEST_FAILURE")},false);
 await seed(500);
 await jobs.relay();
 await waitFor(async()=>await pending()===0);
 if(attempts!==2)throw Error("BATCH_RETRY_INVALID");
 const first={signals:500,handlerAttempts:attempts,pending:await pending(),status:await jobs.status()};
 permanentFailure=true;
 await seed(20);await jobs.relay();
 await waitFor(async()=>Boolean((await jobs.failed()).length)&&Boolean((await one(db,"SELECT count(*)::int AS n FROM job_failures WHERE retried_at IS NULL")).n));
 const failed=(await jobs.failed())[0];
 if(await pending()!==20||Number(attempts)!==4)throw Error("FAILED_BATCH_LOST");
 await db.query("UPDATE job_outbox SET enqueued_at=now()-interval '2 minutes' WHERE completed_at IS NULL");
 await jobs.relay();await sleep(200);
 if(Number(attempts)!==4||(await jobs.failed()).length!==1)throw Error("FAILED_JOB_RECREATED");
 permanentFailure=false;
 await jobs.retry("market",failed.jobId!);
 await waitFor(async()=>await pending()===0);
 if(Number(attempts)!==5||Number((await one(db,"SELECT count(*)::int AS n FROM job_failures WHERE retried_at IS NOT NULL")).n)!==1)throw Error("MANUAL_RETRY_INVALID");
 let flushes=0;
 await jobs.start("whatsapp",async()=>{flushes++},false);
 await db.query("INSERT INTO job_outbox(id,queue,kind) SELECT x,'whatsapp','flush' FROM unnest($1::text[]) AS x",[Array.from({length:25},()=>randomUUID())]);
 await Promise.all([jobs.relay(),jobs.relay()]);
 await waitFor(async()=>await pending()===0);
 if(flushes!==5)throw Error("WHATSAPP_BATCH_DUPLICATION");
 const result={first,second:{signals:20,attemptsBeforeRetry:4,totalHandlerAttempts:attempts,failedJobPreserved:true,manualRetrySucceeded:true,pending:await pending(),status:await jobs.status()},whatsapp:{signals:25,flushes}};
 await writeFile("/results/queue-final.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{
 await jobs.cleanTestQueues();
 await jobs.close();
 await db.close();
}
