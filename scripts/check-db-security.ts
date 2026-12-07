import assert from "node:assert/strict";
import {Pool} from "pg";
import IORedis from "ioredis";
import {writeFile} from "node:fs/promises";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||process.env.MARKBOT_CONNECTOR_LAB!=="false"||process.env.MARKBOT_AI_AVAILABLE!=="false")throw Error("ISOLATION_REQUIRED");
const runtime=new Pool({connectionString:process.env.SECURITY_RUNTIME_URL,max:2}),readonly=new Pool({connectionString:process.env.SECURITY_READ_URL,max:2});
const redis=new IORedis(process.env.REDIS_URL!,{maxRetriesPerRequest:0}),unauth=new IORedis("redis://redis:6379",{maxRetriesPerRequest:0});
redis.on("error",()=>{});unauth.on("error",()=>{});
try{
 const permissions=(await runtime.query("SELECT current_user AS name,rolsuper,rolcreaterole,rolcreatedb,rolreplication FROM pg_roles WHERE rolname=current_user")).rows[0];
 assert.deepEqual(permissions,{name:"markbot_runtime",rolsuper:false,rolcreaterole:false,rolcreatedb:false,rolreplication:false});
 const rejected:string[]=[];
 const deny=async(name:string,fn:()=>Promise<unknown>)=>{await assert.rejects(fn,(e:any)=>["42501","25006"].includes(e.code));rejected.push(name);};
 await deny("schema_create",()=>runtime.query("CREATE TABLE public.security_fixture_forbidden(id int)"));
 await deny("ledger_update",()=>runtime.query("UPDATE ledger SET amount_cents=0 WHERE false"));
 await deny("ledger_delete",()=>runtime.query("DELETE FROM ledger WHERE false"));
 await deny("audit_delete",()=>runtime.query("DELETE FROM audit WHERE false"));
 await deny("pricing_mutation",()=>runtime.query("UPDATE pricing_parameters SET parameters='{}' WHERE false"));
 await deny("projection_mutation",()=>runtime.query("DELETE FROM admin_ledger_totals WHERE false"));
 await deny("migration_marker_mutation",()=>runtime.query("DELETE FROM projection_migrations WHERE false"));
 assert.equal((await readonly.query("SELECT pg_is_in_recovery() AS standby")).rows[0].standby,true);
 await deny("replica_mutation",()=>readonly.query("DELETE FROM campaigns WHERE false"));
 const readPrimary=new Pool({connectionString:process.env.SECURITY_READ_URL!.replace("@postgres-read:","@postgres:")});
 try{const c=await readPrimary.connect();try{await c.query("SET default_transaction_read_only=off");await deny("readonly_primary_mutation",()=>c.query("DELETE FROM campaigns WHERE false"));}finally{c.release();}}finally{await readPrimary.end();}
 await assert.rejects(unauth.ping(),/NOAUTH/);
 assert.equal(await redis.ping(),"PONG");
 const result={permissions,rejected,redisUnauthenticatedRejected:true,redisAuthenticated:true,replicaReadOnly:true};
 await writeFile("/results/security-db.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{await runtime.end();await readonly.end();redis.disconnect();unauth.disconnect();}
