import {openDb,all} from "../packages/db";
import {mkdir,writeFile} from "node:fs/promises";
// Export in foreign-key order; never delete the old database.
const tables=["users","connections","destinations","destination_rules","campaigns","creatives","proposals","payments","deliveries","ledger","payouts","inbox","outbox","conversations","audit","pricing_parameters","media","payment_provider_charges","dm_receipts","executor_journal"];
const db=await openDb({dir:".data/postgres",url:""});
try{const data:Record<string,unknown[]>={};await db.tx(async q=>{for(const t of tables)data[t]=await all(q,"SELECT row_to_json(t) AS row FROM "+t+" t").then(rows=>rows.map(x=>x.row))});await mkdir(".data",{recursive:true});await writeFile(".data/local-export.json",JSON.stringify({version:1,data}),{flag:"wx",mode:0o600});console.log("Export counts:",Object.fromEntries(Object.entries(data).map(([k,v])=>[k,v.length])))}finally{await db.close()}

