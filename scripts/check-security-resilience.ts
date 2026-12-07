import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
if(process.env.MARKBOT_SECURITY_EDGE_ISOLATED!=="yes")throw Error("ISOLATED_EDGE_REQUIRED");
const base="http://127.0.0.1:39001";
const get=(path:string,init?:RequestInit)=>fetch(base+path,{...init,signal:AbortSignal.timeout(5000),redirect:"manual"});
const session=await get("/v1/local/session",{method:"POST",headers:{"X-MarkBot-Onboarding":"1"}});
assert.equal(session.status,200);const cookie=session.headers.get("set-cookie")!.split(";")[0];
const latency:number[]=[],codes:Record<string,number>={},rejections:Record<string,number>={};
const seconds=Number(process.env.MARKBOT_SECURITY_TEST_SECONDS??30);
assert.ok(Number.isInteger(seconds)&&seconds>=30&&seconds<=7200,"INVALID_TEST_DURATION");
const start=performance.now();
// Controlled availability regression at 10 legitimate requests per second.
// A single malformed-input probe each second exercises rejection handling.
for(let i=0;i<seconds;i++){
 const t=performance.now();
 for(let j=0;j<10;j++){
  const before=performance.now(),r=await get("/v1/me",{headers:{Cookie:cookie}});
  latency.push(performance.now()-before);codes[r.status]=(codes[r.status]??0)+1;await r.arrayBuffer();
  await Bun.sleep(Math.max(0,100-(performance.now()-before)));
 }
 const r=await get("/v1/chat",{method:"POST",headers:{Cookie:cookie,"Content-Type":"application/json"},body:"{"});
 rejections[r.status]=(rejections[r.status]??0)+1;await r.arrayBuffer();
 await Bun.sleep(Math.max(0,1000-(performance.now()-t)));
}
assert.deepEqual(codes,{"200":seconds*10});assert.deepEqual(rejections,{"400":seconds});
latency.sort((a,b)=>a-b);const percentile=(p:number)=>Math.round(latency[Math.ceil(latency.length*p)-1]);
const result={configuredSeconds:seconds,seconds:Math.round((performance.now()-start)/1000),legitimate:codes,invalidInput:rejections,p50Ms:percentile(.5),p95Ms:percentile(.95),p99Ms:percentile(.99)};
await writeFile(".data/load-results/security-resilience.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
