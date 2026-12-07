import {openDb,one} from "../packages/db";
const url=process.env.DATABASE_URL,runtime=process.env.MARKBOT_RUNTIME_DB_PASSWORD,read=process.env.MARKBOT_READ_DB_PASSWORD,repl=process.env.MARKBOT_REPLICATION_DB_PASSWORD;
if(!url||!runtime||!read||!repl||![runtime,read,repl].every(x=>/^[a-f0-9]{64}$/.test(x))||new Set([runtime,read,repl]).size!==3)throw Error("DISTINCT_DATABASE_CREDENTIALS_REQUIRED");
const db=await openDb({url,migrate:true});
try{
 await db.tx(async q=>{
  for(const [name,password] of [["markbot_runtime",runtime],["markbot_readonly",read]] as const){
   const role=await one(q,"SELECT rolname FROM pg_roles WHERE rolname=$1",[name]);
   const command=await one(q,"SELECT format('%s ROLE %I LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT PASSWORD %L',$1::text,$2::text,$3::text) AS statement",[role?"ALTER":"CREATE",name,password]);
   await q.query(command.statement);
  }
  const replicator=await one(q,"SELECT rolname FROM pg_roles WHERE rolname='markbot_replication'");
  const replicationCommand=await one(q,"SELECT format('%s ROLE markbot_replication LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE REPLICATION NOINHERIT PASSWORD %L',$1::text,$2::text) AS statement",[replicator?"ALTER":"CREATE",repl]);
  await q.query(replicationCommand.statement);
  await q.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
  await q.query("GRANT USAGE ON SCHEMA public TO markbot_runtime,markbot_readonly");
  await q.query("GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO markbot_runtime");
  await q.query("GRANT SELECT ON ALL TABLES IN SCHEMA public TO markbot_readonly");
  await q.query("GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO markbot_runtime");
  await q.query("REVOKE UPDATE,DELETE,TRUNCATE ON ledger,audit,proposal_events FROM markbot_runtime");
  await q.query("REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON pricing_parameters,projection_migrations,admin_ledger_totals FROM markbot_runtime");
  await q.query("ALTER ROLE markbot_readonly SET default_transaction_read_only=on");
  await q.query("INSERT INTO projection_migrations(name) VALUES('security_runtime_v1') ON CONFLICT DO NOTHING");
 });
 console.log("Managed schema and restricted runtime/read roles ready");
}catch{throw Error("MANAGED_SCHEMA_MIGRATION_FAILED");}
finally{await db.close();}
