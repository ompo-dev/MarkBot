import makeWASocket,{DisconnectReason,fetchLatestWaWebVersion,jidNormalizedUser,generateWAMessageFromContent,generateMessageIDV2,downloadMediaMessage,prepareWAMessageMedia,type proto,type WASocket,type AuthenticationState,type ConnectionState,type AnyMessageContent} from "baileys";
import pino from "pino";
import QRCode from "qrcode";
import {id,hash,requireThat,type AdButton} from "../../packages/domain";
import type {Actor} from "../../packages/campaigns/market";
import {SessionStore} from "./session-store";
import {DestinationStore,groupDestination,destinationKey,type Destination} from "./destinations";
import {labRich,nativeResponse,nativeRelayNodes,textFallback,nativeButtons,nativeList,nativeUrl,nativeCarousel,nativeCopy,nativeMixed,png,type RichKind,type RichVariant} from "./rich";
import {formats,previewActions,type AdFormat} from "./ad-formats";
import {demoVideo} from "./demo-video";
import {MediaAlbumBuffer,type MediaItem} from "./media-album";
import {directAddress,selfAddresses,isSelfAddress,isFreshSelfMessage,allowSelfUpsert,officialInboundPeer} from "./self-address";
import {fetchGroupAvatar,type AvatarImage} from "./group-avatar";
import {ownerPhoneMatches,ownWhatsAppLid,savedOwnerPhoneMatches} from "../owner-access";
import {renderButtonPreview,type PreviewButton} from "./preview-image";
import {BrazilPhone,verifiedBrazilPhone} from "../../packages/domain/brazil-phone";
import {MARKBOT_OFFICIAL_PHONE} from "../../packages/domain/official-contact";
type Status="IDLE"|"WAITING"|"CONNECTED"|"RECONNECTING"|"DISCONNECTED"|"FAILED"|"PAUSED";
type Session={id:string;storeKey?:string;owner:string;status:Status;qr:string|null;code:string|null;error:string|null;expiresAt:number;socket?:WASocket;timer?:ReturnType<typeof setTimeout>;auth?:Awaited<ReturnType<SessionStore["auth"]>>;attempts:number;lastDisconnectCode?:number;lastDisconnectAt?:number;selected:Map<string,Destination>;groups:Map<string,Destination>;phone?:string;codeRequested:boolean;loadedAt?:number;lastIdentity?:string;resuming?:boolean;pairingRestart?:boolean;pairedConsentRecorded?:boolean};
type Factory=(auth:AuthenticationState)=>WASocket|Promise<WASocket>;
export type OfficialPreview=(kind:AdFormat,text:string,link:string|undefined,assets:{kind:"IMAGE"|"VIDEO";bytes:Buffer;mime:string}[],label?:string,options?:{actions?:string[];cardTexts?:string[];cardLinks?:string[];cardLabels?:string[];ctaLabel?:string;ctaCopyCode?:string;mixedButtons?:AdButton[]})=>Promise<string|null>;
const logger=pino({level:process.env.MARKBOT_WHATSAPP_LOG_LEVEL??"warn"});
let cachedWebVersion:{version:Awaited<ReturnType<typeof fetchLatestWaWebVersion>>["version"];until:number}|undefined;
let versionRequest:Promise<void>|undefined;
async function webVersion(){
 if(cachedWebVersion&&Date.now()<cachedWebVersion.until)return cachedWebVersion.version;
 if(!versionRequest)versionRequest=fetchLatestWaWebVersion({signal:AbortSignal.timeout(8000)}).then(result=>{
  if(result.isLatest)cachedWebVersion={version:result.version,until:Date.now()+15*60*1000};
 }).catch(()=>{}).finally(()=>{versionRequest=undefined});
 await versionRequest;
 return cachedWebVersion?.version;
}
const defaultFactory:Factory=async auth=>{
 const version=await webVersion();
 return makeWASocket({auth,...(version?{version}:{}),logger:pino({level:process.env.MARKBOT_WHATSAPP_LOG_LEVEL??"warn"}),syncFullHistory:false,shouldSyncHistoryMessage:history=>history.syncType!==2&&history.syncType!==6,getMessage:async()=>undefined,markOnlineOnConnect:false,generateHighQualityLinkPreview:false});
};
export class ConnectionService {
 private sessions=new Map<string,Map<string,Session>>();
 private groupRequests=new WeakMap<Session,Promise<void>>();
 private qrRevisions=new WeakMap<Session,{qr:string;revision:string}>();
 private groupAvatars=new WeakMap<Session,Map<string,{until:number;promise:Promise<AvatarImage|null>}>>();
 private groupFailures=new WeakMap<Session,{socket:WASocket;until:number;error:unknown}>();
 private outgoing=new Set<string>();
 private rememberOutgoing(id:string){this.outgoing.add(id);if(this.outgoing.size>4096)this.outgoing.delete(this.outgoing.values().next().value!);}
 private ownerMap(owner:string){return this.sessions.get(owner)}
 private allSessions(){return [...this.sessions.values()].flatMap(m=>[...m.values()])}
 private totalSessions(){return this.allSessions().length}
 private pick(owner:string,connectionId?:string,preferPending=false){
  const map=this.ownerMap(owner);if(!map?.size)return undefined;
  if(connectionId)return map.get(connectionId);
  const list=[...map.values()];
  const order:Status[]=preferPending?["WAITING","FAILED","CONNECTED","RECONNECTING","PAUSED","DISCONNECTED","IDLE"]:["CONNECTED","WAITING","RECONNECTING","FAILED","PAUSED","DISCONNECTED","IDLE"];
  for(const st of order){const hit=list.find(s=>s.status===st);if(hit)return hit;}
  return list[0];
 }
 private byIdentity(owner:string,identity:string){
  const map=this.ownerMap(owner);if(!map)return undefined;
  return [...map.values()].find(s=>s.status==="CONNECTED"&&this.selfJid(s)&&hash(this.selfJid(s)!)===identity);
 }
 onSelfCommand?: (actor:Actor,identity:string,eventId:string,command:string)=>Promise<void>;
 onPaired?: (actor:Actor,identity:string,verifiedPhone?:string)=>Promise<void>;
 onVerifiedConnected?: (actor:Actor,verifiedPhone:string)=>Promise<void>;
 onSelfAI?: (actor:Actor,identity:string,eventId:string,command:string,quoted?:string)=>Promise<void>;
 onOfficialMessage?: (input:{owner:Actor;peer:string;eventId:string;text:string;quoted?:string;verifiedPhone?:string;customer?:{actor:Actor;identity:string};reply:(message:string|AnyMessageContent)=>Promise<string>;preview?:OfficialPreview})=>Promise<void>;
 officialConversationChannel=false;
 private officialSockets=new WeakSet<WASocket>();
 private officialPeers=new WeakMap<WASocket,Map<string,{peer:string;alternate?:string}>>();
 private async officialSocket(s:Session,socket:WASocket,actor:Actor){
  if(process.env.MARKBOT_OFFICIAL_CHAT_ENABLED==="false"||!this.current(s)||s.socket!==socket||s.status!=="CONNECTED")return false;
  if(this.officialSockets.has(socket))return true;
  try{if(await this.ownContactPhone(actor,s.id)!==MARKBOT_OFFICIAL_PHONE)return false;}catch{return false;}
  this.officialSockets.add(socket);return true;
 }
 private actorFor(s:Session):Actor{return {id:s.owner,role:"ADMIN",name:"Administrador"};}
 private async officialConnection(){
  for(const s of this.allSessions())if(s.socket&&await this.officialSocket(s,s.socket,this.actorFor(s)))return {session:s,socket:s.socket};
  return null;
 }
 private async phoneFor(s:Session){
  try{return await this.ownContactPhone(this.actorFor(s),s.id);}catch{return null;}
 }
 private async protectedOfficial(owner:string,cid:string,s?:Session){
  if(!this.officialConversationChannel)return false;
  if(s?.socket&&this.officialSockets.has(s.socket))return true;
  if(s?.status==="CONNECTED"&&await this.phoneFor(s)===MARKBOT_OFFICIAL_PHONE)return true;
  const saved=await this.store.load(owner,cid);
  return !!saved&&savedOwnerPhoneMatches(MARKBOT_OFFICIAL_PHONE,saved.creds.me,saved.keys);
 }
 async officialReady(){return !!await this.officialConnection();}
 private async customerForPeer(official:WASocket,peer:string,alternate?:string){
  // Resolve a LID via the official socket's authenticated mapping. Never
  // identify a customer by an arbitrary number written in message text.
  let phone=verifiedBrazilPhone(peer);
  const alt=directAddress(alternate);
  if(!phone&&peer.endsWith("@lid")&&alt?.endsWith("@s.whatsapp.net"))phone=verifiedBrazilPhone(alt);
  if(!phone&&peer.endsWith("@lid"))try{phone=verifiedBrazilPhone((await Promise.race([official.signalRepository?.lidMapping?.getPNForLID(peer),new Promise<null>(r=>setTimeout(()=>r(null),1800))]))??undefined);}catch{}
  if(phone===MARKBOT_OFFICIAL_PHONE)return undefined;
  const matches:{actor:Actor;identity:string}[]=[];
  for(const s of this.allSessions()){
   if(s.status!=="CONNECTED"||!s.socket)continue;
   const socket=s.socket,identity=this.selfJid(s),aliases=selfAddresses(identity,socket.user?.lid,socket.user?.phoneNumber);
   if(identity&&(isSelfAddress(aliases,peer,alt)||phone&&await this.phoneFor(s)===phone)&&s.status==="CONNECTED"&&s.socket===socket&&this.current(s))matches.push({actor:this.actorFor(s),identity:hash(identity)});
  }
  return matches.length===1?matches[0]:undefined;
 }
 private async conversationTarget(a:Actor,identity:string){
  this.admin(a);const s=this.byIdentity(a.id,identity),personal=s?.socket;
  requireThat(s&&personal,"SELF_CHAT_NOT_CONNECTED");
  if(!this.officialConversationChannel)return {socket:personal,jid:this.selfJid(s)!};
  const phone=await this.phoneFor(s),official=await this.officialConnection();
  requireThat(phone&&phone!==MARKBOT_OFFICIAL_PHONE&&official&&this.current(s)&&s.socket===personal&&s.status==="CONNECTED","OFFICIAL_CHAT_NOT_CONNECTED");
  const observed=this.officialPeers.get(official.socket)?.get(a.id+":"+identity);
  const jid=observed?.peer??phone+"@s.whatsapp.net";
  const customer=await this.customerForPeer(official.socket,jid,observed?.alternate);
  requireThat(customer?.actor.id===a.id&&customer.identity===identity,"OFFICIAL_CUSTOMER_NOT_VERIFIED");
  requireThat(await this.officialSocket(official.session,official.socket,this.actorFor(official.session)),"OFFICIAL_CHAT_NOT_CONNECTED");
  return {socket:official.socket,jid};
 }
 async conversationReady(a:Actor,identity:string){try{await this.conversationTarget(a,identity);return true;}catch{return false;}}
 async verifiedConsentAliases(a:Actor,identity:string){
  const s=this.byIdentity(a.id,identity),socket=s?.socket;
  if(!s||!socket)return [];
  const aliases=new Set(selfAddresses(socket.user?.id,socket.user?.lid,socket.user?.phoneNumber));
  const phone=await this.phoneFor(s);
  if(phone){aliases.add(phone+"@s.whatsapp.net");const old=/^(55\d{2})9([6-9]\d{7})$/.exec(phone);if(old)aliases.add(old[1]+old[2]+"@s.whatsapp.net");}
  if(!this.current(s)||s.socket!==socket||s.status!=="CONNECTED")return [];
  return [...aliases].map(hash).filter(x=>x!==identity);
 }
 async groupsForIdentity(a:Actor,identity:string){const s=this.byIdentity(a.id,identity);requireThat(s,"NOT_CONNECTED");return this.groups(a,s.id);}
 onSelfMedia?: (actor:Actor,identity:string,eventId:string,kind:"IMAGE"|"VIDEO",load:()=>Promise<File>)=>Promise<void>;
 onSelfMediaBatch?: (actor:Actor,identity:string,items:MediaItem[])=>Promise<void>;
 onSelfReaction?: (actor:Actor,identity:string,eventId:string,target:string,reaction:string)=>Promise<void>;
 onSelfReceipt?: (actor:Actor,identity:string,transportId:string,status:number)=>Promise<void>;
 onLabReceipt?: (actor:Actor,identity:string,transportId:string,status:number)=>Promise<void>;
 private selfJid(s?:Session){return directAddress(s?.socket?.user?.id)}
 selfIdentity(a:Actor,connectionId?:string){this.admin(a);const s=this.pick(a.id,connectionId);const jid=s?.status==="CONNECTED"?this.selfJid(s):null;return jid?hash(jid):null}
 hasConnectedIdentity(a:Actor,identity:string){this.admin(a);return !!this.byIdentity(a.id,identity)}
 async ownContactPhone(a:Actor,connectionId?:string){
  this.admin(a);const s=this.pick(a.id,connectionId),socket=s?.socket;
  requireThat(s?.status==="CONNECTED"&&socket,"SELF_CHAT_NOT_CONNECTED",409);
  const phone=await this.verifiedSocketPhone(s,socket);
  requireThat(phone,"SELF_CHAT_PHONE_UNAVAILABLE",409);
  return phone;
 }
 private async verifiedSocketPhone(s:Session,socket:WASocket){
  const user=socket.user;
  let phone=verifiedBrazilPhone(user?.id?.endsWith("@s.whatsapp.net")?user.id:undefined)||verifiedBrazilPhone(user?.phoneNumber);
  if(!phone){
   const lid=ownWhatsAppLid(user),mapping=socket.signalRepository?.lidMapping;
   if(lid&&mapping)try{const pn=await Promise.race([mapping.getPNForLID(lid),new Promise<null>(resolve=>setTimeout(()=>resolve(null),1800))]);phone=verifiedBrazilPhone(pn??undefined);}catch{}
  }
  return this.current(s)&&s.socket===socket?phone:null;
 }
 async hasVerifiedOwnerPhone(a:Actor,phone:string){
  if(a.role!=="ADMIN"||!/^\d{8,15}$/.test(phone))return false;
  for(const s of this.ownerMap(a.id)?.values()??[]){
   const socket=s.socket;
   if(s.status!=="CONNECTED"||!socket)continue;
   if(ownerPhoneMatches(phone,socket.user))return true;
   const lid=ownWhatsAppLid(socket.user),mapping=socket.signalRepository?.lidMapping;
   if(!lid||!mapping)continue;
   try{
    const pn=await mapping.getPNForLID(lid);
    if(this.current(s)&&s.socket===socket&&s.status==="CONNECTED"&&pn&&ownerPhoneMatches(phone,{phoneNumber:pn}))return true;
    if(pn)continue;
    const resolved=await Promise.race([mapping.getLIDForPN(phone+"@s.whatsapp.net"),new Promise<null>(resolve=>setTimeout(()=>resolve(null),1800))]);
    if(this.current(s)&&s.socket===socket&&s.status==="CONNECTED"&&ownWhatsAppLid({id:resolved??undefined})===lid)return true;
   }catch{}
  }
  // Persisted credentials are written only after the server completes pairing.
  // A requested pairing number and a browser-provided number are never proof.
  for(const cid of (await this.store.list(a.id)).slice(0,32)){
   try{const saved=await this.store.load(a.id,cid);if(saved&&savedOwnerPhoneMatches(phone,saved.creds.me,saved.keys))return true;}catch{}
  }
  return false;
 }
 identityHash(a:Actor,connectionId?:string){this.admin(a);const s=this.pick(a.id,connectionId);const jid=this.selfJid(s);return s?.lastIdentity??(jid?hash(jid):null)}
 connectedAdmins():Actor[]{const seen=new Set<string>(),out:Actor[]=[];for(const s of this.allSessions())if(s.status==="CONNECTED"&&this.selfJid(s)&&!seen.has(s.owner)){seen.add(s.owner);out.push({id:s.owner,role:"ADMIN",name:"Administrador"})}return out}
 async sendSelf(a:Actor,identity:string,message:string|AnyMessageContent){const {socket,jid}=await this.conversationTarget(a,identity);const messageId=generateMessageIDV2(socket.user?.id);this.rememberOutgoing(messageId);const sent=await socket.sendMessage(jid,typeof message==="string"?{text:message,linkPreview:null}:message,{messageId});requireThat(sent?.key.id,"SELF_CHAT_SEND_UNCERTAIN");this.rememberOutgoing(sent.key.id);return sent.key.id}
 async revokeSelf(a:Actor,identity:string,transportId:string){const {socket,jid}=await this.conversationTarget(a,identity);requireThat(transportId,"SELF_CHAT_NOT_AVAILABLE");const result=await socket.sendMessage(jid,{delete:{remoteJid:jid,fromMe:true,id:transportId}});requireThat(result?.key.id,"SELF_CHAT_REVOKE_UNCERTAIN");this.rememberOutgoing(result.key.id);return {submitted:true};}
 async sendRichSelf(a:Actor,identity:string,content:proto.IMessage){requireThat(this.enabled(),"SELF_CHAT_NOT_CONNECTED");const {socket,jid}=await this.conversationTarget(a,identity);const message=generateWAMessageFromContent(jid,content,{userJid:socket.user?.id??jid});requireThat(message.key.id&&message.message,"RICH_PREPARATION_FAILED");this.rememberOutgoing(message.key.id);const additionalNodes=nativeRelayNodes(content);await socket.relayMessage(jid,message.message,{messageId:message.key.id,...(additionalNodes.length?{additionalNodes}:{})});return message.key.id}
 async sendCopyImageSelf(a:Actor,identity:string,image:Buffer,text:string,code:string,label="Copiar Pix",allowed:()=>Promise<boolean>=async()=>true){
  if(this.officialConversationChannel){
   requireThat(await allowed(),"SELF_CHAT_NOT_CONNECTED");
   const {socket}=await this.conversationTarget(a,identity);
   const media=await prepareWAMessageMedia({image,mimetype:"image/png"},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});
   requireThat(media.imageMessage&&await allowed(),"MEDIA_PREPARATION_FAILED");
   return this.sendRichSelf(a,identity,nativeCopy(text,code,label,media.imageMessage));
  }
  this.admin(a);const s=this.byIdentity(a.id,identity),socket=s?.socket;requireThat(this.enabled()&&s?.status==="CONNECTED"&&socket&&await allowed(),"SELF_CHAT_NOT_CONNECTED");
  const media=await prepareWAMessageMedia({image,mimetype:"image/png"},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});
  requireThat(media.imageMessage,"MEDIA_PREPARATION_FAILED");
  requireThat(this.current(s)&&s.socket===socket&&this.selfJid(s)&&hash(this.selfJid(s)!)===identity&&await allowed(),"SELF_CHAT_NOT_CONNECTED");
  return this.sendRichSelf(a,identity,nativeCopy(text,code,label,media.imageMessage));
 }
 async testRichSelf(a:Actor,identity:string,kind:RichKind,variant:RichVariant="NATIVE"){const s=this.byIdentity(a.id,identity);requireThat(s?.status==="CONNECTED"&&s.socket,"SELF_CHAT_NOT_CONNECTED");if(variant==="TEXT")return this.sendSelf(a,identity,textFallback(kind));const socket=s.socket,content=await labRich(kind,socket,variant);requireThat(this.current(s)&&s.socket===socket,"NOT_CONNECTED");return this.sendRichSelf(a,identity,content)}
 async previewCreative(a:Actor,identity:string,kind:AdFormat,text:string,link:string|undefined,assets:{kind:"IMAGE"|"VIDEO";bytes:Buffer;mime:string}[],label?:string,options?:{actions?:string[];cardTexts?:string[];cardLinks?:string[];cardLabels?:string[];ctaLabel?:string;ctaCopyCode?:string;mixedButtons?:AdButton[]}){
  const s=this.byIdentity(a.id,identity),socket=s?.socket;requireThat(s&&socket,"NOT_CONNECTED");
  const heading=label===""?"":"MarkBot · "+(label??"exemplo de anúncio (prévia)");
  const body=heading?heading+"\n"+text:text;
  if(kind==="TEXT")return this.sendSelf(a,identity,body);
  if(kind==="BUTTONS"||kind==="LIST"){
   const choices=(options?.actions??previewActions(kind)).map((label,i)=>({label,id:"MB_PREVIEW_"+(i+1)}));
   if(!choices.length)return this.sendSelf(a,identity,body);
   return this.sendRichSelf(a,identity,kind==="BUTTONS"?nativeButtons(body,choices):nativeList(body,choices));
  }
  if(kind==="CTA"&&(link||options?.ctaCopyCode||options?.mixedButtons?.length)){
   const message=options?.mixedButtons?.length?nativeMixed(body,options.mixedButtons):options?.ctaCopyCode?nativeCopy(body,options.ctaCopyCode,options.ctaLabel??'Copiar código'):nativeUrl(body,link!,options?.ctaLabel),asset=assets[0];
   if(asset){const m=await prepareWAMessageMedia(asset.kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime}:{video:asset.bytes,mimetype:asset.mime},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});requireThat(m.imageMessage||m.videoMessage,"MEDIA_PREPARATION_FAILED");message.interactiveMessage!.header={hasMediaAttachment:true,imageMessage:m.imageMessage,videoMessage:m.videoMessage};}
   requireThat(this.current(s)&&s.socket===socket,"NOT_CONNECTED");return this.sendRichSelf(a,identity,message);
  }
  if(kind==="IMAGE"||kind==="VIDEO"){const asset=assets.find(m=>m.kind===kind);if(asset)return this.sendSelf(a,identity,kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime,caption:body}:{video:asset.bytes,mimetype:asset.mime,caption:body});}
  if(kind==="CAROUSEL"&&(link||options?.cardLinks?.length===assets.length)&&assets.length>=2){const cards=[];for(const [n,asset] of assets.entries()){const m=await prepareWAMessageMedia(asset.kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime}:{video:asset.bytes,mimetype:asset.mime},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});requireThat(m.imageMessage||m.videoMessage,"MEDIA_PREPARATION_FAILED");cards.push({header:{imageMessage:m.imageMessage,videoMessage:m.videoMessage},body:options?.cardTexts?.[n]??text.slice(0,160),url:options?.cardLinks?.[n]??link!,label:options?.cardLabels?.[n]})}
   requireThat(this.current(s)&&s.socket===socket,"NOT_CONNECTED");return this.sendRichSelf(a,identity,nativeCarousel([heading,options?.cardTexts?.length&&options.cardTexts[0]!==text?text:""].filter(Boolean).join("\n"),cards));
  }
  return null;
 }
 // Interactive self-chat messages can be accepted by relayMessage yet never
 // render on either client. Always use ordinary messages for a readable preview.
 // Native payload construction remains available independently.
 async sendVisualPreview(a:Actor,identity:string,text:string,buttons:PreviewButton[],body:string,illustrative=false){
  let image:Buffer;
  try{image=await renderButtonPreview(text,buttons,illustrative);}catch(e){logger.warn({error:e instanceof Error?e.name:"UNKNOWN"},"Preview image rendering failed");return this.sendSelf(a,identity,body);}
  try{
   const sent=await this.sendSelf(a,identity,{image,mimetype:"image/png",caption:body.length<=900?body:"Prévia visual · confira os detalhes na mensagem seguinte."});
   return body.length<=900?sent:await this.sendSelf(a,identity,body);
  }catch(e){logger.warn({error:e instanceof Error?e.name:"UNKNOWN"},"Preview image transport failed");return this.sendSelf(a,identity,body);}
 }
 async previewReadable(a:Actor,identity:string,kind:AdFormat,text:string,link:string|undefined,assets:{kind:"IMAGE"|"VIDEO";bytes:Buffer;mime:string}[],label?:string,options?:{actions?:string[];cardTexts?:string[];cardLinks?:string[];cardLabels?:string[];ctaLabel?:string;ctaCopyCode?:string;mixedButtons?:AdButton[]}){
  const target=await this.conversationTarget(a,identity).catch(()=>null);
  if(target&&this.officialSockets.has(target.socket))return this.previewCreative(a,identity,kind,text,link,assets,label,options);
  const title="*"+(label||"Prévia do anúncio")+"*";
  const buttons=options?.mixedButtons?.map(b=>b.type==="REPLY"?"[ "+b.label+" ] · Resposta rápida":b.type==="URL"?"[ "+b.label+" ] · Link\n"+b.url:"[ "+b.label+" ] · Copiar\n"+b.code)??(kind==="BUTTONS"||kind==="LIST"?(options?.actions??previewActions(kind)).map(x=>"[ "+x+" ]"):kind==="CTA"?[options?.ctaCopyCode?"[ "+(options.ctaLabel??"Copiar código")+" ] · Copiar\n"+options.ctaCopyCode:"[ "+(options?.ctaLabel??"Abrir site")+" ] · Link\n"+(link??"A definir")]:[]);
  const body=[title,text,...buttons,buttons.length?"Representação dos botões; a prévia interativa fica no painel quando o anúncio é criado.":""].filter(Boolean).join("\n\n");
  if(kind==="CAROUSEL"){
   const message=await this.sendSelf(a,identity,body);
   for(const [n,asset] of assets.entries()){
    const caption=["Cartão "+(n+1),options?.cardTexts?.[n]??text,options?.cardLabels?.[n]??"Ver detalhes",options?.cardLinks?.[n]??link??"Link a definir"].join("\n");
    await this.sendSelf(a,identity,asset.kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime,caption}:{video:asset.bytes,mimetype:asset.mime,caption});
   }
   return message;
  }
  const asset=assets[0];
  // Text is separate from media to avoid caption-size limits.
  if(asset)await this.sendSelf(a,identity,asset.kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime}:{video:asset.bytes,mimetype:asset.mime});
  const visual:PreviewButton[]=options?.mixedButtons??(kind==="BUTTONS"?(options?.actions??previewActions(kind)).map(label=>({type:"REPLY" as const,label})):kind==="LIST"?[{type:"REPLY",label:"Selecionar"}]:kind==="CTA"?[{type:options?.ctaCopyCode?"COPY":"URL",label:options?.ctaLabel??(options?.ctaCopyCode?"Copiar código":"Abrir site")}]:[]);
  return visual.length?this.sendVisualPreview(a,identity,text,visual,body,/exemplo|ilustrativ/i.test(label??"")):this.sendSelf(a,identity,body);
 }
 async previewModels(a:Actor,identity:string,text:string,allowed:()=>Promise<boolean>){
  const sent:AdFormat[]=[],failed:AdFormat[]=[];
  const image={kind:"IMAGE" as const,bytes:png([22,138,87],true),mime:"image/png"};
  const second={kind:"IMAGE" as const,bytes:png([68,104,197],true),mime:"image/png"};
  for(const [n,f] of formats.entries()){
   if(!await allowed()||!this.byIdentity(a.id,identity))break;
   const assets=f.id==="IMAGE"?[image]:f.id==="VIDEO"?[{kind:"VIDEO" as const,bytes:demoVideo(),mime:"video/mp4"}]:f.id==="CAROUSEL"?[image,second]:[];
   const link=f.id==="CTA"||f.id==="CAROUSEL"?"https://example.com/":undefined;
   const label=(n+1)+"/7 · "+f.label+" (exemplo)";
   try{const result=await this.previewReadable(a,identity,f.id,text.slice(0,700),link,assets,label);if(result)sent.push(f.id);else failed.push(f.id)}catch{failed.push(f.id)}
  }
  return {sent,failed};
 }
 async previewDraft(a:Actor,identity:string,kind:AdFormat,text:string,link:string|undefined,assets:{kind:"IMAGE"|"VIDEO";bytes:Buffer;mime:string}[],options?:{actions?:string[];cardTexts?:string[];cardLinks?:string[];cardLabels?:string[];ctaLabel?:string;ctaCopyCode?:string}){
  const actual=await this.previewCreative(a,identity,kind,text,link,assets,"Prévia",options);
  if(actual)return {messageId:actual,illustrative:false};
  const image={kind:"IMAGE" as const,bytes:png([22,138,87],true),mime:"image/png"};
  const second={kind:"IMAGE" as const,bytes:png([68,104,197],true),mime:"image/png"};
  const sample=kind==="IMAGE"?[image]:kind==="VIDEO"?[{kind:"VIDEO" as const,bytes:demoVideo(),mime:"video/mp4"}]:kind==="CAROUSEL"?(assets.length>=2?assets:assets.length===1&&assets[0].kind==="IMAGE"?[assets[0],second]:assets.length===1&&assets[0].kind==="VIDEO"?[assets[0],{kind:"VIDEO" as const,bytes:demoVideo(),mime:"video/mp4"}]:[image,second]):[];
  const placeholderMedia=(kind==="IMAGE"||kind==="VIDEO")&&!assets.some(m=>m.kind===kind)||kind==="CAROUSEL"&&assets.length<2;
  const placeholderLink=(kind==="CTA"||kind==="CAROUSEL")&&!link&&!options?.ctaCopyCode;
  const messageId=await this.previewCreative(a,identity,kind,text,options?.ctaCopyCode?undefined:link??"https://example.com/",sample,"Prévia · "+(placeholderMedia&&placeholderLink?"mídia e link de exemplo":placeholderMedia?"mídia de exemplo":"link de exemplo"),options);
  return {messageId,illustrative:true};
 }
 constructor(private store=new SessionStore(),private factory:Factory=defaultFactory,private enabled=()=>process.env.MARKBOT_CONNECTOR_LAB==="true",private destinations=new DestinationStore(),private reconnectDelayMs=(attempt:number)=>Math.round(Math.min(300000,1000*2**Math.min(attempt,9))*(0.8+Math.random()*0.4)),private reconnectOpenTimeoutMs=30000,private avatarFetch=fetchGroupAvatar){}
 private admin(a:Actor){requireThat(a.role==="ADMIN","FORBIDDEN",403)}
 private current(s:Session){return this.sessions.get(s.owner)?.get(s.id)===s}
 private qrRevision(s:Session){if(!s.qr){this.qrRevisions.delete(s);return null;}let current=this.qrRevisions.get(s);if(!current||current.qr!==s.qr){current={qr:s.qr,revision:id()};this.qrRevisions.set(s,current);}return current.revision;}
 private view(s?:Session){return s?{id:s.id,status:s.status,qrAvailable:!!s.qr,qrRevision:this.qrRevision(s),code:s.code,error:s.error,expiresAt:s.expiresAt as number|null,selected:[...s.selected.entries()].map(([key,g])=>({key,name:g.name,members:g.members,kind:g.kind})),mode:"LAB_ONLY" as const}:{id:null,status:"IDLE" as Status,qrAvailable:false,qrRevision:null,code:null,error:null,expiresAt:null as number|null,selected:[],mode:"LAB_ONLY" as const}}
 private statusOf(s?:Session,saved=false){const jid=this.selfJid(s),number=jid?.endsWith("@s.whatsapp.net")?jid.split("@")[0]:null;return {...this.view(s),enabled:this.enabled(),accountName:s?.socket?.user?.name??null,maskedNumber:number?"+"+"•".repeat(Math.max(0,number.length-4))+number.slice(-4):null,saved,pairing:!!s?.pairingRestart,reconnectAttempts:s?.attempts??0,lastDisconnectCode:s?.lastDisconnectCode??null,lastDisconnectAt:s?.lastDisconnectAt??null}}
 status(a:Actor,connectionId?:string){this.admin(a);const s=this.pick(a.id,connectionId);return this.statusOf(s)}
 async list(a:Actor){
  this.admin(a);
  const map=this.ownerMap(a.id),savedIds=new Set(await this.store.list(a.id));
  const out:ReturnType<ConnectionService["statusOf"]>[]=[];
  const activeStoreKeys=new Set<string>();
  if(map)for(const s of map.values()){if(s.storeKey)activeStoreKeys.add(s.storeKey);out.push(this.statusOf(s,savedIds.has(s.storeKey??s.id)));}
  for(const cid of savedIds){if(!map?.has(cid)&&!activeStoreKeys.has(cid))out.push({id:cid,status:"PAUSED",qrAvailable:false,qrRevision:null,code:null,error:null,expiresAt:null,selected:[],mode:"LAB_ONLY",enabled:this.enabled(),accountName:null,maskedNumber:null,saved:true,pairing:false,reconnectAttempts:0,lastDisconnectCode:null,lastDisconnectAt:null});}
  return out;
 }
 async hasSaved(a:Actor,connectionId?:string){this.admin(a);if(connectionId)return !!await this.store.load(a.id,connectionId);return (await this.store.list(a.id)).length>0}
 private stopTimer(s:Session){if(s.timer)clearTimeout(s.timer);s.timer=undefined}
 private scheduleReconnect(s:Session,immediate=false){
  if(!this.current(s))return;
  if(s.pairingRestart&&Date.now()>=s.expiresAt){s.status="FAILED";s.error="PAIR_TIMEOUT";void this.stop(s);return;}
  const oldSocket=s.socket;s.socket=undefined;
  if(oldSocket)try{oldSocket.end(undefined)}catch{}
  this.stopTimer(s);s.status="RECONNECTING";
  const attempt=s.attempts++;
  const wait=immediate?0:this.reconnectDelayMs(attempt);
  logger.warn({connectionId:s.id,attempt:attempt+1,delayMs:wait,disconnectCode:s.lastDisconnectCode},"WhatsApp reconnect scheduled");
  s.timer=setTimeout(()=>{
   if(!this.current(s)||s.status!=="RECONNECTING")return;
   if(s.pairingRestart&&Date.now()>=s.expiresAt){s.status="FAILED";s.error="PAIR_TIMEOUT";void this.stop(s);return;}
   s.timer=undefined;
   void this.open(s).then(()=>{
    const pendingSocket=s.socket;
    if(!pendingSocket||s.status!=="RECONNECTING")return;
    s.timer=setTimeout(()=>{
     if(!this.current(s)||s.status!=="RECONNECTING"||s.socket!==pendingSocket)return;
     s.socket=undefined;try{pendingSocket.end(new Error("RECONNECT_OPEN_TIMEOUT"))}catch{}
     logger.warn({connectionId:s.id,timeoutMs:this.reconnectOpenTimeoutMs},"WhatsApp reconnect did not open before timeout");
     this.scheduleReconnect(s);
    },this.reconnectOpenTimeoutMs);
   }).catch(error=>{
    if(!this.current(s)||s.status!=="RECONNECTING")return;
    logger.warn({connectionId:s.id,error:String(error)},"WhatsApp socket creation failed");
    this.scheduleReconnect(s);
   });
  },wait);
 }
 private async stop(s:Session,logout=false){this.stopTimer(s);const socket=s.socket;s.socket=undefined;await s.auth?.close();if(socket){if(logout){try{await Promise.race([socket.logout(),new Promise((_,reject)=>setTimeout(()=>reject(new Error("TIMEOUT")),5000))])}catch{s.error="UNLINK_ON_PHONE"}}try{socket.end(undefined)}catch{}}s.qr=null;s.code=null;s.groups.clear();s.selected.clear()}
 async start(a:Actor,input:{consent:boolean;resume?:boolean;phone?:string;connectionId?:string}){this.admin(a);requireThat(this.enabled(),"LAB_DISABLED",403);requireThat(input.consent,"CONSENT_REQUIRED",403);
 if(input.phone!==undefined){const phone=BrazilPhone.safeParse(input.phone);requireThat(phone.success,"INVALID_BRAZIL_PHONE",400);input={...input,phone:phone.data};}
 const map=this.ownerMap(a.id)??new Map<string,Session>();this.sessions.set(a.id,map);
 let cid=input.connectionId,storeKey:string|undefined;
 if(input.resume){
  const saved=await this.store.list(a.id);
  if(!cid)cid=this.pick(a.id)?.id??saved[0];
  requireThat(cid,"NO_SAVED_SESSION",404);
  const previous=map.get(cid);requireThat(!previous||!["WAITING","CONNECTED","RECONNECTING"].includes(previous.status),"SESSION_ALREADY_ACTIVE");
  storeKey=previous?.storeKey??(saved.includes(cid)?cid:saved.includes("legacy")?"legacy":cid);
  if(previous)await this.stop(previous);
  await this.store.setResumeEnabled(a.id,storeKey,true);
 }else{
  requireThat(this.totalSessions()<32,"SESSION_CAPACITY_REACHED",429);
  requireThat(map.size<10,"SESSION_CAPACITY_REACHED",429);
  const saved=await this.store.list(a.id);
  cid=id();
  storeKey=this.store.legacyFirst&&!map.size&&!saved.includes("legacy")?"legacy":cid;
 }
 const s:Session={id:cid,storeKey,owner:a.id,status:"WAITING",qr:null,code:null,error:null,expiresAt:Date.now()+180000,attempts:0,selected:new Map(),groups:new Map(),phone:input.phone,codeRequested:false,resuming:!!input.resume};
 map.set(cid,s);
 try{s.auth=await this.store.auth(a.id,!!input.resume,storeKey);if(!this.current(s)){await s.auth.close();return this.view()}await this.open(s);if(s.status==="WAITING")s.timer=setTimeout(()=>{if(this.current(s)&&s.status==="WAITING"){if(s.resuming){const socket=s.socket;s.socket=undefined;try{socket?.end(new Error("RESUME_OPEN_TIMEOUT"))}catch{}this.scheduleReconnect(s);}else{s.status="FAILED";s.error="PAIR_TIMEOUT";void this.stop(s)}}},s.resuming?this.reconnectOpenTimeoutMs:180000);return this.view(s)}catch{if(this.current(s)){if(s.resuming&&s.auth)this.scheduleReconnect(s);else{s.status="FAILED";s.error="CONNECT_FAILED";await this.stop(s)}}return this.view(s)}
 }
 private canOpen(s:Session){return this.current(s)&&!["FAILED","DISCONNECTED","PAUSED"].includes(s.status)}
 private async open(s:Session){await s.auth!.flush();if(!this.canOpen(s))return;const socket=await this.factory(s.auth!.auth);if(!this.canOpen(s)){try{socket.end(undefined)}catch{}return}s.socket=socket;
 const sessionIdentity=()=>{const jid=this.selfJid(s);return jid?hash(jid):null};
 const albums=new MediaAlbumBuffer(items=>{if(!this.current(s)||s.socket!==socket||s.status!=="CONNECTED")return;const actor:Actor={id:s.owner,role:"ADMIN",name:"Administrador"},identity=sessionIdentity();if(!identity)return;if(this.onSelfMediaBatch)void this.onSelfMediaBatch(actor,identity,items).catch(()=>{});else for(const m of items)void this.onSelfMedia?.(actor,identity,m.event,m.kind,m.load).catch(()=>{});});
 socket.ev.on("messages.upsert",event=>{
   if(!this.current(s)||s.socket!==socket)return;
   if(event.messages.some(m=>m.key.fromMe))logger.warn({connectionId:s.id,status:s.status,eventType:event.type,ownCount:event.messages.filter(m=>m.key.fromMe).length},"WhatsApp outgoing event observed");
   if(s.status!=="CONNECTED"||event.requestId!=null)return;
   const actor:Actor={id:s.owner,role:"ADMIN",name:"Administrador"};
   const identity=sessionIdentity();if(!identity)return;
   const aliases=selfAddresses(this.selfJid(s),socket.user?.lid,socket.user?.phoneNumber);
   for(const m of event.messages){
     const peer=officialInboundPeer({...m.key,timestamp:m.messageTimestamp},aliases,Date.now(),event.type,event.requestId);
     if(peer&&this.onOfficialMessage){
       const text=m.message?.conversation??m.message?.extendedTextMessage?.text??m.message?.imageMessage?.caption??m.message?.videoMessage?.caption??nativeResponse(m.message??undefined);
       const input=typeof text==="string"?text:m.message?.imageMessage||m.message?.videoMessage||m.message?.audioMessage?"[Mídia recebida]":null;
       if(input&&m.key.id)void (async()=>{
        if(!await this.officialSocket(s,socket,actor))return;
        // The reply target is captured from this authenticated inbound event,
        // never supplied by an LLM or an external request.
        const alternate=directAddress(m.key.remoteJidAlt)??undefined;
        const customer=await this.customerForPeer(socket,peer,alternate);
        let verifiedPhone=verifiedBrazilPhone(peer)??verifiedBrazilPhone(alternate);
        if(!verifiedPhone&&peer.endsWith("@lid"))try{const pn=await Promise.race([socket.signalRepository?.lidMapping?.getPNForLID(peer),new Promise<null>(r=>setTimeout(()=>r(null),1800))]);verifiedPhone=verifiedBrazilPhone(pn??undefined);}catch{}
        if(customer){
         let peers=this.officialPeers.get(socket);if(!peers){peers=new Map();this.officialPeers.set(socket,peers);}
         const scope=customer.actor.id+":"+customer.identity;peers.delete(scope);peers.set(scope,{peer,alternate});
         if(peers.size>128)peers.delete(peers.keys().next().value!);
        }
        logger.warn({connectionId:s.id,linked:!!customer},"MarkBot official inbound accepted");
        const reply=async(message:string|AnyMessageContent)=>{
         requireThat(await this.officialSocket(s,socket,actor),"OFFICIAL_CHAT_NOT_CONNECTED");
         const messageId=generateMessageIDV2(socket.user?.id);this.rememberOutgoing(messageId);
         const sent=await socket.sendMessage(peer,typeof message==="string"?{text:message,linkPreview:null}:message,{messageId});
         requireThat(sent?.key.id,"OFFICIAL_CHAT_SEND_UNCERTAIN");logger.warn({connectionId:s.id},"MarkBot official reply submitted");return sent.key.id;
        };
        const preview:OfficialPreview=async(kind,text,link,assets,label,options)=>{
         requireThat(await this.officialSocket(s,socket,actor),"OFFICIAL_CHAT_NOT_CONNECTED");
         const body=(label?"*"+label+"*\n":"")+text;
         let content:proto.IMessage|undefined;
         if(kind==="BUTTONS"||kind==="LIST"){
          const choices=(options?.actions??previewActions(kind)).map((label,n)=>({label,id:"MB_PREVIEW_"+(n+1)}));
          content=kind==="BUTTONS"?nativeButtons(body,choices):nativeList(body,choices);
         }else if(kind==="CTA"){
          content=options?.mixedButtons?.length?nativeMixed(body,options.mixedButtons):options?.ctaCopyCode?nativeCopy(body,options.ctaCopyCode,options.ctaLabel??"Copiar código"):link?nativeUrl(body,link,options?.ctaLabel):undefined;
          if(content&&assets[0]){
           const asset=assets[0],media=await prepareWAMessageMedia(asset.kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime}:{video:asset.bytes,mimetype:asset.mime},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});
           content.interactiveMessage!.header={hasMediaAttachment:true,imageMessage:media.imageMessage,videoMessage:media.videoMessage};
          }
         }else if(kind==="IMAGE"||kind==="VIDEO"){
          const asset=assets.find(x=>x.kind===kind);if(asset)return reply(kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime,caption:body}:{video:asset.bytes,mimetype:asset.mime,caption:body});
         }else if(kind==="CAROUSEL"&&assets.length>=2){
          const cards=[];for(const [n,asset] of assets.entries()){
           const media=await prepareWAMessageMedia(asset.kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime}:{video:asset.bytes,mimetype:asset.mime},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});
           cards.push({header:{imageMessage:media.imageMessage,videoMessage:media.videoMessage},body:options?.cardTexts?.[n]??text.slice(0,160),url:options?.cardLinks?.[n]??link!,label:options?.cardLabels?.[n]});
          }
          content=nativeCarousel(body,cards);
         }
         if(!content)return reply(body);
         requireThat(await this.officialSocket(s,socket,actor),"OFFICIAL_CHAT_NOT_CONNECTED");
         const msg=generateWAMessageFromContent(peer,content,{userJid:socket.user?.id??peer});requireThat(msg.key.id&&msg.message,"RICH_PREPARATION_FAILED");this.rememberOutgoing(msg.key.id);
         const nodes=nativeRelayNodes(content);await socket.relayMessage(peer,msg.message,{messageId:msg.key.id,...(nodes.length?{additionalNodes:nodes}:{})});return msg.key.id;
        };
        await this.onOfficialMessage?.({owner:actor,peer,eventId:m.key.id!,text:input,quoted:m.message?.extendedTextMessage?.contextInfo?.stanzaId??undefined,verifiedPhone:verifiedPhone??undefined,customer,reply,preview});
       })().catch(error=>logger.warn({connectionId:s.id,error:error instanceof Error?error.name:"UNKNOWN"},"MarkBot official conversation failed"));
       continue;
     }
     if(this.officialConversationChannel)continue;
     if(!m.key.id||!isFreshSelfMessage({...m.key,timestamp:m.messageTimestamp},aliases,Date.now(),this.outgoing)){
       if(m.key.fromMe&&isSelfAddress(aliases,m.key.remoteJid,m.key.remoteJidAlt))logger.warn({connectionId:s.id,echo:!!m.key.id&&this.outgoing.has(m.key.id),fresh:Math.abs(Date.now()-Number(m.messageTimestamp)*1000)<=120000},"WhatsApp self-chat event filtered");
       continue;
     }
     const plain=m.message?.conversation??m.message?.extendedTextMessage?.text;
     if(!allowSelfUpsert(event.type,plain,event.requestId))continue;
     logger.warn({connectionId:s.id},"MarkBot self-chat message accepted");
     const reaction=m.message?.reactionMessage;
     if(reaction?.key?.id&&reaction.key.fromMe&&aliases.has(jidNormalizedUser(reaction.key.remoteJid??undefined))&&reaction.text&&this.onSelfReaction){void this.onSelfReaction(actor,identity,m.key.id,reaction.key.id,reaction.text).catch(()=>{});continue;}
     const album=m.message?.albumMessage;if(album&&(this.onSelfMediaBatch||this.onSelfMedia)){albums.header(m.key.id,Number(album.expectedImageCount??0)+Number(album.expectedVideoCount??0));continue;}
     const image=m.message?.imageMessage,video=m.message?.videoMessage,asset=image??video;
     if(asset&&(this.onSelfMediaBatch||this.onSelfMedia)){const kind=image?"IMAGE":"VIDEO",mime=asset.mimetype??"",size=Number(asset.fileLength);
       if(!["image/jpeg","image/png","video/mp4"].includes(mime)||!Number.isFinite(size)||size<=0||size>16*1024*1024)continue;
       const assoc=m.message?.messageContextInfo?.messageAssociation;const parent=assoc?.associationType===1&&assoc.parentMessageKey?.fromMe!==false&&(!assoc.parentMessageKey?.remoteJid||aliases.has(jidNormalizedUser(assoc.parentMessageKey.remoteJid)))?assoc.parentMessageKey?.id??undefined:undefined;
       albums.add({event:m.key.id,kind,caption:asset.caption??undefined,index:parent?assoc?.messageIndex??undefined:undefined,load:async()=>{requireThat(this.current(s)&&s.socket===socket&&sessionIdentity()===identity,"NOT_CONNECTED");const stream=await downloadMediaMessage(m,"stream",{});const chunks:Buffer[]=[];let received=0;try{for await(const chunk of stream){const b=Buffer.from(chunk);received+=b.length;requireThat(received<=16*1024*1024,"MEDIA_SIZE");chunks.push(b)}}finally{stream.destroy()}return new File([new Uint8Array(Buffer.concat(chunks))],"creative",{type:mime})}},parent);continue;
     }
     const command=m.message?.conversation??m.message?.extendedTextMessage?.text??nativeResponse(m.message??undefined);
     if(typeof command!=="string")continue;
     albums.flushPending();
     if(/^MARKBOT\s+(AJUDA|APROVAR\s+[0-9a-f-]{36}|RECUSAR\s+[0-9a-f-]{36}|ALTERAR\s+[0-9a-f-]{36})$/i.test(command.trim())){
       if(this.onSelfCommand)void this.onSelfCommand(actor,identity,m.key.id,command).catch(()=>logger.warn({connectionId:s.id,eventId:m.key.id},"MarkBot self command failed"));
     }else if(this.onSelfAI&&!command.startsWith("🤖 MarkBot")&&!/^MarkBot ·/i.test(command)){
       const quoted=m.message?.extendedTextMessage?.contextInfo?.stanzaId??undefined;
       void this.onSelfAI(actor,identity,m.key.id,command,quoted).catch(()=>logger.warn({connectionId:s.id,eventId:m.key.id},"MarkBot self assistant failed"));
     }
   }
 });
 socket.ev.on("messages.update",updates=>{
  if(!this.current(s)||s.socket!==socket||s.status!=="CONNECTED")return;
  const actor:Actor={id:s.owner,role:"ADMIN",name:"Administrador"},identity=sessionIdentity();if(!identity)return;
  const aliases=new Set([this.selfJid(s),jidNormalizedUser(socket.user?.lid),jidNormalizedUser(socket.user?.phoneNumber)].filter(Boolean));
  for(const {key,update} of updates)if(key.fromMe&&key.id&&typeof update.status==="number"){if(aliases.has(jidNormalizedUser(key.remoteJid??undefined))&&this.onSelfReceipt)void this.onSelfReceipt(actor,identity,key.id,update.status).catch(()=>{});else if(key.remoteJid&&[...s.selected.values()].some(d=>d.id===key.remoteJid)&&this.onLabReceipt)void this.onLabReceipt(actor,identity,key.id,update.status).catch(()=>{});}
 });
 socket.ev.on("messages.reaction",updates=>{
  if(this.officialConversationChannel)return;
  if(!this.current(s)||s.socket!==socket||s.status!=="CONNECTED"||!this.onSelfReaction)return;
  const actor:Actor={id:s.owner,role:"ADMIN",name:"Administrador"},identity=sessionIdentity();if(!identity)return;
  const aliases=new Set([this.selfJid(s),jidNormalizedUser(socket.user?.lid),jidNormalizedUser(socket.user?.phoneNumber)].filter(Boolean));
  for(const {key,reaction} of updates){
   const event=reaction.key,ts=Number(reaction.senderTimestampMs);
   if(!key.fromMe||!key.id||!event?.fromMe||!event.id||!reaction.text||!Number.isFinite(ts)||Math.abs(Date.now()-ts)>120000||!aliases.has(jidNormalizedUser(key.remoteJid??undefined))||!aliases.has(jidNormalizedUser(event.remoteJid??undefined)))continue;
   void this.onSelfReaction(actor,identity,event.id,key.id,reaction.text).catch(()=>{});
  }
 });
 socket.ev.on("group-participants.update",()=>{if(this.current(s)&&s.socket===socket)s.loadedAt=undefined});
 socket.ev.on("groups.update",()=>{if(this.current(s)&&s.socket===socket)s.loadedAt=undefined});
 socket.ev.on("creds.update",data=>{if(this.current(s)&&s.socket===socket)void s.auth!.update(data).catch(()=>{if(!this.current(s)||s.socket!==socket)return;s.status="FAILED";s.error="CREDENTIAL_STORE_FAILED";void this.stop(s)})});
 socket.ev.on("messaging-history.status",event=>{if(this.current(s)&&s.socket===socket)logger.warn({connectionId:s.id,syncType:event.syncType,state:event.status,explicit:event.explicit},"WhatsApp history sync state")});
 socket.ev.on("connection.update",u=>{if(u.connection==="close")albums.clear();if(this.current(s)&&s.socket===socket)void this.update(s,socket,u).catch(error=>{if(!this.current(s)||s.socket!==socket)return;logger.warn({connectionId:s.id,error:String(error)},"WhatsApp connection update failed");if(s.status==="CONNECTED"||s.status==="RECONNECTING")this.scheduleReconnect(s);else{s.status="FAILED";s.error="CONNECTION_FAILED";void this.stop(s)}})});
 }
 private async update(s:Session,socket:WASocket,u:Partial<ConnectionState>){
 if(u.connection)logger.warn({connectionId:s.id,state:u.connection,previous:s.status},"WhatsApp connection state changed");
 if(u.receivedPendingNotifications)logger.warn({connectionId:s.id},"WhatsApp pending notifications received");
 if(u.isNewLogin&&s.status==="WAITING"&&!s.resuming){s.pairingRestart=true;s.qr=null;s.code=null;}
 if(u.connection==="open")this.stopTimer(s);
 if(u.qr&&s.status==="WAITING"){s.qr=u.qr;if(s.phone&&!s.codeRequested){s.codeRequested=true;s.code=await socket.requestPairingCode(s.phone);s.qr=null}}
 if(u.connection==="open"){const jid=this.selfJid(s);requireThat(jid,"ACCOUNT_IDENTITY_UNAVAILABLE");if(this.allSessions().some(other=>other!==s&&other.status==="CONNECTED"&&this.selfJid(other)===jid)){s.status="FAILED";s.error="ACCOUNT_ALREADY_LINKED";await this.stop(s);return}await s.auth!.activate();const identity=hash(jid);s.lastIdentity=identity;const selected=await this.destinations.load(s.owner,identity);if(!this.current(s)||s.socket!==socket)return;s.selected=selected;if(!s.resuming&&!s.pairedConsentRecorded&&this.onPaired){try{const phone=await this.verifiedSocketPhone(s,socket);await this.onPaired(this.actorFor(s),identity,phone??undefined);s.pairedConsentRecorded=true;}catch{logger.warn({connectionId:s.id},"Pairing consent persistence failed");}}if(!this.current(s)||s.socket!==socket)return;s.status="CONNECTED";s.pairingRestart=false;s.qr=null;s.code=null;s.error=null;s.attempts=0;s.loadedAt=undefined;this.stopTimer(s);logger.warn({connectionId:s.id,status:s.status},"WhatsApp connection ready for MarkBot");if(this.onVerifiedConnected){try{const phone=await this.verifiedSocketPhone(s,socket);if(phone)await this.onVerifiedConnected(this.actorFor(s),phone);}catch{logger.warn({connectionId:s.id},"Verified customer account association deferred");}}}
 if(u.connection==="close"){
 s.socket=undefined;s.qr=null;s.code=null;s.groups.clear();s.selected.clear();const code=(u.lastDisconnect?.error as {output?:{statusCode?:number}}|undefined)?.output?.statusCode;s.lastDisconnectCode=code;s.lastDisconnectAt=Date.now();
 if(code===405)cachedWebVersion=undefined;
 if(code===DisconnectReason.loggedOut){s.status="DISCONNECTED";s.error="LOGGED_OUT";this.ownerMap(s.owner)?.delete(s.id);await this.stop(s);await this.store.remove(s.owner,s.storeKey??s.id);await this.destinations.clear(s.owner,s.lastIdentity);return}
 if(code===DisconnectReason.connectionReplaced){s.status="FAILED";s.error="SESSION_REPLACED";await this.stop(s);return}
 if(code===DisconnectReason.forbidden||code===DisconnectReason.badSession||code===DisconnectReason.multideviceMismatch){s.status="FAILED";s.error="CONNECTION_RESTRICTED_OR_INVALID";await this.stop(s);return}
 // A first-time pairing deliberately closes with 515 after creds.update.
 // Retain this exact in-memory auth state; do not generate another QR or close the store.
 if(s.status==="WAITING"&&code===DisconnectReason.restartRequired&&s.auth?.auth.creds.me?.id){s.pairingRestart=true;logger.warn({connectionId:s.id},"WhatsApp pairing accepted; restarting with paired credentials");}
 if(s.status==="CONNECTED"||s.status==="RECONNECTING"||s.resuming||s.pairingRestart){
  s.error=code===DisconnectReason.restartRequired?"RESTART_REQUIRED":"CONNECTION_INTERRUPTED";
  this.scheduleReconnect(s,code===DisconnectReason.restartRequired);return;
 }
 s.status="FAILED";s.error="CONNECTION_CLOSED";await this.stop(s)
 }
 }
 async qrImage(a:Actor,connectionId?:string){this.admin(a);const s=this.pick(a.id,connectionId,true);requireThat(s?.status==="WAITING"&&s.qr&&Date.now()<s.expiresAt,"QR_NOT_AVAILABLE",404);return new Response(new Uint8Array(await QRCode.toBuffer(s.qr,{width:280,margin:2})),{headers:{"Content-Type":"image/png","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}})}
 private async refreshGroups(a:Actor,s:Session,socket:WASocket,identity:string){const list=Object.values(await socket.groupFetchAllParticipating()).map(g=>groupDestination(g,socket.user)).filter((g):g is Destination=>!!g);requireThat(this.current(s)&&s.socket===socket&&s.status==="CONNECTED","NOT_CONNECTED");const next=new Map<string,Destination>();for(const g of list)next.set(destinationKey(a.id,identity,g.id),g);
 for(const [key,g] of s.selected){if(g.kind==="CHANNEL"){next.set(key,g);continue;}if(!next.has(key)){await this.destinations.remove(a.id,identity,key);s.selected.delete(key);}}
 requireThat(this.current(s)&&s.socket===socket&&s.status==="CONNECTED","NOT_CONNECTED");s.groups=next;s.loadedAt=Date.now();}
 private groupSnapshot(s:Session){return [...s.groups.entries()].map(([key,g])=>({key,name:g.name,members:g.members,kind:g.kind,selected:s.selected.has(key),publishable:g.kind!=="COMMUNITY"}))}
 cachedGroups(a:Actor,connectionId?:string){this.admin(a);const s=this.pick(a.id,connectionId);return s?.status==="CONNECTED"?this.groupSnapshot(s):[]}
 async groupAvatar(a:Actor,key:string,connectionId?:string){
  this.admin(a);const s=this.pick(a.id,connectionId);
  requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED",404);
  const socket=s.socket,g=s.groups.get(key);
  requireThat(g,"GROUP_NOT_AVAILABLE",404);
  let cache=this.groupAvatars.get(s);if(!cache){cache=new Map();this.groupAvatars.set(s,cache);}
  let entry=cache.get(key);
  if(!entry||entry.until<=Date.now()){
   if(cache.size>=32&&!cache.has(key))cache.delete(cache.keys().next().value!);
   const promise=(async()=>{try{const source=await socket.profilePictureUrl(g.id,"preview",2500);return source?await this.avatarFetch(source):null;}catch{return null;}})();
   entry={until:Date.now()+300000,promise};cache.set(key,entry);
   const record=entry;void promise.then(image=>{if(!image)record.until=Date.now()+60000;});
  }
  const image=await entry.promise;
  requireThat(this.current(s)&&s.socket===socket&&s.status==="CONNECTED"&&s.groups.get(key)?.id===g.id&&image,"AVATAR_NOT_AVAILABLE",404);
  return new Response(new Uint8Array(image.bytes),{headers:{"Content-Type":image.mime,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
 }
 async groups(a:Actor,connectionId?:string){this.admin(a);const s=this.pick(a.id,connectionId);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");const socket=s.socket,identity=hash(this.selfJid(s)!);
 if(!s.loadedAt||Date.now()-s.loadedAt>60000){
  const previous=this.groupFailures.get(s);if(previous?.socket===socket&&Date.now()<previous.until)throw previous.error;
  let pending=this.groupRequests.get(s);
  if(!pending){pending=this.refreshGroups(a,s,socket,identity).then(()=>{this.groupFailures.delete(s)}).catch(error=>{this.groupFailures.set(s,{socket,until:Date.now()+30000,error});throw error}).finally(()=>{this.groupRequests.delete(s)});this.groupRequests.set(s,pending)}
  await pending;
 }
 requireThat(this.current(s)&&s.socket===socket&&s.status==="CONNECTED","NOT_CONNECTED");return this.groupSnapshot(s);
 }
 private findSessionForGroup(owner:string,key:string){const map=this.ownerMap(owner);if(!map)return undefined;for(const s of map.values())if(s.status==="CONNECTED"&&(s.groups.has(key)||s.selected.has(key)))return s;return this.pick(owner);}
 async select(a:Actor,key:string){const {name,members,kind}=await this.selectVerified(a,key);return {key,name,members,kind,mode:"LAB_ONLY"}}
 async selectVerified(a:Actor,key:string){this.admin(a);const s=this.findSessionForGroup(a.id,key);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");const g=s.groups.get(key);requireThat(g,"GROUP_NOT_AVAILABLE",404);const socket=s.socket,identity=hash(this.selfJid(s)!);requireThat(g.kind!=="COMMUNITY","SELECT_COMMUNITY_SUBGROUP");const fresh=g.kind==="CHANNEL"?await this.channelMetadata(socket,"jid",g.id):groupDestination(await socket.groupMetadata(g.id),socket.user);requireThat(fresh,"ADMIN_PERMISSION_REQUIRED",403);requireThat(this.current(s)&&s.socket===socket&&s.status==="CONNECTED","NOT_CONNECTED");await this.destinations.select(a.id,identity,key,fresh);s.selected.set(key,fresh);return fresh}
 private async channelMetadata(socket:WASocket,type:"jid"|"invite",key:string):Promise<Destination|null>{const g=await socket.newsletterMetadata(type,key);if(!g||!g.id.endsWith("@newsletter"))return null;const raw=g as unknown as {viewer_metadata?:{role?:string},thread_metadata?:{name?:{text?:string},subscribers_count?:string}};const role=raw.viewer_metadata?.role;if(role!=="ADMIN"&&role!=="OWNER")return null;const members=Number(g.subscribers??raw.thread_metadata?.subscribers_count??0);return {id:g.id,name:g.name??raw.thread_metadata?.name?.text??"Canal",members:Number.isSafeInteger(members)&&members>=0?members:0,kind:"CHANNEL"}}
 async discoverChannel(a:Actor,invite:string,connectionId?:string){this.admin(a);const s=this.pick(a.id,connectionId);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");const socket=s.socket;const g=await this.channelMetadata(socket,"invite",invite);requireThat(g,"CHANNEL_ADMIN_UNVERIFIED",403);requireThat(this.current(s)&&s.socket===socket,"NOT_CONNECTED");const key=destinationKey(a.id,hash(this.selfJid(s)!),g.id);s.groups.set(key,g);return {key,name:g.name,members:g.members,kind:g.kind,selected:s.selected.has(key)}}
 async selectedDestination(a:Actor,key:string){this.admin(a);const s=this.findSessionForGroup(a.id,key);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");const g=s.selected.get(key),socket=s.socket;requireThat(g,"DESTINATION_NOT_SELECTED",403);const fresh=g.kind==="CHANNEL"?await this.channelMetadata(socket,"jid",g.id):groupDestination(await socket.groupMetadata(g.id),socket.user);requireThat(fresh&&fresh.kind!=="COMMUNITY"&&this.current(s)&&s.socket===socket&&s.selected.has(key),"ADMIN_PERMISSION_REQUIRED",403);return fresh}
 newMessageId(a:Actor,connectionId?:string){const s=this.pick(a.id,connectionId);this.admin(a);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");return generateMessageIDV2(s.socket.user?.id)}
 async sendSelectedTest(a:Actor,identity:string,key:string,messageId:string){requireThat(this.enabled(),"LAB_DISABLED",403);const s=this.byIdentity(a.id,identity),socket=s?.socket,g=await this.selectedDestination(a,key);requireThat(s&&socket&&this.current(s)&&s.socket===socket&&s.selected.has(key),"NOT_CONNECTED");const sent=await socket.sendMessage(g.id,{text:"MarkBot · mensagem de laboratório autorizada pelo administrador. Não é uma campanha comercial.",linkPreview:null},{messageId,useCachedGroupMetadata:false});requireThat(sent?.key.id===messageId,"LAB_SEND_UNCERTAIN");return messageId}
 async deselect(a:Actor,key:string){this.admin(a);const s=this.findSessionForGroup(a.id,key),identity=s?.status==="CONNECTED"?hash(this.selfJid(s)!):null;requireThat(s&&identity,"NOT_CONNECTED");await this.destinations.remove(a.id,identity,key);s.selected.delete(key);return this.status(a,s.id)}
 async pause(a:Actor,connectionId?:string){this.admin(a);const s=this.pick(a.id,connectionId);requireThat(s,"NOT_CONNECTED",404);requireThat(!await this.protectedOfficial(a.id,s.storeKey??s.id,s),"OFFICIAL_SESSION_PROTECTED",403);await this.store.setResumeEnabled(a.id,s.storeKey??s.id,false);s.status="PAUSED";await this.stop(s);return this.view(s)}
 async disconnect(a:Actor,connectionId?:string){this.admin(a);
  if(connectionId==="all"){
   for(const s of this.ownerMap(a.id)?.values()??[])requireThat(!await this.protectedOfficial(a.id,s.storeKey??s.id,s),"OFFICIAL_SESSION_PROTECTED",403);
   for(const cid of await this.store.list(a.id))requireThat(!await this.protectedOfficial(a.id,cid),"OFFICIAL_SESSION_PROTECTED",403);
   const map=this.ownerMap(a.id);if(map){for(const s of [...map.values()]){map.delete(s.id);await this.stop(s,true);await this.store.remove(a.id,s.id);}this.sessions.delete(a.id);}
   for(const cid of await this.store.list(a.id))await this.store.remove(a.id,cid);
   await this.destinations.clear(a.id);
   return {...this.view(),error:null,notice:"Confira os dispositivos vinculados no WhatsApp."};
  }
  const map=this.ownerMap(a.id);
  const s=this.pick(a.id,connectionId);
  const cid=connectionId??s?.id;
  if(s||cid)requireThat(!await this.protectedOfficial(a.id,s?.storeKey??cid!,s),"OFFICIAL_SESSION_PROTECTED",403);
  else for(const saved of await this.store.list(a.id))requireThat(!await this.protectedOfficial(a.id,saved),"OFFICIAL_SESSION_PROTECTED",403);
  if(s){map?.delete(s.id);if(!map?.size)this.sessions.delete(a.id);await this.stop(s,true);}
  const sk=s?.storeKey??cid;
  if(sk)await this.store.remove(a.id,sk);
  else for(const idSaved of await this.store.list(a.id))await this.store.remove(a.id,idSaved);
  await this.destinations.clear(a.id,s?.lastIdentity);
  return {...this.view(),error:s?.error??null,notice:"Confira os dispositivos vinculados no WhatsApp."}
 }
 async cancel(a:Actor,connectionId?:string){this.admin(a);const s=this.pick(a.id,connectionId,true);requireThat(s?.status==="WAITING"||s?.status==="FAILED"||(s?.status==="RECONNECTING"&&s.pairingRestart),"NO_PENDING_LINK");if(!s.lastIdentity&&!s.resuming){this.ownerMap(a.id)?.delete(s.id);await this.stop(s);return this.view();}return this.disconnect(a,s.id)}
 async close(){for(const s of this.allSessions()){this.ownerMap(s.owner)?.delete(s.id);await this.stop(s)}this.sessions.clear()}
}

