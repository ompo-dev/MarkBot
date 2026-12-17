import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { readFile, mkdir } from "node:fs/promises";
import { geoSearchKey } from "../domain";
export type Row = Record<string, any>;
export interface Query {
  query<T extends Row = Row>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
  lockScopes?(scopes: string[]): Promise<void>;
}
export interface Database extends Query {
  tx<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  scopedTx?<T>(scope: string | string[], fn: (q: Query) => Promise<T>): Promise<T>;
  readTx?<T>(fn:(q:Query)=>Promise<T>):Promise<T>;
  metrics?:{reads:number;writes:number;other:number;globalTx?:number;scopedTx?:number;poolWaitMs?:number;lockWaitMs?:number;poolWaitMaxMs?:number;lockWaitMaxMs?:number};
  close(): Promise<void>;
}
export async function openDb(
  opts: { url?: string; dir?: string; migrate?:boolean } = {},
): Promise<Database> {
  const url = opts.url ?? process.env.DATABASE_URL;
  let db: Database;
  const metrics={reads:0,writes:0,other:0,globalTx:0,scopedTx:0,poolWaitMs:0,lockWaitMs:0,poolWaitMaxMs:0,lockWaitMaxMs:0};
  const count=(sql:string)=>{const first=sql.trim().split(/\s+/,1)[0].toUpperCase();if(first==="SELECT")metrics.reads++;else if(["INSERT","UPDATE","DELETE","MERGE"].includes(first)||first==="WITH"&&/\b(INSERT|UPDATE|DELETE|MERGE)\b/i.test(sql))metrics.writes++;else metrics.other++;};
  if (url) {
    const max=Number(process.env.MARKBOT_DB_POOL_MAX??10);
    if(!Number.isInteger(max)||max<2||max>64)throw Error("INVALID_DB_POOL_MAX");
    const ca=process.env.MARKBOT_DB_CA_PEM;
    const connectionString=ca?new URL(url):undefined;
    if(connectionString)for(const key of ["sslmode","sslrootcert","sslcert","sslkey","ssl"])connectionString.searchParams.delete(key);
    const pool = new Pool({ connectionString: connectionString?.href??url,max,connectionTimeoutMillis:15000,...(ca?{ssl:{ca,rejectUnauthorized:true}}:{}) });
    pool.on("error",e=>console.error("database pool idle error",e.name));
    const query: Query["query"] = async (sql, params = []) =>{count(sql);return pool.query(sql, params);};
    const transaction = async <T>(fn: (q: Query) => Promise<T>, scope?: string | string[]) => {
      const poolStarted=performance.now();
      const c = await pool.connect();
      const poolWait=performance.now()-poolStarted;
      metrics.poolWaitMs+=poolWait;metrics.poolWaitMaxMs=Math.max(metrics.poolWaitMaxMs,poolWait);
      try {
        await c.query("BEGIN");
        const lockStarted=performance.now();
        const lockScopes=async(scopes:string[])=>{
          const keys=[...new Set(scopes)].sort();
          if(keys.length===1)await c.query("SELECT pg_advisory_xact_lock(619061,hashtext($1))",[keys[0]]);
          else if(keys.length)await c.query("SELECT pg_advisory_xact_lock(619061,hashtext(k)) FROM unnest($1::text[]) WITH ORDINALITY AS x(k,n) ORDER BY n",[keys]);
        };
        // Cross-aggregate operations retain the exclusive fence; independent
        // operations share it and serialize only on their own aggregate.
        if (scope === undefined) await c.query("SELECT pg_advisory_xact_lock(619060)");
        else {
          await c.query("SELECT pg_advisory_xact_lock_shared(619060)");
          await lockScopes(typeof scope==="string"?[scope]:scope);
        }
        const lockWait=performance.now()-lockStarted;
        metrics.lockWaitMs+=lockWait;metrics.lockWaitMaxMs=Math.max(metrics.lockWaitMaxMs,lockWait);
        if(scope===undefined)metrics.globalTx++;else metrics.scopedTx++;
        const result = await fn({query:async(sql,params=[])=>{count(sql);return c.query(sql,params)},lockScopes});
        await c.query("COMMIT");
        return result;
      } catch (e) {
        await c.query("ROLLBACK");
        throw e;
      } finally {
        c.release();
      }
    };
    db = {
      query,
      tx: fn => transaction(fn),
      scopedTx: (scope,fn) => transaction(fn,scope),
      async readTx(fn){
        const c=await pool.connect();try{await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");const result=await fn({query:async(sql,params=[])=>{count(sql);return c.query(sql,params)}});await c.query("COMMIT");return result;}catch(e){await c.query("ROLLBACK");throw e;}finally{c.release();}
      },
      close: () => pool.end(),
    };
  } else {
    const dir = opts.dir ?? process.env.DATABASE_DIR ?? ".data/postgres";
    if (!dir.startsWith("memory://")) await mkdir(dir, { recursive: true });
    const pg = new PGlite(dir);
    await pg.waitReady;
    const query: Query["query"] = async (sql, params = []) =>{count(sql);return pg.query(sql, params) as any;};
    db = {
      query,
      tx: (fn) =>
        pg.transaction(async (t) =>
          fn({ query: (sql, params = []) => {count(sql);return t.query(sql, params) as any;} }),
        ),
      close: () => pg.close(),
    };
  }
  if(url&&opts.migrate!==true&&process.env.MARKBOT_DB_MANAGED_SCHEMA==="true"){
    try{
      const marker=await db.query("SELECT name FROM projection_migrations WHERE name='security_runtime_v1'");
      if(!marker.rows.length)throw Error("SCHEMA_MIGRATION_REQUIRED");
    }catch(e){await db.close();throw e;}
    db.metrics=metrics;return db;
  }
  const schema = (
    await Promise.all(
      ["001_init.sql", "002_media.sql", "003_integrations.sql", "004_self_chat.sql", "005_connector.sql", "006_ai.sql", "007_jobs.sql", "008_commands.sql", "009_schedule.sql", "010_marketplace_economics.sql", "012_recurrence_demand.sql", "013_read_models.sql", "014_security.sql", "015_identity_consent.sql", "016_official_advertisers.sql"].map((p) =>
        readFile(new URL(p, import.meta.url), "utf8"),
      ),
    )
  ).join("\n");
  // These migrations use ordinary SQL and dollar-quoted PL/pgSQL bodies.
  // Run schema changes under the same serialized transaction in both drivers.
  const transitionSchema=await readFile(new URL("011_marketplace_transitions.sql",import.meta.url),"utf8");
  const splitSql=(sql:string)=>{const statements:string[]=[];let start=0,quoted=false,dollar=false;for(let i=0;i<sql.length;i++){if(!quoted&&sql.slice(i,i+2)==="$$"){dollar=!dollar;i++;continue;}if(!dollar&&sql[i]==="'"){if(quoted&&sql[i+1]==="'"){i++;continue;}quoted=!quoted;}if(!quoted&&!dollar&&sql[i]===";"){const s=sql.slice(start,i).trim();if(s)statements.push(s);start=i+1;}}const tail=sql.slice(start).trim();if(tail)statements.push(tail);return statements;};
  await db.tx(async q=>{
    for(const stmt of splitSql(schema+"\n"+transitionSchema))await q.query(stmt);
    for(const table of ["destinations","campaigns"]){
      for(;;){
        const {rows}=await q.query(`SELECT id,geo FROM ${table} WHERE geo_match IS NULL LIMIT 500`);
        if(!rows.length)break;
        await q.query(`UPDATE ${table} t SET geo_match=x.geo_match FROM jsonb_to_recordset($1::jsonb) AS x(id text,geo_match jsonb) WHERE t.id=x.id`,[JSON.stringify(rows.map(r=>({id:r.id,geo_match:geoSearchKey(r.geo)})))]);
      }
    }
  });
  db.metrics=metrics;return db;
}
export async function one(q: Query, sql: string, params: unknown[] = []) {
  return (await q.query(sql, params)).rows[0];
}
export async function all(q: Query, sql: string, params: unknown[] = []) {
  return (await q.query(sql, params)).rows;
}
