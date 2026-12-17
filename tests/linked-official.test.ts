import {test,expect} from "bun:test";
import {routeLinkedOfficial,type LinkedOfficialGate} from "../services/whatsapp-connector/linked-official";
import {SelfChat} from "../services/whatsapp-connector/self-chat";
import {Market} from "../packages/campaigns/market";
import {openDb,one} from "../packages/db";
import type {ConnectionService} from "../services/whatsapp-connector/connection-service";
test("linked chat restores consent in conversation and deduplicates all responses",async()=>{
 const actor={id:"customer",name:"Customer",role:"ADMIN" as const},seen=new Set<string>(),pending=new Set<string>(),sent:string[]=[],received:string[]=[];
 let access:"READY"|"CONSENT"|"NOT_READY"|"INACTIVE"="CONSENT",writes=0;
 const chat={officialAccess:async()=>access,setIdentityConsent:async()=>{writes++;access="READY";},receiveOfficial:async(_a:unknown,_i:string,_e:string,t:string)=>{received.push(t);return true;}};
 const gate:LinkedOfficialGate={claim:async(p,e)=>{const k=p+e;if(seen.has(k))return false;seen.add(k);return true;},awaitingConsent:async s=>pending.has(s),requestConsent:async s=>{pending.add(s)},clearConsent:async s=>{pending.delete(s)}};
 const send=(id:string,text:string)=>routeLinkedOfficial({owner:{...actor,id:"official"},peer:"fixture",eventId:id,text,customer:{actor,identity:"personal"},reply:async msg=>{sent.push(String(msg));return "reply";}},chat,gate,async()=>{});
 await Promise.all([send("1","Oi"),send("1","Oi")]);
 expect(sent).toHaveLength(1);expect(sent[0]).toContain("já está vinculado");expect(writes).toBe(0);
 await send("2","sim");expect(writes).toBe(1);expect(sent.at(-1)).toContain("Como posso te ajudar");
 await send("3","Quero anunciar");await send("3","Quero anunciar");expect(received).toEqual(["Quero anunciar"]);
 access="NOT_READY";await send("4","Oi");expect(sent.at(-1)).toContain("Não precisa parear novamente");
 access="INACTIVE";await send("5","Oi");expect(sent.at(-1)).toContain("não está ativa");expect(writes).toBe(1);
});
test("verified PN/LID aliases retain consent but never replace explicit revocation or authorize another identity",async()=>{
 const db=await openDb({dir:"memory://"}),m=new Market(db),a=await m.createUser("Consent fixture","ADMIN");
 const c={conversationReady:async()=>true,hasConnectedIdentity:()=>true,selfIdentity:()=>"new",verifiedConsentAliases:async()=>["old"]} as unknown as ConnectionService;
 const chat=new SelfChat(m,c);
 try{
  await db.query("INSERT INTO self_chat_consent(admin_id,identity_hash,enabled) VALUES($1,'old',true)",[a.id]);
  expect(await chat.officialAccess(a,"new")).toBe("READY");
  expect((await one(db,"SELECT enabled FROM self_chat_consent WHERE admin_id=$1 AND identity_hash='new'",[a.id])).enabled).toBe(true);
  await chat.setIdentityConsent(a,"new",false);expect(await chat.officialAccess(a,"new")).toBe("CONSENT");
  c.verifiedConsentAliases=async()=>[];expect(await chat.officialAccess(a,"unrelated")).toBe("CONSENT");
 }finally{await db.close();}
});
