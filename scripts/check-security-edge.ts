import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
// Fixed, local validation port only. Never accepts arbitrary targets.
if(process.env.MARKBOT_SECURITY_EDGE_ISOLATED!=="yes")throw Error("ISOLATED_EDGE_REQUIRED");
const base="http://127.0.0.1:39001";
const get=(path:string,init?:RequestInit)=>fetch(base+path,{...init,redirect:"manual",signal:AbortSignal.timeout(5000)});
const health=await get("/health");assert.equal(health.status,200);assert.equal((await health.json() as any).mode,"SANDBOX");
const root=await get("/");assert.equal(root.status,200);assert.equal(root.headers.get("x-frame-options"),"DENY");assert.ok(root.headers.get("content-security-policy")?.includes("object-src 'none'"));
assert.equal((await get("/docs")).status,404);
const oversized=await get("/v1/campaigns",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({fixture:"x".repeat(300000)})});
assert.equal(oversized.status,413);
const foreign=await get("/v1/local/session",{method:"POST",headers:{"X-MarkBot-Onboarding":"1",Origin:"https://fixture.invalid","Sec-Fetch-Site":"cross-site"}});
assert.equal(foreign.status,403);
const session=await get("/v1/local/session",{method:"POST",headers:{"X-MarkBot-Onboarding":"1"}});
assert.equal(session.status,200);const cookie=session.headers.get("set-cookie")!.split(";")[0];
assert.equal((await get("/v1/me",{headers:{Cookie:cookie}})).status,200);
// Bounded pressure: 128 requests to this isolated proxy, never external.
const statuses:Record<string,number>={};let edgeRejected=0,appRejected=0;
const started=performance.now();
for(let offset=0;offset<128;offset+=16){
 await Promise.all(Array.from({length:16},async()=>{
  const r=await get("/v1/me");
  statuses[r.status]=(statuses[r.status]??0)+1;
  if(r.status===429){if(r.headers.get("content-type")?.includes("application/json"))appRejected++;else edgeRejected++;}
  await r.arrayBuffer();
 }));
}
assert.ok(Object.keys(statuses).every(x=>x==="401"||x==="429"));
assert.ok(edgeRejected>0);assert.ok(appRejected>0);
await Bun.sleep(2300);
const recovered=await get("/v1/me",{headers:{Cookie:cookie}});
assert.equal(recovered.status,200);
const result={requests:128,statuses,edgeRejected,appRejected,recovered:recovered.status,elapsedMs:Math.round(performance.now()-started),bodyLimit:oversized.status,crossOrigin:foreign.status,docsDisabled:true,headersPassed:true};
await writeFile(".data/load-results/security-edge.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
