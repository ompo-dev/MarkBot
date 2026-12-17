import {expect,test} from "bun:test";
import {Gemini,GeminiQuota} from "../packages/conversations/gemini";

const ok=()=>Response.json({candidates:[{content:{parts:[{text:'{"ok":true}'}]}}]});
test("Gemini automatically spills to the second model and skips a model in cooldown",async()=>{
 let now=1000000;const quota=new GeminiQuota(()=>now),calls:string[]=[];
 const client=new Gemini((async(url:string)=>{
  const model=url.split("/").at(-1)!.split(":")[0];calls.push(model);
  return model==="gemini-3.1-flash-lite"&&calls.length===1?Response.json({error:{details:[{retryDelay:"75s"}]}},{status:429}):ok();
 }) as typeof fetch,async()=> "fixture",1000,quota);
 expect(await client.generate("JSON",{})).toEqual({ok:true});
 expect(await client.generate("JSON",{})).toEqual({ok:true});
 expect(calls).toEqual(["gemini-3.1-flash-lite","gemini-3.5-flash-lite","gemini-3.5-flash-lite"]);
 now+=76000;await client.generate("JSON",{});expect(calls.at(-1)).toBe("gemini-3.1-flash-lite");
});
test("concurrent requests reserve quota before network and stop when both models are exhausted",async()=>{
 const quota=new GeminiQuota(()=>1000000),calls:string[]=[];
 const client=new Gemini((async(url:string)=>{calls.push(url.split("/").at(-1)!.split(":")[0]);return ok()}) as typeof fetch,async()=> "fixture",1000,quota);
 const results=await Promise.allSettled(Array.from({length:31},()=>client.generate("JSON",{})));
 expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(30);
 expect(results.filter(r=>r.status==="rejected")).toHaveLength(1);
 expect(calls.filter(x=>x==="gemini-3.1-flash-lite")).toHaveLength(15);
 expect(calls.filter(x=>x==="gemini-3.5-flash-lite")).toHaveLength(15);
 expect(calls).toHaveLength(30);
});
test("daily quota remains blocked after the minute resets and auth failure never rotates",async()=>{
 let now=1000000;const quota=new GeminiQuota(()=>now);
 for(let n=0;n<500;n++){expect(quota.reserve("fixture")).toBe(true);now+=61000;}
 expect(quota.reserve("fixture")).toBe(false);now+=86400000;expect(quota.reserve("fixture")).toBe(true);
 let calls=0;const client=new Gemini((async()=>{calls++;return new Response("",{status:403})}) as unknown as typeof fetch,async()=> "fixture",1000,new GeminiQuota());
 await expect(client.generate("JSON",{})).rejects.toThrow("GEMINI_HTTP_403");expect(calls).toBe(1);
});
