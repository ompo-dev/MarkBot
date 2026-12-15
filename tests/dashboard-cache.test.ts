import {expect,test} from "bun:test";
import {randomBytes,randomUUID} from "node:crypto";
import {dashboardScope,encodeSnapshot,decodeSnapshot,dashboardRedisKey,dashboardTTL,changesDashboard,invalidateOnCommit} from "../services/dashboard-cache";
import {openDb,one} from "../packages/db";
import {Market,type Actor} from "../packages/campaigns/market";
import {createDataStore} from "../apps/web/data-store";

const a:Actor={id:randomUUID(),role:"ADMIN",name:"fixture"},credential="a".repeat(64),base="https://markbot.invalid";
const req=(p:string,method="GET")=>new Request(base+p,{method});
test("dashboard cache scopes bind tenant, role, credential and query; only bounded summaries qualify",()=>{
 const cid=randomUUID(),p="/v1/admin/overview?connectionId="+cid+"&view=summary&limit=50&sort=pending";
 const scope=dashboardScope(req(p),a,credential)!;
 expect(scope).toMatch(/^[a-f0-9]{64}$/);
 expect(dashboardScope(req("/v1/admin/overview?sort=pending&limit=50&view=summary&connectionId="+cid),a,credential)).toBe(scope);
 expect(dashboardScope(req(p),{...a,id:randomUUID()},credential)).not.toBe(scope);
 expect(dashboardScope(req(p),a,"b".repeat(64))).not.toBe(scope);
 expect(dashboardScope(req(p),{...a,role:"ADVERTISER"},credential)).toBeNull();
 for(const path of [p+"&search=private",p+"&limit=5000",p+"&view=summary","/v1/connector/whatsapp","/v1/me","/v1/owner/overview","/v1/advertiser/overview?campaignId="+cid])expect(dashboardScope(req(path),a,credential)).toBeNull();
 expect(dashboardScope(req(p,"POST"),a,credential)).toBeNull();
 expect(new Set(Array.from({length:1000},()=>dashboardRedisKey(randomBytes(32).toString("hex")))).size).toBeLessThanOrEqual(32);
});
test("cache data is encrypted, versioned, bounded, and never accepted past its hard expiry",()=>{
 const key=randomBytes(32),body=JSON.stringify({secret:"fixture"}),scope="a".repeat(64),version="generation-1",at=1000;
 const sealed=encodeSnapshot(key,scope,version,body,at)!;
 expect(sealed).not.toContain("fixture");
 expect(decodeSnapshot(key,scope,version,sealed,at)).toBe(body);
 expect(decodeSnapshot(key,"b".repeat(64),version,sealed,at)).toBeNull();
 expect(decodeSnapshot(key,scope,"generation-2",sealed,at)).toBeNull();
 expect(decodeSnapshot(randomBytes(32),scope,version,sealed,at)).toBeNull();
 expect(decodeSnapshot(key,scope,version,sealed,at+dashboardTTL*1000)).toBeNull();
 expect(encodeSnapshot(key,scope,version,"x".repeat(100000),at)).toBeNull();
});
test("read-only queries and zero-row writes do not invalidate; successful transactions invalidate once, rollback never",async()=>{
 expect(changesDashboard("SELECT * FROM campaigns",{rowCount:1})).toBe(false);
 expect(changesDashboard("UPDATE campaigns SET title=$1",{rowCount:0})).toBe(false);
 expect(changesDashboard("UPDATE job_outbox SET completed_at=now()",{rowCount:3})).toBe(false);
 expect(changesDashboard("WITH rows AS (SELECT id FROM proposals) UPDATE proposals SET status='EXPIRED'",{rowCount:3})).toBe(true);
 const raw=await openDb({url:"",dir:"memory://"});let invalidations=0;
 const db=invalidateOnCommit(raw,async()=>{invalidations++;});
 try{
  const user=await new Market(db).createUser("fixture","ADMIN");
  expect(invalidations).toBe(1);
  await db.tx(async q=>{await q.query("UPDATE users SET name=$1 WHERE id=$2",["first",user.id]);await q.query("UPDATE users SET name=$1 WHERE id=$2",["second",user.id]);});
  expect(invalidations).toBe(2);
  await expect(db.tx(async q=>{await q.query("UPDATE users SET name='rollback' WHERE id=$1",[user.id]);throw Error("ROLLBACK");})).rejects.toThrow("ROLLBACK");
  expect(invalidations).toBe(2);
  expect((await one(db,"SELECT name FROM users WHERE id=$1",[user.id])).name).toBe("second");
  await db.query("UPDATE users SET name='unused' WHERE id='absent'");
  expect(invalidations).toBe(2);
 }finally{await db.close();}
});
test("Zustand coalesces reads, reuses fresh state, invalidates after mutation and fences old results",async()=>{
 let reads=0,writes=0;const resolve:((v:unknown)=>void)[]=[];
 const store=createDataStore(async(_path,method)=>{if(method==="POST"){writes++;return {ok:true};}reads++;return new Promise(r=>resolve.push(r));});
 const p="/v1/admin/overview";
 const r1=store.refresh(p),r2=store.refresh(p);
 expect(reads).toBe(1);resolve.shift()!({version:1});await Promise.all([r1,r2]);
 await store.refresh(p);expect(reads).toBe(1);
 expect(store.store.getState().entries[p].value).toEqual({version:1});
 const old=store.refresh(p,undefined,true);
 await store.mutate("/v1/proposals/fixture/approve","POST");
 expect(writes).toBe(1);
 const fresh=store.refresh(p);
 expect(reads).toBe(3);
 const oldResolve=resolve.shift()!,newResolve=resolve.shift()!;
 newResolve({version:2});await fresh;oldResolve({version:1});await old;
 expect(store.store.getState().entries[p].value).toEqual({version:2});
 const demo=createDataStore(async()=>({mock:true}));await demo.refresh(p);
 expect(demo.store.getState().entries[p].value).toEqual({mock:true});
 expect(store.store.getState().entries[p].value).toEqual({version:2});
 store.connection({connections:[{id:"new-account",status:"CONNECTED"}]});
 expect(store.store.getState().entries).toEqual({});
});
test("authorization failure clears private data without an endless invalidation loop",async()=>{
 let denied=false;const store=createDataStore(async()=>{if(denied)throw Object.assign(Error("UNAUTHORIZED"),{status:401});return {private:1};});
 await store.refresh("/private/a");await store.refresh("/private/b");denied=true;
 await store.refresh("/private/a",undefined,true);const generation=store.store.getState().generation;
 expect(store.store.getState().entries["/private/b"]).toBeUndefined();
 expect(store.store.getState().entries["/private/a"].value).toBeNull();
 await store.refresh("/private/b",undefined,true);
 expect(store.store.getState().generation).toBe(generation);
});
