import {DomainError} from "../../packages/domain";
import type {Market,Actor} from "../../packages/campaigns/market";
import type {ConnectionService} from "./connection-service";
import {SelfAssistant} from "./ai-assistant";
import {OfficialCustomerIdentity} from "./official-customer-identity";
import {defaultFlowProvider,type FlowProvider} from "./flow-ai";

type Incoming=Parameters<NonNullable<ConnectionService["onOfficialMessage"]>>[0];

/** The incoming authenticated official socket is the chat transport only.
 * It does not grant access to the visitor's WhatsApp session or groups. */
export class OfficialCustomerFlow {
 constructor(private market:Market,private connector:ConnectionService,private identities:OfficialCustomerIdentity,private provider:FlowProvider=defaultFlowProvider()){}
 async receive(input:Incoming,request:string){
  if(!input.verifiedPhone){await input.reply("Não consegui confirmar seu número pelo WhatsApp. Sua conta não foi criada nem alterada. Tente enviar uma nova mensagem.");return;}
  const {actor,identity}=await this.identities.resolve(input.verifiedPhone);
  // Only the verified peer for this message can send/receive on this virtual
  // advertiser transport. No personal socket or administrator group access.
  const forbidden=async()=>{throw new DomainError("ADMIN_LINK_REQUIRED",403);};
  const bridge=new Proxy(this.connector,{
   get:(target,key)=>{
    if(key==="officialConversationChannel")return true;
    if(key==="hasConnectedIdentity")return (a:Actor,i:string)=>a.id===actor.id&&i===identity;
    if(key==="selfIdentity")return (a:Actor)=>a.id===actor.id?identity:null;
    if(key==="conversationReady")return async(a:Actor,i:string)=>a.id===actor.id&&i===identity;
    if(key==="sendSelf")return async(a:Actor,i:string,message:Parameters<Incoming["reply"]>[0])=>{
     if(a.id!==actor.id||i!==identity)throw new DomainError("OFFICIAL_CUSTOMER_SCOPE",403);
     return input.reply(message);
    };
    if(key==="sendRichSelf"||key==="previewModels"||key==="sendVisualPreview")return undefined;
    if(key==="previewReadable"||key==="previewCreative")return async(a:Actor,i:string,...args:Parameters<NonNullable<Incoming["preview"]>>)=>{
     if(a.id!==actor.id||i!==identity)throw new DomainError("OFFICIAL_CUSTOMER_SCOPE",403);
     return input.preview?input.preview(...args):input.reply(args[1]);
    };
    if(key==="groupsForIdentity"||key==="groups")return async()=>[];
    if(key==="selectedDestination"||key==="select"||key==="deselect")return forbidden;
    if(key==="connectedAdmins")return ()=>[];
    const value=Reflect.get(target,key,target);
    return typeof value==="function"?value.bind(target):value;
   }
  }) as ConnectionService;
  await new SelfAssistant(this.market,bridge,this.provider,undefined,true).receive(actor,identity,input.eventId,request,input.quoted);
 }
}
