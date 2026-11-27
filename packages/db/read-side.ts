import {Pool,type PoolClient} from "pg";
import type {Database,Query,Row} from "./index";
import {DomainError} from "../domain";
// Authentication and commands remain on primary. Each read snapshot uses one connection.
// A fresh primary WAL watermark prevents stale reads following acknowledged writes.
export class ReadSide {
 private pool?:Pool;
 readonly metrics={replicaReads:0,primaryReads:0,replicaFallbacks:0,replicaStatements:0};
 constructor(private primary:Database,url=process.env.READ_DATABASE_URL){
  if(url)this.pool=new Pool({connectionString:url,max:12,connectionTimeoutMillis:1000,statement_timeout:5000});
  this.pool?.on("error",()=>{});
 }
 async run<T>(fn:(db:Database)=>Promise<T>):Promise<T>{
  const readonly=(q:Query,replica=false):Database=>{
   const query:Query["query"]=async(sql,params=[])=>{if(!/^\s*SELECT\b/i.test(sql)||/\bFOR\s+(?:UPDATE|SHARE)\b/i.test(sql))throw new DomainError("READ_MODEL_WRITE_FORBIDDEN",500);if(replica)this.metrics.replicaStatements++;return q.query(sql,params);};
   return {query,tx:async f=>f({query}),close:async()=>{}};
  };
  if(this.pool){
   let c:PoolClient|undefined;
   try{
    const lsn=(await this.primary.query("SELECT pg_current_wal_lsn()::text AS lsn")).rows[0].lsn;
    c=await this.pool.connect();
    const state=(await c.query("SELECT pg_is_in_recovery() AS standby,pg_last_wal_replay_lsn()>=$1::pg_lsn AS caught_up",[lsn])).rows[0];
    if(state.standby&&state.caught_up){
     await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
     const query:Query["query"]=async<T extends Row>(sql:string,params:unknown[]=[])=>c!.query<T>(sql,params);
     const db=readonly({query},true);
     const result=await fn(db);await c.query("COMMIT");this.metrics.replicaReads++;return result;
    }
   }catch(e){if(c)await c.query("ROLLBACK").catch(()=>{});if(e instanceof DomainError)throw e;}
   finally{c?.release();}
   this.metrics.replicaFallbacks++;
  }
  this.metrics.primaryReads++;return this.primary.readTx?this.primary.readTx(q=>fn(readonly(q))):fn(readonly(this.primary));
 }
 async status(){
  if(!this.pool)return {configured:false,...this.metrics};
  try{const r=(await this.pool.query("SELECT pg_is_in_recovery() AS standby,pg_last_wal_replay_lsn()::text AS replay_lsn")).rows[0];return {configured:true,...r,...this.metrics};}
  catch{return {configured:true,standby:false,unavailable:true,...this.metrics};}
 }
 async close(){await this.pool?.end();}
}
