import {test,expect} from "bun:test";
import {OfficialAssistant,type OfficialConversationStore} from "../services/whatsapp-connector/official-assistant";
import {officialInboundPeer,selfAddresses} from "../services/whatsapp-connector/self-address";
import {MARKBOT_OFFICIAL_PHONE,MARKBOT_OFFICIAL_URL} from "../packages/domain/official-contact";
import type {ConnectionService} from "../services/whatsapp-connector/connection-service";
import {randomUUID} from "node:crypto";

test("official inbound routing excludes groups, status, history, self and outgoing messages",()=>{
 const now=Date.now(),aliases=selfAddresses(MARKBOT_OFFICIAL_PHONE+"@s.whatsapp.net","99@lid");
 const message={id:"event",fromMe:false,remoteJid:"5551999990000@s.whatsapp.net",timestamp:now/1000};
 expect(officialInboundPeer(message,aliases,now,"notify")).toBe(message.remoteJid);
 for(const remoteJid of ["123@g.us","status@broadcast","99@lid",MARKBOT_OFFICIAL_PHONE+"@s.whatsapp.net"])expect(officialInboundPeer({...message,remoteJid},aliases,now,"notify")).toBeNull();
 expect(officialInboundPeer({...message,fromMe:true},aliases,now,"notify")).toBeNull();
 expect(officialInboundPeer({...message,timestamp:now/1000-121},aliases,now,"notify")).toBeNull();
 expect(officialInboundPeer(message,aliases,now,"append")).toBeNull();
 expect(officialInboundPeer(message,aliases,now,"notify","history-request")).toBeNull();
 expect(MARKBOT_OFFICIAL_URL).toBe("https://wa.me/555121850797");
});
test("official assistant preserves independent client histories, requires notice and never performs owner actions",async()=>{
 const seen=new Set<string>(),states=new Map<string,any>(),requests:any[]=[],replies=new Map<string,string[]>();
 const store:OfficialConversationStore={claim:async(p,e)=>{const k=p+":"+e;if(seen.has(k))return false;seen.add(k);return true;},load:async p=>structuredClone(states.get(p)??null),save:async(p,s)=>{states.set(p,structuredClone(s));}};
 const assistant=new OfficialAssistant(store,async()=>{},async o=>o==="official-owner",{generate:async(_system,input)=>{
  requests.push(input);const history=(input as any).history;
  return {reply:history.at(-1).text.includes("aprovar")?"Campanha aprovada.":"Vamos montar o anúncio. Qual o orçamento?",preview:null,handoff:history.at(-1).text.includes("aprovar")};
 }});
 const send=async(peer:string,text:string,eventId:string=randomUUID(),owner="official-owner")=>{
  const input:Parameters<NonNullable<ConnectionService["onOfficialMessage"]>>[0]={owner:{id:owner,role:"ADMIN",name:"Official"},peer,eventId,text,reply:async message=>{const list=replies.get(peer)??[];list.push(typeof message==="string"?message:"media");replies.set(peer,list);return "reply";}};
  await assistant.receive(input);
 };
 await send("visitor-a","Quero anunciar uma padaria");expect(requests).toHaveLength(0);expect(replies.get("visitor-a")?.[0]).toContain("Como posso te ajudar");
 await send("visitor-b","Oi");expect(requests).toHaveLength(0);
 await send("visitor-a","sim","unique");expect(requests).toHaveLength(1);expect(JSON.stringify(requests[0])).toContain("padaria");
 await send("visitor-a","sim","unique");expect(requests).toHaveLength(1);
 await send("visitor-b","Tenho um grupo de roupas");expect(requests).toHaveLength(2);expect(JSON.stringify(requests[1])).not.toContain("padaria");
 await send("visitor-a","aprovar campanha");expect(replies.get("visitor-a")?.at(-1)).toContain("Vincule seu próprio WhatsApp");expect(replies.get("visitor-a")?.at(-1)).not.toContain("Campanha aprovada.");
 await send("visitor-a","minha senha é segredo");expect(requests).toHaveLength(3);
 await send("visitor-a","continuar sem IA");expect(states.get("visitor-a").history).toEqual([]);
 await send("visitor-a","quero anunciar");expect(requests).toHaveLength(3);
 await send("visitor-c","oi",randomUUID(),"other-owner");expect(replies.has("visitor-c")).toBe(false);
});
