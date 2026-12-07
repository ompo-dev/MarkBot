import {Queue,Worker, type Job} from "bullmq";
import IORedis from "ioredis";
import {all,one,type Database} from "../db";
import {randomUUID} from "node:crypto";
export type QueueKind="market"|"whatsapp";
const names={market:"markbot-market",whatsapp:"markbot-whatsapp"} as const;
const defaults={attempts:5,backoff:{type:"exponential" as const,delay:1000},removeOnComplete:{age:86400,count:1000},removeOnFail:false};
export class Jobs {
 private redis:IORedis;
 private queues:Record<QueueKind,Queue>;
 private workers:Worker[]=[];
 constructor(private db:Database,url:string,private prefix="bull",private options=defaults){
  this.redis=new IORedis(url,{maxRetriesPerRequest:null});
  this.redis.on("error",()=>{});
  this.queues={market:new Queue(names.market,{prefix,connection:this.redis,defaultJobOptions:options}),whatsapp:new Queue(names.whatsapp,{prefix,connection:this.redis,defaultJobOptions:options})};
  for(const q of Object.values(this.queues))q.on("error",()=>{});
 }
 async start(kind:QueueKind,handler:()=>Promise<unknown>,schedule=true){
  const q=this.queues[kind];
  await q.setGlobalConcurrency(1);
  if(schedule)await q.upsertJobScheduler("periodic-"+kind,{every:15000},{name:kind==="market"?"tick":"flush",data:{},opts:this.options});
  const worker=new Worker(names[kind],async(job:Job)=>{
   if(job.name!==(kind==="market"?"tick":"flush"))throw Error("UNKNOWN_JOB");
   const outboxId=typeof job.data.outboxId==="string"?job.data.outboxId:null;
   const batchId=typeof job.data.outboxBatchId==="string"?job.data.outboxBatchId:null;
   if(outboxId&&await one(this.db,"SELECT id FROM job_outbox WHERE id=$1 AND completed_at IS NOT NULL",[outboxId]))return {duplicate:true};
   if(batchId&&!await one(this.db,"SELECT id FROM job_outbox WHERE batch_id=$1 AND queue=$2 AND completed_at IS NULL LIMIT 1",[batchId,kind]))return {duplicate:true};
   await handler();
   if(outboxId)await this.db.query("UPDATE job_outbox SET completed_at=now() WHERE id=$1 AND completed_at IS NULL",[outboxId]);
   if(batchId)await this.db.query("UPDATE job_outbox SET completed_at=now() WHERE batch_id=$1 AND queue=$2 AND completed_at IS NULL",[batchId,kind]);
   return {ok:true};
  },{prefix:this.prefix,connection:this.redis,concurrency:1,lockDuration:120000,maxStalledCount:2});
  worker.on("error",()=>{});
  worker.on("failed",(job,e)=>{
   if(job&&job.attemptsMade>=(job.opts.attempts??1))void this.recordFailure(kind,job,e).catch(()=>{});
  });
  this.workers.push(worker);
  await worker.waitUntilReady();
 }
 private async recordFailure(kind:QueueKind,job:Job,e:Error){
  await this.db.query("INSERT INTO job_failures(id,queue,kind,attempts,error_class) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO NOTHING",[kind+"-"+job.id,kind,job.name,job.attemptsMade,e.name.slice(0,80)]);
 }
 async relay(){
  // Durable microbatches: a market tick scans due work; WhatsApp flush
  // processes up to five offers per admin. Keep each wake-up batch <=5.
  // Independent queue partitions are claimed without blocking other relays.
  await Promise.all((["market","whatsapp"] as const).map(kind=>this.db.query(
    "WITH claimed AS (SELECT id,created_at FROM job_outbox WHERE queue=$2 AND completed_at IS NULL AND batch_id IS NULL AND enqueued_at IS NULL ORDER BY created_at,id LIMIT 2000 FOR UPDATE SKIP LOCKED), ranked AS (SELECT id,(row_number() OVER (ORDER BY created_at,id)-1)/$3::bigint AS bucket FROM claimed) UPDATE job_outbox o SET batch_id=$1||'-'||r.bucket::text FROM ranked r WHERE o.id=r.id AND o.batch_id IS NULL AND o.completed_at IS NULL",
    [randomUUID(),kind,kind==="market"?500:5])));
  const rows=(await Promise.all((["market","whatsapp"] as const).map(kind=>all(this.db,"SELECT id,queue,kind,batch_id FROM job_outbox WHERE queue=$1 AND completed_at IS NULL AND (enqueued_at IS NULL OR enqueued_at<now()-interval '1 minute') ORDER BY created_at,id LIMIT 2000",[kind])))).flat();
  for(const kind of ["market","whatsapp"] as const){
   const selected=rows.filter(r=>r.queue===kind);
   const batches=[...new Set(selected.filter(r=>r.batch_id).map(r=>String(r.batch_id)))];
   const singles=selected.filter(r=>!r.batch_id);
   // Stable job identifiers preserve retry visibility even after relay restarts.
   if(!batches.length&&!singles.length)continue;
   await this.queues[kind].addBulk([...batches.map(b=>({name:kind==="market"?"tick":"flush",data:{outboxBatchId:b},opts:{jobId:"outbox-batch-"+b}})),...singles.map(r=>({name:r.kind,data:{outboxId:r.id},opts:{jobId:"outbox-"+r.id}}))]);
   if(batches.length)await this.db.query("UPDATE job_outbox SET enqueued_at=now() WHERE batch_id=ANY($1::text[]) AND completed_at IS NULL",[batches]);
   if(singles.length)await this.db.query("UPDATE job_outbox SET enqueued_at=now() WHERE id=ANY($1::text[]) AND completed_at IS NULL",[singles.map(r=>r.id)]);
  }
 }
 async trigger(kind:QueueKind){const job=await this.queues[kind].add(kind==="market"?"tick":"flush",{},{jobId:"manual-"+randomUUID()});return {queued:true,jobId:job.id};}
 async status(){return Object.fromEntries(await Promise.all(Object.entries(this.queues).map(async([kind,q])=>[kind,await q.getJobCounts("waiting","active","delayed","completed","failed")])));}
 async failed(){return (await Promise.all(Object.entries(this.queues).map(async([queue,q])=>(await q.getFailed(0,49)).map(j=>({queue,jobId:j.id,kind:j.name,attempts:j.attemptsMade,finishedAt:j.finishedOn}))))).flat();}
 async cleanTestQueues(){if(!this.prefix.startsWith("markbot-test-"))throw Error("TEST_ONLY");await Promise.all(this.workers.map(w=>w.close()));this.workers=[];for(const q of Object.values(this.queues))await q.obliterate({force:true});}
 async retry(kind:QueueKind,jobId:string){
  const job=await this.queues[kind].getJob(jobId);
  if(!job||await job.getState()!=="failed")throw Error("FAILED_JOB_NOT_FOUND");
  await job.retry("failed",{resetAttemptsMade:true,resetAttemptsStarted:true});
  await this.db.query("UPDATE job_failures SET retried_at=now() WHERE id=$1",[kind+"-"+jobId]);return {queued:true};
 }
 async close(){await Promise.all(this.workers.map(w=>w.close()));await Promise.all(Object.values(this.queues).map(q=>q.close()));await this.redis.quit();}
}
