import {selectInventory} from "../packages/pricing/inventory";
import {writeFile,rm,mkdir} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import assert from "node:assert/strict";
const old=Bun.spawnSync(["git","show","HEAD:packages/pricing/inventory.ts"]);
if(old.exitCode!==0)throw Error("BASELINE_UNAVAILABLE");
const temp="packages/pricing/.inventory-baseline-"+randomUUID()+".ts";
await writeFile(temp,old.stdout,{flag:"wx"});
try{
 const {selectInventory:baseline}=await import(pathToFileURL(resolve(temp)).href) as {selectInventory:typeof selectInventory};
 let seed=1234567;
 const rand=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n};
 const results=[];
 for(const n of [1000,5000])for(const shape of ["uniform-cost","uniform-reach","mixed"]){
  const rows=Array.from({length:n},(_,i)=>({d:{id:String(i).padStart(5,"0"),members:shape==="uniform-reach"?500:100+rand(901)},price:{gross:shape==="uniform-cost"?5000:1000+rand(9001)}}));
  for(const maximize of [false,true]){
   const budget=50000,desired=3500;
   const measure=(f:typeof selectInventory)=>{const times:number[]=[];let out=f(rows,budget,desired,maximize);for(let i=0;i<5;i++){const t=performance.now();out=f(rows,budget,desired,maximize);times.push(performance.now()-t);}times.sort((a,b)=>a-b);assert.equal(out.cost,out.selected.reduce((s,x)=>s+x.price.gross,0));assert.equal(out.coverage,out.selected.reduce((s,x)=>s+x.d.members,0));assert.ok(out.cost<=budget);assert.equal(new Set(out.selected.map(x=>x.d.id)).size,out.selected.length);return {medianMs:times[2],cost:out.cost,coverage:out.coverage,optimal:out.optimal}};
   const before=measure(baseline),after=measure(selectInventory);
   if(before.optimal&&after.optimal){assert.equal(after.cost,before.cost);assert.equal(after.coverage,before.coverage);}
   results.push({n,shape,maximize,before,after,speedup:before.medianMs/Math.max(after.medianMs,.0001)});
  }
 }
 await mkdir(".data/load-results",{recursive:true});
 await writeFile(".data/load-results/inventory-benchmark.json",JSON.stringify(results,null,2));
 console.log(JSON.stringify(results));
}finally{await rm(temp,{force:true});}
