import type {ConnectionService} from "./connection-service";
import type {SelfChat} from "./self-chat";
import {norm} from "./flow-input";

type Incoming=Parameters<NonNullable<ConnectionService["onOfficialMessage"]>>[0];
export interface LinkedOfficialGate {
 claim(peer:string,event:string):Promise<boolean>;
 awaitingConsent(scope:string):Promise<boolean>;
 requestConsent(scope:string):Promise<void>;
 clearConsent(scope:string):Promise<void>;
}
// Identity comes only from the verified socket mapping, never message text.
export async function routeLinkedOfficial(input:Incoming,chat:Pick<SelfChat,"officialAccess"|"setIdentityConsent"|"receiveOfficial">,gate:LinkedOfficialGate,admit:(scope:string)=>Promise<void>){
 const customer=input.customer;if(!customer)return false;
 const {actor,identity}=customer,scope=actor.id+":"+identity;
 if(!await gate.claim("linked:"+scope,input.eventId))return true;
 try{await admit(scope);}catch{await input.reply("Estou recebendo muitas mensagens. Pode tentar de novo em instantes?");return true;}
 const access=await chat.officialAccess(actor,identity);
 if(access==="NOT_READY"){await input.reply("Reconheci seu número, mas a conexão está temporariamente indisponível. Não precisa parear novamente. Tente em instantes.");return true;}
 if(access==="INACTIVE"){await input.reply("Reconheci seu número, mas a conta não está ativa. Confira o acesso em https://markbot-one.vercel.app.");return true;}
 if(access==="CONSENT"){
  const q=norm(input.text).replace(/[.!?]+$/,"");
  if(/^(?:nao|nao autorizo|recuso|continuar sem autorizacao)$/.test(q)){await gate.clearConsent(scope);await input.reply("Tudo bem. Sua vinculação permanece, mas não vou operar sua conta pelo chat.");return true;}
  const explicit=/^(?:autorizo o atendimento|autorizo o markbot)$/.test(q);
  if(explicit||/^(?:sim|autorizo|aceito|pode continuar|pode)$/.test(q)&&await gate.awaitingConsent(scope)){
   await chat.setIdentityConsent(actor,identity,true);await gate.clearConsent(scope);
   await input.reply("Pronto! Seu número já está vinculado e autorizado. Como posso te ajudar hoje?");return true;
  }
  await gate.requestConsent(scope);
  await input.reply("Oi! Seu WhatsApp já está vinculado. Só preciso da sua autorização para gerenciar suas campanhas e grupos por aqui. Posso continuar?");return true;
 }
 if(!await chat.receiveOfficial(actor,identity,input.eventId,input.text,input.quoted))
  await input.reply("Sua conexão mudou durante o atendimento. Tente novamente em instantes.");
 return true;
}
