import {expect,test} from "bun:test";
import {EventEmitter} from "node:events";
import {randomBytes,randomUUID} from "node:crypto";
import type {WASocket} from "baileys";
import {openDb,one} from "../packages/db";
import {Market,type Actor} from "../packages/campaigns/market";
import {hash} from "../packages/domain";
import {buildApp} from "../apps/api";
import {CloudPairing} from "../services/cloud-pairing";
import {cloudKey,sealCloud,openCloud} from "../services/cloud-crypto";
import {ConnectionService} from "../services/whatsapp-connector/connection-service";
import {SessionStore} from "../services/whatsapp-connector/session-store";
import {PostgresSessionStorage} from "../services/whatsapp-connector/postgres-session-store";
import {DestinationStore} from "../services/whatsapp-connector/destinations";

test("cloud envelopes bind the payload to its direction and request ID",()=>{
 const master=randomBytes(32).toString("hex"),key=cloudKey(master,"rpc"),other=cloudKey(master,"session-store");
 const box=sealCloud(key,"request:one",{private:"fixture"});
 expect(openCloud(key,"request:one",box)).toEqual({private:"fixture"});
 expect(()=>openCloud(key,"response:one",box)).toThrow();
 expect(()=>openCloud(key,"request:two",box)).toThrow();
 expect(()=>openCloud(other,"request:one",box)).toThrow();
 expect(()=>cloudKey(undefined,"rpc")).toThrow();
});
test("cloud pairing grants no private access before QR approval and restores an encrypted session",async()=>{
 const db=await openDb({dir:"memory://"});
 await db.query("CREATE TABLE cloud_connector_sessions(owner_id text NOT NULL REFERENCES users(id),connection_id text NOT NULL,sealed text NOT NULL,updated_at timestamptz DEFAULT now(),resume_enabled boolean NOT NULL DEFAULT true,PRIMARY KEY(owner_id,connection_id))");
 const key=randomBytes(32),storage=new PostgresSessionStorage(db,key),market=new Market(db);
 let events=new EventEmitter();
 const factory=()=>{events=new EventEmitter();return {
  ev:events,user:{id:"777:4@lid"},end(){},async logout(){},
  signalRepository:{lidMapping:{
   getPNForLID:async(lid:string)=>lid==="777@lid"?"555187651234@s.whatsapp.net":null,
   getLIDForPN:async()=>null,
  }},
 } as unknown as WASocket;};
 const create=()=>new ConnectionService(new SessionStore("unused",new PostgresSessionStorage(db,key)),factory,()=>true,new DestinationStore(db));
 let connector=create();
 let provenPhone:string|null=null;
 const pairing=()=>{const app=buildApp(market,connector);return new CloudPairing(db,connector,r=>app.handle(r),async()=>{},async(_actor,phone)=>{provenPhone=phone;});};
 let gateway=pairing();
 const origin="https://markbot.example.invalid",root="/v1/connector/whatsapp";
 const request=(path:string,method="GET",cookie?:string,body?:unknown,from=origin)=>new Request(origin+path,{method,headers:{...(cookie?{cookie}:{}),...(method==="POST"?{origin:from,"content-type":"application/json"}:{})},body:body===undefined?undefined:JSON.stringify(body)});
 try{
  const initial=await gateway.handle(request(root));expect(await initial.json()).toMatchObject({enabled:true,status:"IDLE",connections:[]});
  expect((await gateway.handle(request(root+"/qr"))).status).toBe(401);
  expect((await gateway.handle(request(root+"/self/contact"))).status).toBe(401);
  expect((await gateway.handle(request("/v1/me"))).status).toBe(401);
  expect((await gateway.handle(request(root+"/link","POST",undefined,{consent:false}))).status).toBe(400);
  expect((await gateway.handle(request(root+"/link","POST",undefined,{consent:true,phone:"+1 202 555 0100"}))).status).toBe(400);
  await expect(gateway.handle(request(root+"/link","POST",undefined,{consent:true},"https://other.invalid"))).rejects.toThrow("CROSS_ORIGIN_FORBIDDEN");
  const link=await gateway.handle(request(root+"/link","POST",undefined,{consent:true}));
  expect(link.status).toBe(200);const linked=await link.json() as {id:string;status:string};expect(linked.status).toBe("WAITING");
  const cookie=link.headers.get("set-cookie")!;expect(cookie).toContain("HttpOnly");expect(cookie).toContain("Secure");expect(cookie).toContain("SameSite=Strict");
  const browser=cookie.split(";")[0],token=browser.split("=")[1];
  expect((await gateway.handle(request("/v1/me","GET",browser))).status).toBe(401);
  expect((await gateway.handle(request(root+"/self/contact","GET",browser))).status).toBe(401);
  await expect(market.actor(token)).rejects.toThrow("UNAUTHORIZED");
  const row=await one(db,"SELECT id,name,role,active FROM users WHERE token_hash=$1",[hash(token)]);expect(row.active).toBe(false);
  const actor={id:row.id,name:row.name,role:"ADMIN"} as Actor;
  events.emit("connection.update",{qr:"test-qr"});
  const revision=connector.status(actor).qrRevision;
  expect(revision).toMatch(/^[a-f0-9-]{36}$/);
  expect(connector.status(actor).qrRevision).toBe(revision);
  events.emit("connection.update",{qr:"rotated-qr"});
  expect(connector.status(actor).qrRevision).not.toBe(revision);
  expect((await gateway.handle(request(root+"/qr?connectionId="+linked.id,"GET",browser))).headers.get("content-type")).toBe("image/png");
  expect((await gateway.handle(request(root+"/qr?connectionId="+linked.id))).status).toBe(401);
  events.emit("connection.update",{connection:"open"});
  const until=Date.now()+3000;while(connector.status(actor).status!=="CONNECTED"&&Date.now()<until)await Bun.sleep(20);
  expect(connector.status(actor).status).toBe("CONNECTED");
  expect(String(provenPhone)).toBe("5551987651234");
  expect(connector.status(actor).qrRevision).toBeNull();
  expect((await one(db,"SELECT enabled FROM self_chat_consent WHERE admin_id=$1 AND identity_hash=$2",[actor.id,connector.selfIdentity(actor)])).enabled).toBe(true);
  expect((await one(db,"SELECT active FROM users WHERE id=$1",[actor.id])).active).toBe(true);
  expect((await gateway.handle(request(root,"GET",browser))).status).toBe(200);
  expect((await gateway.handle(request("/v1/me","GET",browser))).status).toBe(200);
  expect((await market.actor(token)).id).toBe(actor.id);
  const contact=await gateway.handle(request(root+"/self/contact?connectionId="+linked.id,"GET",browser));
  expect(contact.status).toBe(302);expect(contact.headers.get("location")).toBe("https://wa.me/5551987651234?text=markbot");
  expect(contact.headers.get("cache-control")).toContain("no-store");
  expect((await gateway.handle(request(root+"/self/contact?connectionId="+randomUUID(),"GET",browser))).status).toBe(409);
  const outsider=await market.createUser("Other fixture","ADMIN",undefined,new Date(Date.now()+60000).toISOString());
  expect((await gateway.handle(request(root+"/self/contact?connectionId="+linked.id,"GET","__Host-markbot_cloud="+outsider.token))).status).toBe(409);
  expect(await connector.hasVerifiedOwnerPhone(actor,"5551987651234")).toBe(true);
  expect(await connector.hasVerifiedOwnerPhone(actor,"5551987651235")).toBe(false);
  expect(await connector.hasVerifiedOwnerPhone({...actor,id:randomUUID()},"5551987651234")).toBe(false);
  expect(await connector.hasVerifiedOwnerPhone({...actor,role:"ADVERTISER"},"5551987651234")).toBe(false);
  const previousOwnerPhone=process.env.MARKBOT_OWNER_PHONE;
  try{
   process.env.MARKBOT_OWNER_PHONE="5551987651234";
   expect(await (await gateway.handle(request("/v1/dashboard/capabilities","GET",browser))).json()).toEqual({owner:true});
   expect((await gateway.handle(request("/v1/owner/overview","GET",browser))).status).toBe(200);
   process.env.MARKBOT_OWNER_PHONE="5551987651235";
   expect(await (await gateway.handle(request("/v1/dashboard/capabilities","GET",browser))).json()).toEqual({owner:false});
   expect((await gateway.handle(request("/v1/owner/overview","GET",browser))).status).toBe(403);
  }finally{if(previousOwnerPhone===undefined)delete process.env.MARKBOT_OWNER_PHONE;else process.env.MARKBOT_OWNER_PHONE=previousOwnerPhone;}
  expect(await storage.list(actor.id)).toEqual([linked.id]);
  const ciphertext=await storage.read(actor.id,linked.id);expect(ciphertext).not.toBeNull();expect(ciphertext!.includes(Buffer.from("registrationId"))).toBe(false);
  expect(await storage.list(randomUUID())).toEqual([]);
  const wrong=new SessionStore("unused",new PostgresSessionStorage(db,randomBytes(32)));
  await expect(wrong.load(actor.id,linked.id)).rejects.toThrow();
  await connector.pause(actor,linked.id);
  await db.query("UPDATE self_chat_consent SET enabled=false WHERE admin_id=$1",[actor.id]);
  expect((await gateway.handle(request(root+"/self/contact?connectionId="+linked.id,"GET",browser))).status).toBe(409);
  expect(await storage.resumable(actor.id)).toEqual([]);
  expect(await storage.list(actor.id)).toEqual([linked.id]);
  await connector.close();connector=create();gateway=pairing();
  expect((await connector.start(actor,{consent:true,resume:true,connectionId:linked.id})).id).toBe(linked.id);
  events.emit("connection.update",{connection:"open"});
  const again=Date.now()+3000;while(connector.status(actor).status!=="CONNECTED"&&Date.now()<again)await Bun.sleep(20);
  expect(connector.status(actor).status).toBe("CONNECTED");
  expect((await one(db,"SELECT enabled FROM self_chat_consent WHERE admin_id=$1",[actor.id])).enabled).toBe(false);
  expect(await storage.resumable(actor.id)).toEqual([linked.id]);
  expect((await gateway.handle(request("/v1/me","GET",browser))).status).toBe(200);
 }finally{await connector.close();await db.close();}
});
