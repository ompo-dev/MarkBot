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
   if(outboxId&&await one(this.db,"SELECT id FROM job_outbox WHERE id=$1 AND completed_at IS NOT NULL",[outboxId]))return {duplicate:true};
   await handler();
   if(outboxId)await this.db.query("UPDATE job_outbox SET completed_at=now() WHERE id=$1 AND completed_at IS NULL",[outboxId]);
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
  const rows=await all(this.db,"SELECT id,queue,kind FROM job_outbox WHERE completed_at IS NULL AND (enqueued_at IS NULL OR enqueued_at<now()-interval '1 minute') ORDER BY created_at LIMIT 100");
  for(const row of rows){
   const q=this.queues[row.queue as QueueKind];if(!q)continue;
   const jobId="outbox-"+row.id;
   // A retained failed job must remain visible for operator retry, not be silently recreated.
   await q.add(row.kind,{outboxId:row.id},{jobId});
   await this.db.query("UPDATE job_outbox SET enqueued_at=now() WHERE id=$1 AND completed_at IS NULL",[row.id]);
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
