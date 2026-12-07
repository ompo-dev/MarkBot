import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {DistributedAdmission} from "../services/distributed-admission";
import {id,DomainError} from "../packages/domain";
if(process.env.MARKBOT_LOAD_ISOLATED!=="yes"||!process.env.DATABASE_URL?.endsWith("/markbot_load")||!process.env.REDIS_URL)throw Error("ISOLATION_REQUIRED");
const namespace="markbot:security-validation:"+id(),a=new DistributedAdmission(process.env.REDIS_URL,namespace),b=new DistributedAdmission(process.env.REDIS_URL,namespace);
try{
 await Promise.all([a.connect(),b.connect()]);
 const outcomes=await Promise.all(Array.from({length:32},(_,i)=>(i%2?a:b).take("fixture",0.1,8).then(()=>200,e=>e instanceof DomainError?e.status:500)));
 assert.equal(outcomes.filter(x=>x===200).length,8);
 assert.equal(outcomes.filter(x=>x===429).length,24);
 await b.take("independent-fixture",1,1);
 a.close();
 await assert.rejects(a.take("fixture",1,1),(e:any)=>e.status===503);
 const result={instances:2,requests:32,allowed:8,limited:24,independentScope:true,unavailableFailsClosed:true};
 await writeFile("/results/distributed-admission.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{a.close();b.close();}
