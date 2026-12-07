import {afterAll,beforeAll,expect,test} from "bun:test";
import {openDb,one,type Database} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {buildApp} from "../apps/api/index";
import {MetaDM} from "../services/whatsapp-dm/meta";
import {AbacateSandbox} from "../packages/billing/abacate";
import {canViewRemote} from "../services/remote-view";
import {id,hours} from "../packages/domain";
import {RequestSecurity} from "../services/request-security";
import {upload,download} from "../packages/campaigns/media";
import {mkdtemp,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
let db:Database,m:Market,a:Awaited<ReturnType<Market["createUser"]>>,b:typeof a,admin:typeof a;
beforeAll(async()=>{
 db=await openDb({url:"",dir:"memory://"});m=new Market(db);
 a=await m.createUser("Security fixture A","ADVERTISER");
 b=await m.createUser("Security fixture B","ADVERTISER");
 admin=await m.createUser("Security fixture admin","ADMIN");
},30000);
afterAll(async()=>{await db?.close()});
const request=(path:string,token?:string,init:RequestInit={})=>new Request("http://localhost:3000"+path,{...init,headers:{...(token?{Authorization:"Bearer "+token}:{}),...init.headers}});
test("all registered private routes reject anonymous requests by default",async()=>{
 const app=buildApp(m,undefined,undefined,undefined,undefined,undefined,new RequestSecurity(false));
 const routes=app.routes.filter(r=>r.path.startsWith("/v1/"));
 expect(routes.length).toBeGreaterThan(50);
 const cases=[];
 for(const route of routes){
  const path=route.path.replace(/:ref\b/g,"a".repeat(64)).replace(/:scope\b/g,"campaign").replace(/:\w+/g,id());
  const res=await app.handle(request(path,undefined,{method:route.method}));
  expect([401,403]).toContain(res.status);
  expect(res.headers.get("cache-control")).toContain("no-store");
  cases.push({method:route.method,path:route.path,status:res.status});
 }
 console.log("Private-route authorization coverage:",cases.length);
});
test("every registered private mutation rejects cross-origin browser requests",async()=>{
 const app=buildApp(m,undefined,undefined,undefined,undefined,undefined,new RequestSecurity(false));
 const routes=app.routes.filter(r=>r.path.startsWith("/v1/")&&!["GET","HEAD","OPTIONS"].includes(r.method));
 const before=await one(db,"SELECT count(*)::int AS n FROM audit");
 for(const route of routes){
  const path=route.path.replace(/:ref\b/g,"a".repeat(64)).replace(/:\w+/g,id());
  const response=await app.handle(request(path,a.token,{method:route.method,headers:{Origin:"https://fixture.invalid","Sec-Fetch-Site":"cross-site","Content-Type":"application/json"},body:"{}"}));
  expect(response.status).toBe(403);
 }
 expect(await one(db,"SELECT count(*)::int AS n FROM audit")).toEqual(before);
 console.log("Cross-origin mutation coverage:",routes.length);
});
test("private API responses carry no-store and browser security headers",async()=>{
 const res=await buildApp(m).handle(request("/v1/me",a.token));
 expect(res.status).toBe(200);
 expect(res.headers.get("cache-control")).toContain("no-store");
 expect(res.headers.get("x-content-type-options")).toBe("nosniff");
 expect(res.headers.get("x-frame-options")).toBe("DENY");
});
test("unknown and inactive credentials are rejected; role and resource isolation",async()=>{
 const app=buildApp(m);
 expect((await app.handle(request("/v1/me"))).status).toBe(401);
 expect((await app.handle(request("/v1/me","a".repeat(64)))).status).toBe(401);
 const c=await m.createCampaign(a,{title:"Security test",category:"FOOD",geo:{},desiredAudience:100,budgetCents:15000,scheduledAt:new Date(Date.now()+hours(48)).toISOString(),mode:"SIMULATED"});
 expect((await app.handle(request("/v1/campaigns/"+c.id+"/report",b.token))).status).toBe(404);
 expect((await app.handle(request("/v1/campaigns/"+c.id+"/cancel",b.token,{method:"POST"}))).status).toBe(404);
 expect((await app.handle(request("/v1/operator/infrastructure",admin.token))).status).toBe(403);
 expect((await app.handle(request("/v1/owner/overview",admin.token))).status).toBe(403);
 const inactive=await m.createUser("Revoked fixture","ADVERTISER");
 await db.query("UPDATE users SET active=false WHERE id=$1",[inactive.id]);
 expect((await app.handle(request("/v1/me",inactive.token))).status).toBe(401);
 expect((await one(db,"SELECT status FROM campaigns WHERE id=$1",[c.id])).status).toBe("DRAFT");
});
test("oversized JSON is rejected before domain processing",async()=>{
 const res=await buildApp(m).handle(request("/v1/campaigns",a.token,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:"x".repeat(300000)})}));
 expect(res.status).toBe(413);
});
test("cross-origin mutations are rejected even with a valid browser credential",async()=>{
 const res=await buildApp(m).handle(request("/v1/chat",a.token,{method:"POST",headers:{"Content-Type":"application/json",Origin:"https://untrusted.invalid","Sec-Fetch-Site":"cross-site"},body:JSON.stringify({message:"MENU"})}));
 expect(res.status).toBe(403);
});
test("remote identity alone is insufficient without explicit trusted proxy proof",()=>{
 const config={host:"fixture.invalid:8443",login:"owner@fixture.invalid",adminId:admin.id};
 const headers=new Headers({host:config.host,"x-markbot-local-proxy":"1","tailscale-user-login":config.login});
 expect(canViewRemote(headers,config)).toBe(false);
});
test("malformed Unicode signatures are rejected without throwing internal errors",async()=>{
 const meta=new MetaDM(m,{appSecret:"synthetic-secret",phoneNumberId:"fixture",graphVersion:"v1",token:"fixture",enabled:false,testNumbers:[]});
 expect(meta.verify(new Uint8Array(),"é".repeat(71))).toBe(false);
 const provider=new AbacateSandbox(m,"abc_dev_fixture");
 await expect(provider.acceptWebhook(new Uint8Array(),"é".repeat(32),"","x".repeat(32),"y".repeat(32))).rejects.toThrow("INVALID_WEBHOOK_SIGNATURE");
});
test("bounded authentication pressure protects the database and existing credentials",async()=>{
 let clock=1000000;const guard=new RequestSecurity(true,()=>clock),app=buildApp(m,undefined,undefined,undefined,undefined,undefined,guard);
 expect((await app.handle(request("/v1/me",a.token))).status).toBe(200);
 const before=db.metrics!.reads;
 const results=[];
 for(let i=0;i<40;i++)results.push((await app.handle(request("/v1/me",id().replaceAll("-","").repeat(2)))).status);
 expect(results.every(x=>x===401||x===429)).toBe(true);
 expect(results.filter(x=>x===429).length).toBeGreaterThanOrEqual(27);
 expect(db.metrics!.reads-before).toBeLessThanOrEqual(13);
 expect((await app.handle(request("/v1/me",a.token))).status).toBe(200);
 clock+=6000;
 expect((await app.handle(request("/v1/me",b.token))).status).toBe(200);
 await db.query("UPDATE users SET active=false WHERE id=$1",[b.id]);
 try{expect((await app.handle(request("/v1/me",b.token))).status).toBe(401);}
 finally{await db.query("UPDATE users SET active=true WHERE id=$1",[b.id]);}
});
test("account-level budgets cannot be bypassed by switching routes or forwarding headers",async()=>{
 let clock=1000000;const guard=new RequestSecurity(true,()=>clock),app=buildApp(m,undefined,undefined,undefined,undefined,undefined,guard);
 const responses=[];
 for(let i=0;i<135;i++)responses.push(await app.handle(request(i%2?"/v1/me":"/v1/campaigns",a.token,{headers:{"X-Forwarded-For":"192.0.2."+i}})));
 expect(responses.filter(r=>r.status===200).length).toBe(120);
 expect(responses.filter(r=>r.status===429).length).toBe(15);
 expect(responses.at(-1)!.headers.get("retry-after")).toBe("1");
 expect((await app.handle(request("/v1/me",b.token))).status).toBe(200);
 clock+=2000;
 expect((await app.handle(request("/v1/me",a.token))).status).toBe(200);
});
test("missing credentials do not lock out a legitimate new session on the same proxy",async()=>{
 const guard=new RequestSecurity(true,()=>1000000),app=buildApp(m,undefined,undefined,undefined,undefined,undefined,guard);
 for(let i=0;i<30;i++){const r=await app.handle(request("/v1/me"));expect([401,429]).toContain(r.status);}
 const fresh=await m.createUser("Fresh security fixture","ADVERTISER");
 expect((await app.handle(request("/v1/me",fresh.token))).status).toBe(200);
 expect(guard.metrics.cooldownActivated).toBe(0);
});
test("deep JSON, excessive collections, prototype keys and compressed input are rejected",async()=>{
 const app=buildApp(m);
 const send=(body:string,headers:Record<string,string>={})=>app.handle(request("/v1/chat",a.token,{method:"POST",body,headers:{"Content-Type":"application/json",...headers}}));
 expect((await send('{"message":"MENU","extra":'+"[".repeat(30)+"0"+"]".repeat(30)+"}")).status).toBe(413);
 expect((await send(JSON.stringify({message:"MENU",extra:Array(1001).fill(0)}))).status).toBe(413);
 expect((await send('{"message":"MENU","__proto__":{"flag":true}}')).status).toBe(400);
 expect((await send('{"message":"MENU"}',{"Content-Encoding":"gzip"})).status).toBe(415);
 expect((await send("{")).status).toBe(400);
 expect((await send("text",{"Content-Type":"text/plain"})).status).toBe(415);
 expect(({} as Record<string,unknown>).flag).toBeUndefined();
});
test("local session expiry, role separation and logout revocation",async()=>{
 const oldMode=process.env.MARKBOT_MODE,oldLocal=process.env.MARKBOT_LOCAL_QR;
 process.env.MARKBOT_MODE="development";process.env.MARKBOT_LOCAL_QR="true";
 const app=buildApp(m,undefined,undefined,undefined,undefined,undefined,new RequestSecurity(false));
 const headers={"Host":"localhost:3000","X-MarkBot-Local-Proxy":"1","X-MarkBot-Onboarding":"1"};
 try{
  const session=await app.handle(request("/v1/local/session",undefined,{method:"POST",headers}));
  expect(session.status).toBe(200);
  const cookie=session.headers.get("set-cookie")!.split(";")[0],token=cookie.split("=")[1];
  expect(session.headers.get("set-cookie")).toContain("HttpOnly");
  expect(session.headers.get("set-cookie")).toContain("SameSite=Strict");
  expect((await app.handle(request("/v1/me",undefined,{headers:{...headers,Cookie:cookie}}))).status).toBe(200);
  expect((await app.handle(request("/v1/me",undefined,{headers:{...headers,Cookie:"markbot_local="+a.token}}))).status).toBe(401);
  expect((await app.handle(request("/v1/local/session",undefined,{method:"POST",headers:{...headers,"Tailscale-User-Login":"fixture@example.invalid"}}))).status).toBe(403);
  expect((await app.handle(request("/v1/local/logout",undefined,{method:"POST",headers:{...headers,Cookie:cookie}}))).status).toBe(200);
  expect((await app.handle(request("/v1/me",token))).status).toBe(401);
  const expired=await m.createUser("Expired fixture","ADMIN",undefined,new Date(Date.now()-1000).toISOString());
  expect((await app.handle(request("/v1/me",expired.token))).status).toBe(401);
 }finally{if(oldMode===undefined)delete process.env.MARKBOT_MODE;else process.env.MARKBOT_MODE=oldMode;if(oldLocal===undefined)delete process.env.MARKBOT_LOCAL_QR;else process.env.MARKBOT_LOCAL_QR=oldLocal;}
});
test("media ownership, quota, MIME restrictions and corruption detection",async()=>{
 const dir=await mkdtemp(join(tmpdir(),"markbot-security-media-")),old=process.env.MEDIA_DIR;
 process.env.MEDIA_DIR=dir;
 const owner=await m.createUser("Media fixture","ADVERTISER"),other=await m.createUser("Media other","ADVERTISER");
 const image=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG0kAAAAASUVORK5CYII=","base64");
 try{
  await expect(upload(m,owner,new File(["<svg/>"],"bad.svg",{type:"image/svg+xml"}))).rejects.toThrow("MEDIA_TYPE");
  const stored=await upload(m,owner,new File([image],"fixture.png",{type:"image/png"}));
  expect((await download(m,owner,stored.ref)).status).toBe(200);
  await expect(download(m,other,stored.ref)).rejects.toThrow("NOT_FOUND");
  await writeFile(join(dir,stored.ref),Buffer.alloc(image.length,0));
  await expect(download(m,owner,stored.ref)).rejects.toThrow("MEDIA_INTEGRITY_FAILED");
  await db.query("INSERT INTO media(ref,user_id,kind,mime,bytes) VALUES($1,$2,'IMAGE','image/png',$3)",["f".repeat(64),other.id,128*1024*1024]);
  await expect(upload(m,other,new File([image],"fixture.png",{type:"image/png"}))).rejects.toThrow("MEDIA_QUOTA_EXCEEDED");
 }finally{if(old===undefined)delete process.env.MEDIA_DIR;else process.env.MEDIA_DIR=old;await rm(dir,{recursive:true,force:true});}
});
test("SQL metacharacters stay literal and public summary remains tenant-scoped",async()=>{
 const app=buildApp(m),title="Security ' literal <fixture>";
 const c=await m.createCampaign(a,{title,category:"FOOD",geo:{},desiredAudience:100,budgetCents:15000,scheduledAt:new Date(Date.now()+hours(48)).toISOString(),mode:"SIMULATED"});
 const res=await app.handle(request("/v1/advertiser/overview?view=summary&search="+encodeURIComponent(title),a.token));
 expect(res.status).toBe(200);const body=await res.json() as any;
 expect(body.campaigns.map((x:any)=>x.id)).toEqual([c.id]);
 const other=await app.handle(request("/v1/advertiser/overview?view=summary&search="+encodeURIComponent(title),b.token));
 expect((await other.json() as any).campaigns).toEqual([]);
});
