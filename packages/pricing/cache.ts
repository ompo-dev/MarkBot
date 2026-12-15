import IORedis from "ioredis";
import {hash} from "../domain";
import {selectInventory} from "./inventory";
type Candidate={d:Record<string,any>;price:{gross:number}};
type Entry={ids:string[];cost:number;coverage:number;optimal:boolean};
// Only memoize a pure solver result. Inventory, rules, reservations and prices
// are always read from PostgreSQL before constructing this content-addressed key.
export class InventoryMemo {
 private redis?:IORedis;
 private local=new Map<string,Entry>();
 private pending=new Map<string,Promise<Entry>>();
 readonly metrics={hits:0,misses:0,redisHits:0,redisErrors:0,coalesced:0};
 constructor(url?:string){
  if(url){
   this.redis=new IORedis(url,{enableOfflineQueue:false,maxRetriesPerRequest:0,commandTimeout:75,lazyConnect:true});
   this.redis.on("error",()=>{});
   void this.redis.connect().catch(()=>{});
  }
 }
 private remember(key:string,value:Entry){
  if(this.local.size>=128)this.local.delete(this.local.keys().next().value!);
  this.local.set(key,value);
 }
 async select<T extends Candidate>(input:T[],budget:number,desired:number,maximize:boolean){
  if(input.length<64||input.length>5000)return selectInventory(input,budget,desired,maximize);
  const sorted=[...input].sort((a,b)=>a.d.id.localeCompare(b.d.id));
  const key="markbot:solver:v2:"+hash(JSON.stringify([budget,desired,maximize,sorted.map(x=>[x.d.id,x.d.members,x.price.gross])]));
  const active=this.pending.get(key);
  if(active){
   this.metrics.coalesced++;
   const entry=await active,byId=new Map(sorted.map(x=>[x.d.id,x]));
   return {selected:entry.ids.map(i=>byId.get(i)!),cost:entry.cost,coverage:entry.coverage,optimal:entry.optimal};
  }
  const work=this.solve(sorted,key,budget,desired,maximize);
  this.pending.set(key,work);
  try{
   const entry=await work,byId=new Map(sorted.map(x=>[x.d.id,x]));
   return {selected:entry.ids.map(i=>byId.get(i)!),cost:entry.cost,coverage:entry.coverage,optimal:entry.optimal};
  }finally{if(this.pending.get(key)===work)this.pending.delete(key);}
 }
 private async solve<T extends Candidate>(sorted:T[],key:string,budget:number,desired:number,maximize:boolean):Promise<Entry>{
  let entry=this.local.get(key);
  const fromLocal=!!entry;
  if(!entry&&this.redis?.status==="ready")try{const raw=await this.redis.get(key);if(raw)entry=JSON.parse(raw)}catch{this.metrics.redisErrors++;}
  if(entry&&Array.isArray(entry.ids)&&typeof entry.optimal==="boolean"){
   const byId=new Map(sorted.map(x=>[x.d.id,x]));
   const selected=entry.ids.map(i=>byId.get(i));
   if(new Set(entry.ids).size===entry.ids.length&&selected.every((x):x is T=>!!x)){
    const cost=selected.reduce((n,x)=>n+x.price.gross,0),coverage=selected.reduce((n,x)=>n+x.d.members,0);
    if(cost===entry.cost&&coverage===entry.coverage&&cost<=budget){
     this.metrics.hits++;if(!fromLocal){this.metrics.redisHits++;this.remember(key,entry);}
     return entry;
    }
   }
  }
  this.metrics.misses++;
  const result=selectInventory(sorted,budget,desired,maximize);
  const value={ids:result.selected.map(x=>String(x.d.id)),cost:result.cost,coverage:result.coverage,optimal:result.optimal};
  this.remember(key,value);
  if(this.redis?.status==="ready")void this.redis.set(key,JSON.stringify(value),"EX",60).catch(()=>{this.metrics.redisErrors++;});
  return value;
 }
 close(){this.redis?.disconnect();this.local.clear();}
}
