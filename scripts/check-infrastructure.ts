import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {openDb,one} from "../packages/db";
import {ReadSide} from "../packages/db/read-side";
import {Jobs} from "../packages/jobs";
const redis=process.env.REDIS_URL;if(!redis)throw Error("REDIS_URL_REQUIRED");
const primary=await openDb(),read=new ReadSide(primary);
const isolated=await openDb({url:"",dir:"memory://"});
const jobs=new Jobs(isolated,redis,"markbot-test-"+randomUUID(),{attempts:3,backoff:{type:"exponential",delay:50},removeOnComplete:{age:86400,count:1000},removeOnFail:false});
async function waitFor(fn:()=>Promise<boolean>){for(let n=0;n<160;n++){if(await fn())return;await Bun.sleep(50)}throw Error("Timeout");}
try{
 assert.equal((await read.run(q=>one(q,"SELECT pg_is_in_recovery() AS standby")))?.standby,true);
 assert.equal(read.metrics.replicaReads,1);
 await assert.rejects(read.run(q=>q.query("DELETE FROM campaigns WHERE false")),/READ_MODEL_WRITE_FORBIDDEN/);
 const fallback=new ReadSide(primary,"postgres://127.0.0.1:1/not_available");
 try{assert.equal((await fallback.run(q=>one(q,"SELECT pg_is_in_recovery() AS standby")))?.standby,false);assert.equal(fallback.metrics.replicaFallbacks,1);await assert.rejects(fallback.run(q=>q.query("DELETE FROM campaigns WHERE false")),/READ_MODEL_WRITE_FORBIDDEN/);}finally{await fallback.close();}
 let attempts=0,fail=false;
 await jobs.start("market",async()=>{attempts++;if(fail||attempts===1)throw new Error("Synthetic failure")},false);
 const event=randomUUID();await isolated.query("INSERT INTO job_outbox(id,queue,kind) VALUES($1,'market','tick')",[event]);
 await jobs.relay();await isolated.query("UPDATE job_outbox SET enqueued_at=NULL WHERE id=$1",[event]);await jobs.relay();
 await waitFor(async()=>!!(await one(isolated,"SELECT completed_at FROM job_outbox WHERE id=$1",[event]))?.completed_at);
 assert.equal(attempts,2);
 fail=true;const failed=await jobs.trigger("market");
 await waitFor(async()=>(await jobs.failed()).some(j=>j.jobId===failed.jobId));
 await waitFor(async()=>!!await one(isolated,"SELECT id FROM job_failures WHERE id=$1",["market-"+failed.jobId]));
 assert.equal((await jobs.failed()).find(j=>j.jobId===failed.jobId)?.attempts,3);
 fail=false;await jobs.retry("market",failed.jobId!);await waitFor(async()=>!(await jobs.failed()).some(j=>j.jobId===failed.jobId)&&((await jobs.status()).market.completed??0)>=2);
 console.log("Infrastructure: physical replica, primary fallback, write rejection, outbox deduplication, retry, retained dead letter and manual recovery passed.");
}finally{await jobs.cleanTestQueues();await jobs.close();await isolated.close();await read.close();await primary.close();}
