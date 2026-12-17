import {test,expect} from "bun:test";
import {randomBytes,randomUUID} from "node:crypto";
import {openDb,one} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {OfficialCustomerIdentity} from "../services/whatsapp-connector/official-customer-identity";
import {OfficialCustomerFlow} from "../services/whatsapp-connector/official-customer-flow";
import {buildApp} from "../apps/api";
import type {ConnectionService} from "../services/whatsapp-connector/connection-service";

test("verified official customer owns one persistent advertiser without pairing; verified browser pairing recovers it",async()=>{
 const db=await openDb({dir:"memory://"});
 try{
  const identities=new OfficialCustomerIdentity(db,randomBytes(32));
  await expect(identities.resolve("qualquer numero digitado")).rejects.toThrow("UNVERIFIED_CUSTOMER_PHONE");
  const customer=await identities.resolve("5551999990000");
  expect(await identities.resolve("5551999990000")).toEqual(customer);
  const stranger=await identities.resolve("5551987651234");
  expect(stranger.advertiserId).not.toBe(customer.advertiserId);
  expect((await one(db,"SELECT count(*)::int AS total FROM official_advertiser_identities")).total).toBe(2);
  const market=new Market(db);
  const web=await market.createUser("Web verified","ADMIN");
  const webActor={id:web.id,name:web.name,role:web.role};
  expect(await identities.attachPairedAdmin(webActor,"5551999990000")).toBe(true);
  expect((await market.linkedAdvertiser(webActor)).id).toBe(customer.advertiserId);
  expect((await market.linkedAdvertiser(customer.actor)).id).toBe(customer.advertiserId);
  expect((await market.linkedAdvertiser(stranger.actor)).id).not.toBe(customer.advertiserId);
  expect(await identities.attachPairedAdmin(webActor,"5551999990000")).toBe(true);
  expect((await one(db,"SELECT count(*)::int AS n FROM ai_advertiser_profiles WHERE admin_id=$1",[web.id])).n).toBe(1);
  const pairedFirst=await market.createUser("Paired first","ADMIN");
  const pairedActor={id:pairedFirst.id,name:pairedFirst.name,role:pairedFirst.role};
  const before=await market.linkedAdvertiser(pairedActor);
  expect(await identities.attachPairedAdmin(pairedActor,"5551988881111")).toBe(true);
  expect((await identities.resolve("5551988881111")).advertiserId).toBe(before.id);
  expect(await identities.attachPairedAdmin(pairedActor,"5551988881111")).toBe(true);
 }finally{await db.close();}
});

test("unpaired verified official chat uses the actual persistent campaign workflow, not the informational assistant",async()=>{
 const db=await openDb({dir:"memory://"});
 const prior=process.env.MARKBOT_CONVERSATION_MODE,previousAvailability=process.env.MARKBOT_AI_AVAILABLE;
 process.env.MARKBOT_CONVERSATION_MODE="deterministic";
 process.env.MARKBOT_AI_AVAILABLE="false";
 try{
  const market=new Market(db),identity=new OfficialCustomerIdentity(db,randomBytes(32));
  const flow=new OfficialCustomerFlow(market,{} as ConnectionService,identity,{generate:async()=>{throw Error("No AI required for deterministic ad workflow");}});
  const sent:string[]=[],peer="5551999990000@s.whatsapp.net";
  const send=async(text:string)=>flow.receive({owner:{id:"official",role:"ADMIN",name:"MarkBot"},peer,verifiedPhone:"5551999990000",eventId:randomUUID(),text,reply:async message=>{sent.push(typeof message==="string"?message:"media");return randomUUID();},preview:async(_kind,text)=>{sent.push("native preview: "+text);return randomUUID();}},text);
  await send("Quero criar um anúncio");
  await send("1");
  await send("Pães artesanais todos os dias!");
  expect(sent.some(s=>s.includes("native preview: Pães artesanais"))).toBe(true);
  await send("OK");
  await send("1");
  await send("daqui a 4 dias");
  await send("9h");
  await send("sem localização");
  await send("1");
  await send("150");
  const customer=await identity.resolve("5551999990000");
  const pending=await one(db,"SELECT pending,flow_step FROM ai_self_sessions WHERE admin_id=$1",[customer.actor.id]);
  expect(pending.flow_step).toBe("FINAL");
  expect(pending.pending?.type).toBe("CAMPAIGN");
  await send("Confirmar");
  const campaigns=await one(db,"SELECT count(*)::int AS n FROM campaigns WHERE advertiser_id=$1",[customer.advertiserId]);
  expect(campaigns.n).toBe(1);
  const web=await market.createUser("Verified web login","ADMIN");
  await identity.attachPairedAdmin({id:web.id,name:web.name,role:web.role},"5551999990000");
  const app=buildApp(market,{} as ConnectionService);
  const overview=await app.handle(new Request("https://markbot.example.invalid/v1/advertiser/overview",{headers:{authorization:"Bearer "+web.token}}));
  expect(overview.status).toBe(200);
  const dashboard=await overview.json() as {campaigns:unknown[]};
  expect(dashboard.campaigns).toHaveLength(1);
  await send("Meus anúncios");
  expect(sent.some(s=>s.includes("Pães artesanais"))).toBe(true);
 }finally{if(prior===undefined)delete process.env.MARKBOT_CONVERSATION_MODE;else process.env.MARKBOT_CONVERSATION_MODE=prior;if(previousAvailability===undefined)delete process.env.MARKBOT_AI_AVAILABLE;else process.env.MARKBOT_AI_AVAILABLE=previousAvailability;await db.close();}
});
