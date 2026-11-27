import {openDb} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {SelfAssistant} from "../services/whatsapp-connector/ai-assistant";
import {SelfChat} from "../services/whatsapp-connector/self-chat";
import type {ConnectionService} from "../services/whatsapp-connector/connection-service";
const db=await openDb({url:"",dir:"memory://"});
try{
 const m=new Market(db),a=await m.createUser("Synthetic bakery tester","ADMIN");
 const messages:string[]=[];const c={selfIdentity:()=> "synthetic",sendSelf:async(_a:unknown,_i:unknown,s:string)=>{messages.push(s);return "reply-"+messages.length},groups:async()=>[]} as unknown as ConnectionService;
 await new SelfChat(m,c).consent(a,true);
 const ai=new SelfAssistant(m,c);
 const steps=["MarkBot quero anunciar","1","Pães frescos todos os dias!","OK","Alimentação","daqui a 4 dias","7h","1","150"];
 for(const [n,s] of steps.entries())await ai.receive(a,"synthetic","step-"+n,s);
 const updated=messages.at(-1)??"";
 if(!updated.includes("150,00")||!updated.includes("07:00")||!updated.includes("Confirmar"))throw new Error("Deterministic flow regression");
 console.log(updated);
 console.log("Deterministic flow: OK, no AI provider.");
}finally{await db.close()}
