import {openDb,one} from "../packages/db";
const tables=["users","connections","destinations","destination_rules","campaigns","creatives","proposals","payments","deliveries","ledger","payouts","inbox","outbox","conversations","audit","pricing_parameters","media","payment_provider_charges","dm_receipts","executor_journal"];
const file=process.argv[2]??"/migration/local-export.json";
const input=await Bun.file(file).json();
if(input.version!==1||!input.data||tables.some(t=>!Array.isArray(input.data[t])))throw new Error("Invalid export");
if(!process.env.DATABASE_URL)throw new Error("External database required");
const db=await openDb();
try{await db.tx(async q=>{
 if(Number((await one(q,"SELECT count(*) AS n FROM users"))?.n)>0)throw new Error("Target database is not empty; refusing import");
 for(const t of tables){if(t==="pricing_parameters")continue;for(const row of input.data[t])await q.query("INSERT INTO "+t+" SELECT * FROM json_populate_record(NULL::"+t+",$1::json)",[JSON.stringify(row)]);
 const n=Number((await one(q,"SELECT count(*) AS n FROM "+t))?.n);if(n!==input.data[t].length)throw new Error("Count mismatch: "+t);console.log(t,n);}
 for(const row of input.data.pricing_parameters)await q.query("INSERT INTO pricing_parameters SELECT * FROM json_populate_record(NULL::pricing_parameters,$1::json) ON CONFLICT(version) DO UPDATE SET parameters=excluded.parameters",[JSON.stringify(row)]);
});console.log("Migration committed; source unchanged.");}finally{await db.close()}

