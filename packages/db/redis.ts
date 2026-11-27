import {RedisClient} from "bun";
// PostgreSQL remains the source of truth. Redis only coordinates worker scheduling.
export class WorkerLease {
 private client:RedisClient;
 constructor(url:string){this.client=new RedisClient(url);}
 async ping(){return await this.client.send("PING",[]);}
 async acquire(token:string){return (await this.client.send("SET",["markbot:worker:lease",token,"NX","PX","30000"]))==="OK";}
 async release(token:string){await this.client.send("EVAL",["if redis.call('get',KEYS[1]) == ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end","1","markbot:worker:lease",token]);}
 close(){this.client.close();}
}

