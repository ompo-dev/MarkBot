import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { readFile, mkdir } from "node:fs/promises";
export type Row = Record<string, any>;
export interface Query {
  query<T extends Row = Row>(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
}
export interface Database extends Query {
  tx<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  readTx?<T>(fn:(q:Query)=>Promise<T>):Promise<T>;
  metrics?:{reads:number;writes:number;other:number};
  close(): Promise<void>;
}
export async function openDb(
  opts: { url?: string; dir?: string } = {},
): Promise<Database> {
  const url = opts.url ?? process.env.DATABASE_URL;
  let db: Database;
  const metrics={reads:0,writes:0,other:0};
  const count=(sql:string)=>{const first=sql.trim().split(/\s+/,1)[0].toUpperCase();if(first==="SELECT")metrics.reads++;else if(["INSERT","UPDATE","DELETE","MERGE"].includes(first))metrics.writes++;else metrics.other++;};
  if (url) {
    const pool = new Pool({ connectionString: url });
    const query: Query["query"] = async (sql, params = []) =>{count(sql);return pool.query(sql, params);};
    db = {
      query,
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query("BEGIN");
          await c.query("SELECT pg_advisory_xact_lock(619060)");
          const result = await fn({query:async(sql,params=[])=>{count(sql);return c.query(sql,params)}});
          await c.query("COMMIT");
          return result;
        } catch (e) {
          await c.query("ROLLBACK");
          throw e;
        } finally {
          c.release();
        }
      },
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
  const schema = (
    await Promise.all(
      ["001_init.sql", "002_media.sql", "003_integrations.sql", "004_self_chat.sql", "005_connector.sql", "006_ai.sql", "007_jobs.sql", "008_commands.sql", "009_schedule.sql", "010_marketplace_economics.sql", "012_recurrence_demand.sql"].map((p) =>
        readFile(new URL(p, import.meta.url), "utf8"),
      ),
    )
  ).join("\n");
  // These migrations use ordinary SQL and dollar-quoted PL/pgSQL bodies.
  // Run schema changes under the same serialized transaction in both drivers.
  const transitionSchema=await readFile(new URL("011_marketplace_transitions.sql",import.meta.url),"utf8");
  const splitSql=(sql:string)=>{const statements:string[]=[];let start=0,quoted=false,dollar=false;for(let i=0;i<sql.length;i++){if(!quoted&&sql.slice(i,i+2)==="$$"){dollar=!dollar;i++;continue;}if(!dollar&&sql[i]==="'"){if(quoted&&sql[i+1]==="'"){i++;continue;}quoted=!quoted;}if(!quoted&&!dollar&&sql[i]===";"){const s=sql.slice(start,i).trim();if(s)statements.push(s);start=i+1;}}const tail=sql.slice(start).trim();if(tail)statements.push(tail);return statements;};
  await db.tx(async q=>{for(const stmt of splitSql(schema+"\n"+transitionSchema))await q.query(stmt);});
  db.metrics=metrics;return db;
}
export async function one(q: Query, sql: string, params: unknown[] = []) {
  return (await q.query(sql, params)).rows[0];
}
export async function all(q: Query, sql: string, params: unknown[] = []) {
  return (await q.query(sql, params)).rows;
}
