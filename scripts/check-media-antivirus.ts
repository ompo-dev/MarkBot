import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {scanMedia} from "../services/media-antivirus";
import {openDb} from "../packages/db";
import {one} from "../packages/db";
import {Market} from "../packages/campaigns/market";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||process.env.MARKBOT_CONNECTOR_LAB!=="false"||process.env.MARKBOT_AI_AVAILABLE!=="false")throw Error("ISOLATION_REQUIRED");
const socket="/run/markbot-scanner/clamd.sock";
const start=performance.now();
const unavailable=process.argv.includes("--unavailable");
if(!unavailable){
await scanMedia(Buffer.from("Harmless MarkBot scanner validation fixture"),socket);
// The standard EICAR antivirus test file is harmless and never written to disk.
const eicar=Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$"+"EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*");
await assert.rejects(scanMedia(eicar,socket),/MEDIA_SCAN_REJECTED/);
}
const db=await openDb();
try{
 const actor=await new Market(db).createUser("Scanner test advertiser","ADVERTISER");
 const pixel=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG0kAAAAASUVORK5CYII=","base64");
 const form=new FormData();form.append("file",new File([pixel],"fixture.png",{type:"image/png"}));
 const r=await fetch("http://api:3000/v1/media",{method:"POST",headers:{Authorization:"Bearer "+actor.token},body:form});
 if(unavailable){
  assert.equal(r.status,503);
  assert.equal((await r.json() as {error:string}).error,"MEDIA_SCANNER_UNAVAILABLE");
  assert.equal((await one(db,"SELECT count(*)::int AS n FROM media WHERE user_id=$1",[actor.id])).n,0);
  const result={scannerUnavailable:true,status:503,noMediaCreated:true};
  await writeFile("/results/security-antivirus-outage.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }else{
 assert.equal(r.status,200);
 const body=await r.json() as {ref:string};
 const fetched=await fetch("http://api:3000/v1/media/"+body.ref,{headers:{Authorization:"Bearer "+actor.token}});
 assert.equal(fetched.status,200);assert.deepEqual(Buffer.from(await fetched.arrayBuffer()),pixel);
 const result={benign:true,eicarRejected:true,uploadPassed:true,downloadPassed:true,ms:Math.round(performance.now()-start)};
 await writeFile("/results/security-antivirus.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }
}finally{await db.close()}
