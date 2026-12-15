import {randomUUID} from "node:crypto";
import {hash} from "../packages/domain";
import type {Database,Query,Row} from "../packages/db";
import type {Actor} from "../packages/campaigns/market";
import {openCloud,sealCloud} from "./cloud-crypto";

export const dashboardRevision="markbot:dashboard:v1:revision";
export const dashboardTTL=15;
const maxBytes=96*1024;
// Fixed slots bound shared Redis usage (~4 MiB at the maximum entry size).
// The encrypted envelope is authenticated against the full scope and version,
// so a slot collision is only a miss, never a cross-account read.
export const dashboardRedisKey=(scope:string)=>"markbot:dashboard:v1:slot:"+(parseInt(scope.slice(0,8),16)%32);
type Snapshot={expiresAt:number;body:string};
// Only bounded summary reads. Never cache authentication, QR, individual
// financial commands, owner views, media, or arbitrary search strings.
export function dashboardScope(request:Request,actor:Actor,credential:string){
 if(request.method!=="GET")return null;
 const url=new URL(request.url),q=url.searchParams;
 if(url.pathname==="/v1/admin/overview"){
  if(actor.role!=="ADMIN"||!/^[a-f0-9-]{36}$/.test(q.get("connectionId")??""))return null;
 }else if(url.pathname==="/v1/advertiser/overview"){
  if(!["ADMIN","ADVERTISER"].includes(actor.role))return null;
 }else return null;
 if(q.get("view")!=="summary"||q.get("search")||q.has("campaignId"))return null;
 if(q.has("limit")&&!["20","50","100"].includes(q.get("limit")!))return null;
 const allowed=new Set(["view","connectionId","limit","search","sort","filter"]);
 for(const k of q.keys())if(!allowed.has(k)||q.getAll(k).length!==1)return null;
 if(q.has("sort")&&!["pending","members","name","budget","reach","recent"].includes(q.get("sort")!))return null;
 if(q.has("filter")&&!["all","pending","published","active","draft"].includes(q.get("filter")!))return null;
 q.sort();
 return hash(JSON.stringify([actor.id,actor.role,hash(credential),url.origin,url.pathname,url.search]));
}
export function encodeSnapshot(key:Buffer,scope:string,version:string,body:string,now=Date.now()){
 if(Buffer.byteLength(body)>maxBytes)return null;
 const sealed=sealCloud(key,scope+":"+version,{expiresAt:now+dashboardTTL*1000,body});
 return Buffer.byteLength(sealed)<=128*1024?sealed:null;
}
export function decodeSnapshot(key:Buffer,scope:string,version:string,sealed:string|null,now=Date.now()){
 if(!sealed)return null;
 try{const s=openCloud<Snapshot>(key,scope+":"+version,sealed);return Number.isFinite(s.expiresAt)&&s.expiresAt>now&&typeof s.body==="string"?s.body:null;}catch{return null;}
}
const relevant=new Set(["users","ai_advertiser_profiles","connections","connector_destinations","destinations","destination_rules","campaigns","creatives","proposals","payments","deliveries","ledger","payouts","campaign_windows","campaign_occurrences","metric_events","tracking_links","admin_ledger_totals","audience_snapshots"]);
export function changesDashboard(sql:string,result:unknown){
 const touched=[...sql.matchAll(/\b(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM|MERGE\s+INTO|TRUNCATE(?:\s+TABLE)?)\s+(?:public\.)?([a-z_][a-z_0-9]*)/gi)].some(m=>relevant.has(m[1].toLowerCase()));
 const stats=result as {rowCount?:number;affectedRows?:number}|undefined;
 const rowCount=stats?.rowCount??stats?.affectedRows;
 return touched&&rowCount!==0;
}
// All daemon writers (HTTP, BullMQ, self-chat) share the same DB wrapper.
// Transactions only invalidate after a successful commit, never rollback.
export function invalidateOnCommit(db:Database,changed:()=>Promise<unknown>):Database{
 const invalidate=async()=>{try{await changed();}catch{console.warn("Dashboard invalidation unavailable; hard TTL applies");}};
 const query:Query["query"]=async<T extends Row>(sql:string,params?:unknown[])=>{
  const result=await db.query<T>(sql,params);if(changesDashboard(sql,result))await invalidate();return result;
 };
 const transaction=async<T>(run:(f:(q:Query)=>Promise<T>)=>Promise<T>,fn:(q:Query)=>Promise<T>)=>{
  let dirty=false;
  const value=await run(q=>fn({...q,query:async<R extends Row>(sql:string,params?:unknown[])=>{const result=await q.query<R>(sql,params);dirty||=changesDashboard(sql,result);return result;}}));
  if(dirty)await invalidate();return value;
 };
 return {...db,query,tx:fn=>transaction(f=>db.tx(f),fn),...(db.scopedTx?{scopedTx:(scope:string|string[],fn:(q:Query)=>Promise<any>)=>transaction(f=>db.scopedTx!(scope,f),fn)}:{})};
}
export const newDashboardRevision=()=>randomUUID();
