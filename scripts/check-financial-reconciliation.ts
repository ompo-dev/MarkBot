import {openDb} from "../packages/db";
import {reconcileFinancialState} from "../services/financial-reconciliation";
import {writeFile} from "node:fs/promises";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||process.env.MARKBOT_CONNECTOR_LAB!=="false"||process.env.MARKBOT_AI_AVAILABLE!=="false")throw Error("ISOLATION_REQUIRED");
const db=await openDb();
try{
 const result=await reconcileFinancialState(db);
 console.log(JSON.stringify(result));
 await writeFile("/results/financial-reconciliation.json",JSON.stringify(result,null,2));
 if(!result.consistent)process.exitCode=1;
}finally{await db.close()}
