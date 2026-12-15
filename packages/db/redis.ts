import IORedis from "ioredis";
// PostgreSQL remains the source of truth. Redis only coordinates worker scheduling.
export class WorkerLease {
 private client:IORedis;
 constructor(url:string){this.client=new IORedis(url,{maxRetriesPerRequest:1,connectTimeout:5000,commandTimeout:5000});this.client.on("error",()=>{});}
 async ping(){return await this.client.ping();}
 async acquire(token:string){return (await this.client.set("markbot:worker:lease",token,"PX",30000,"NX"))==="OK";}
 async release(token:string){await this.client.eval("if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end",1,"markbot:worker:lease",token);}
 close(){this.client.disconnect();}
}

