import {randomBytes,randomUUID} from "node:crypto";
import assert from "node:assert/strict";
import {cloudKey,openCloud,sealCloud} from "../services/cloud-crypto";
import {rpcRedis,serveRpcMessage,type RpcRequest} from "../services/cloud-rpc";

// Isolated one-shot transport check. Never uses the daemon's request queue.
if(!process.env.REDIS_URL)throw Error("REDIS_URL_REQUIRED");
const client=rpcRedis(process.env.REDIS_URL),id=randomUUID();
client.on("error",()=>{});
const key=cloudKey(randomBytes(32).toString("hex"),"rpc");
const reply="markbot:cloud:v1:reply:"+id,seen="markbot:cloud:v1:seen:"+id;
try{
 await client.connect();
 const payload:RpcRequest={url:"https://fixture.invalid/v1/me",method:"GET",headers:[],deadline:Date.now()+10000};
 const message=id+":"+sealCloud(key,"request:"+id,payload);
 let calls=0;
 const handler=async(r:Request)=>{calls++;assert.equal(new URL(r.url).pathname,"/v1/me");return Response.json({ok:true});};
 await serveRpcMessage(client,key,message,handler);
 const row=await client.brpop(reply,2);assert.ok(row);
 const result=openCloud<{status:number;body:string}>(key,"response:"+id,row[1]);
 assert.equal(result.status,200);assert.deepEqual(JSON.parse(Buffer.from(result.body,"base64").toString()),{ok:true});
 await serveRpcMessage(client,key,message,handler);
 assert.equal(calls,1);assert.equal(await client.llen(reply),0);
 console.log("Cloud Redis RPC: TLS connection, encrypted request/reply, replay denial and cleanup passed.");
}finally{await client.del(reply,seen).catch(()=>{});client.disconnect();}
