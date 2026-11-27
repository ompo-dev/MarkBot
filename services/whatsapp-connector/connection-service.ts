import makeWASocket,{DisconnectReason,jidNormalizedUser,generateWAMessageFromContent,generateMessageIDV2,downloadMediaMessage,prepareWAMessageMedia,type proto,type WASocket,type AuthenticationState,type ConnectionState,type AnyMessageContent} from "baileys";
import pino from "pino";
import QRCode from "qrcode";
import {id,hash,requireThat} from "../../packages/domain";
import type {Actor} from "../../packages/campaigns/market";
import {SessionStore} from "./session-store";
import {DestinationStore,groupDestination,destinationKey,type Destination} from "./destinations";
import {labRich,nativeResponse,nativeRelayNodes,textFallback,nativeButtons,nativeList,nativeUrl,nativeCarousel,nativeCopy,png,type RichKind,type RichVariant} from "./rich";
import {formats,previewActions,type AdFormat} from "./ad-formats";
import {demoVideo} from "./demo-video";
import {MediaAlbumBuffer,type MediaItem} from "./media-album";
type Status="IDLE"|"WAITING"|"CONNECTED"|"RECONNECTING"|"DISCONNECTED"|"FAILED"|"PAUSED";
type Session={id:string;owner:string;status:Status;qr:string|null;code:string|null;error:string|null;expiresAt:number;socket?:WASocket;timer?:ReturnType<typeof setTimeout>;auth?:Awaited<ReturnType<SessionStore["auth"]>>;attempts:number;selected:Map<string,Destination>;groups:Map<string,Destination>;phone?:string;codeRequested:boolean;loadedAt?:number};
type Factory=(auth:AuthenticationState)=>WASocket;
const defaultFactory:Factory=auth=>makeWASocket({auth,logger:pino({level:"silent"}),syncFullHistory:false,shouldSyncHistoryMessage:()=>false,getMessage:async()=>undefined,markOnlineOnConnect:false,generateHighQualityLinkPreview:false});
export class ConnectionService {
 private sessions=new Map<string,Session>();
 private outgoing=new Set<string>();
 private rememberOutgoing(id:string){this.outgoing.add(id);if(this.outgoing.size>4096)this.outgoing.delete(this.outgoing.values().next().value!);}
 onSelfCommand?: (actor:Actor,identity:string,eventId:string,command:string)=>Promise<void>;
 onSelfAI?: (actor:Actor,identity:string,eventId:string,command:string,quoted?:string)=>Promise<void>;
 onSelfMedia?: (actor:Actor,identity:string,eventId:string,kind:"IMAGE"|"VIDEO",load:()=>Promise<File>)=>Promise<void>;
 onSelfMediaBatch?: (actor:Actor,identity:string,items:MediaItem[])=>Promise<void>;
 onSelfReaction?: (actor:Actor,identity:string,eventId:string,target:string,reaction:string)=>Promise<void>;
 onSelfReceipt?: (actor:Actor,identity:string,transportId:string,status:number)=>Promise<void>;
 onLabReceipt?: (actor:Actor,identity:string,transportId:string,status:number)=>Promise<void>;
 private selfJid(s?:Session){const jid=jidNormalizedUser(s?.socket?.user?.id);return /@(s\.whatsapp\.net|lid)$/.test(jid)?jid:null}
 selfIdentity(a:Actor){this.admin(a);const s=this.sessions.get(a.id);const jid=s?.status==="CONNECTED"?this.selfJid(s):null;return jid?hash(jid):null}
 connectedAdmins():Actor[]{return [...this.sessions.values()].filter(s=>s.status==="CONNECTED"&&this.selfJid(s)).map(s=>({id:s.owner,role:"ADMIN",name:"Administrador"}))}
 async sendSelf(a:Actor,identity:string,message:string|AnyMessageContent){this.admin(a);const s=this.sessions.get(a.id);requireThat(s?.status==="CONNECTED"&&s.socket&&this.selfIdentity(a)===identity,"SELF_CHAT_NOT_CONNECTED");const jid=this.selfJid(s);requireThat(jid,"SELF_CHAT_NOT_AVAILABLE");const messageId=generateMessageIDV2(s.socket.user?.id);this.rememberOutgoing(messageId);const sent=await s.socket.sendMessage(jid,typeof message==="string"?{text:message,linkPreview:null}:message,{messageId});requireThat(sent?.key.id,"SELF_CHAT_SEND_UNCERTAIN");this.rememberOutgoing(sent.key.id);return sent.key.id}
 async sendRichSelf(a:Actor,identity:string,content:proto.IMessage){this.admin(a);const s=this.sessions.get(a.id);requireThat(this.enabled()&&s?.status==="CONNECTED"&&s.socket&&this.selfIdentity(a)===identity,"SELF_CHAT_NOT_CONNECTED");const socket=s.socket,jid=this.selfJid(s)!;const message=generateWAMessageFromContent(jid,content,{userJid:jid});requireThat(message.key.id&&message.message,"RICH_PREPARATION_FAILED");this.rememberOutgoing(message.key.id);const additionalNodes=nativeRelayNodes(content);await socket.relayMessage(jid,message.message,{messageId:message.key.id,...(additionalNodes.length?{additionalNodes}:{})});return message.key.id}
 async sendCopyImageSelf(a:Actor,identity:string,image:Buffer,text:string,code:string,label="Copiar Pix",allowed:()=>Promise<boolean>=async()=>true){
  this.admin(a);const s=this.sessions.get(a.id),socket=s?.socket;requireThat(this.enabled()&&s?.status==="CONNECTED"&&socket&&this.selfIdentity(a)===identity&&await allowed(),"SELF_CHAT_NOT_CONNECTED");
  const media=await prepareWAMessageMedia({image,mimetype:"image/png"},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});
  requireThat(media.imageMessage,"MEDIA_PREPARATION_FAILED");
  requireThat(this.current(s)&&s.socket===socket&&this.selfIdentity(a)===identity&&await allowed(),"SELF_CHAT_NOT_CONNECTED");
  return this.sendRichSelf(a,identity,nativeCopy(text,code,label,media.imageMessage));
 }
 async testRichSelf(a:Actor,identity:string,kind:RichKind,variant:RichVariant="NATIVE"){const s=this.sessions.get(a.id);requireThat(s?.status==="CONNECTED"&&s.socket&&this.selfIdentity(a)===identity,"SELF_CHAT_NOT_CONNECTED");if(variant==="TEXT")return this.sendSelf(a,identity,textFallback(kind));const socket=s.socket,content=await labRich(kind,socket,variant);requireThat(this.current(s)&&s.socket===socket,"NOT_CONNECTED");return this.sendRichSelf(a,identity,content)}
 async previewCreative(a:Actor,identity:string,kind:AdFormat,text:string,link:string|undefined,assets:{kind:"IMAGE"|"VIDEO";bytes:Buffer;mime:string}[],label?:string,options?:{actions?:string[];cardTexts?:string[];cardLinks?:string[];cardLabels?:string[];ctaLabel?:string}){
  const s=this.sessions.get(a.id),socket=s?.socket;requireThat(s&&socket&&this.selfIdentity(a)===identity,"NOT_CONNECTED");
  const heading=label===""?"":"MarkBot · "+(label??"exemplo de anúncio (prévia)");
  const body=heading?heading+"\n"+text:text;
  if(kind==="TEXT")return this.sendSelf(a,identity,body);
  if(kind==="BUTTONS"||kind==="LIST"){
   const choices=(options?.actions??previewActions(kind)).map((label,i)=>({label,id:"MB_PREVIEW_"+(i+1)}));
   if(!choices.length)return this.sendSelf(a,identity,body);
   return this.sendRichSelf(a,identity,kind==="BUTTONS"?nativeButtons(body,choices):nativeList(body,choices));
  }
  if(kind==="CTA"&&link){
   const message=nativeUrl(body,link,options?.ctaLabel),asset=assets[0];
   if(asset){const m=await prepareWAMessageMedia(asset.kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime}:{video:asset.bytes,mimetype:asset.mime},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});requireThat(m.imageMessage||m.videoMessage,"MEDIA_PREPARATION_FAILED");message.interactiveMessage!.header={hasMediaAttachment:true,imageMessage:m.imageMessage,videoMessage:m.videoMessage};}
   requireThat(this.current(s)&&s.socket===socket,"NOT_CONNECTED");return this.sendRichSelf(a,identity,message);
  }
  if(kind==="IMAGE"||kind==="VIDEO"){const asset=assets.find(m=>m.kind===kind);if(asset)return this.sendSelf(a,identity,kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime,caption:body}:{video:asset.bytes,mimetype:asset.mime,caption:body});}
  if(kind==="CAROUSEL"&&(link||options?.cardLinks?.length===assets.length)&&assets.length>=2){const cards=[];for(const [n,asset] of assets.entries()){const m=await prepareWAMessageMedia(asset.kind==="IMAGE"?{image:asset.bytes,mimetype:asset.mime}:{video:asset.bytes,mimetype:asset.mime},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});requireThat(m.imageMessage||m.videoMessage,"MEDIA_PREPARATION_FAILED");cards.push({header:{imageMessage:m.imageMessage,videoMessage:m.videoMessage},body:options?.cardTexts?.[n]??text.slice(0,160),url:options?.cardLinks?.[n]??link!,label:options?.cardLabels?.[n]})}
   requireThat(this.current(s)&&s.socket===socket,"NOT_CONNECTED");return this.sendRichSelf(a,identity,nativeCarousel([heading,options?.cardTexts?.length&&options.cardTexts[0]!==text?text:""].filter(Boolean).join("\n"),cards));
  }
  return null;
 }
 async previewModels(a:Actor,identity:string,text:string,allowed:()=>Promise<boolean>){
  const sent:AdFormat[]=[],failed:AdFormat[]=[];
  const image={kind:"IMAGE" as const,bytes:png([22,138,87],true),mime:"image/png"};
  const second={kind:"IMAGE" as const,bytes:png([68,104,197],true),mime:"image/png"};
  for(const [n,f] of formats.entries()){
   if(!await allowed()||this.selfIdentity(a)!==identity)break;
   const assets=f.id==="IMAGE"?[image]:f.id==="VIDEO"?[{kind:"VIDEO" as const,bytes:demoVideo(),mime:"video/mp4"}]:f.id==="CAROUSEL"?[image,second]:[];
   const link=f.id==="CTA"||f.id==="CAROUSEL"?"https://example.com/":undefined;
   const label=(n+1)+"/7 · "+f.label+" (exemplo)";
   try{const result=await this.previewCreative(a,identity,f.id,text.slice(0,700),link,assets,label);if(result)sent.push(f.id);else failed.push(f.id)}catch{failed.push(f.id)}
  }
  return {sent,failed};
 }
 async previewDraft(a:Actor,identity:string,kind:AdFormat,text:string,link:string|undefined,assets:{kind:"IMAGE"|"VIDEO";bytes:Buffer;mime:string}[],options?:{actions?:string[];cardTexts?:string[];cardLinks?:string[];cardLabels?:string[];ctaLabel?:string}){
  const actual=await this.previewCreative(a,identity,kind,text,link,assets,"Prévia",options);
  if(actual)return {messageId:actual,illustrative:false};
  const image={kind:"IMAGE" as const,bytes:png([22,138,87],true),mime:"image/png"};
  const second={kind:"IMAGE" as const,bytes:png([68,104,197],true),mime:"image/png"};
  const sample=kind==="IMAGE"?[image]:kind==="VIDEO"?[{kind:"VIDEO" as const,bytes:demoVideo(),mime:"video/mp4"}]:kind==="CAROUSEL"?(assets.length>=2?assets:assets.length===1&&assets[0].kind==="IMAGE"?[assets[0],second]:assets.length===1&&assets[0].kind==="VIDEO"?[assets[0],{kind:"VIDEO" as const,bytes:demoVideo(),mime:"video/mp4"}]:[image,second]):[];
  const placeholderMedia=(kind==="IMAGE"||kind==="VIDEO")&&!assets.some(m=>m.kind===kind)||kind==="CAROUSEL"&&assets.length<2;
  const placeholderLink=(kind==="CTA"||kind==="CAROUSEL")&&!link;
  const messageId=await this.previewCreative(a,identity,kind,text,link??"https://example.com/",sample,"Prévia · "+(placeholderMedia&&placeholderLink?"mídia e link de exemplo":placeholderMedia?"mídia de exemplo":"link de exemplo"),options);
  return {messageId,illustrative:true};
 }
 constructor(private store=new SessionStore(),private factory:Factory=defaultFactory,private enabled=()=>process.env.MARKBOT_CONNECTOR_LAB==="true",private destinations=new DestinationStore()){}
 private admin(a:Actor){requireThat(a.role==="ADMIN","FORBIDDEN",403)}
 private current(s:Session){return this.sessions.get(s.owner)===s}
 private view(s?:Session){return s?{id:s.id,status:s.status,qrAvailable:!!s.qr,code:s.code,error:s.error,expiresAt:s.expiresAt,selected:[...s.selected.entries()].map(([key,g])=>({key,name:g.name,members:g.members,kind:g.kind})),mode:"LAB_ONLY"}:{id:null,status:"IDLE",qrAvailable:false,code:null,error:null,expiresAt:null,selected:[],mode:"LAB_ONLY"}}
 status(a:Actor){this.admin(a);return {...this.view(this.sessions.get(a.id)),enabled:this.enabled()}}
 async hasSaved(a:Actor){this.admin(a);return !!await this.store.load(a.id)}
 private stopTimer(s:Session){if(s.timer)clearTimeout(s.timer);s.timer=undefined}
 private async stop(s:Session,logout=false){this.stopTimer(s);const socket=s.socket;s.socket=undefined;await s.auth?.close();if(socket){if(logout){try{await Promise.race([socket.logout(),new Promise((_,reject)=>setTimeout(()=>reject(new Error("TIMEOUT")),5000))])}catch{s.error="UNLINK_ON_PHONE"}}try{socket.end(undefined)}catch{}}s.qr=null;s.code=null;s.groups.clear();s.selected.clear()}
 async start(a:Actor,input:{consent:boolean;resume?:boolean;phone?:string}){this.admin(a);requireThat(this.enabled(),"LAB_DISABLED",403);requireThat(input.consent,"CONSENT_REQUIRED",403);requireThat(this.sessions.has(a.id)||this.sessions.size<32,"SESSION_CAPACITY_REACHED",429);
 const previous=this.sessions.get(a.id);requireThat(!previous||!["WAITING","CONNECTED","RECONNECTING"].includes(previous.status),"SESSION_ALREADY_ACTIVE");
 if(previous)await this.stop(previous);if(!input.resume)requireThat(!await this.store.load(a.id),"DISCONNECT_SAVED_SESSION_FIRST");
 const s:Session={id:id(),owner:a.id,status:"WAITING",qr:null,code:null,error:null,expiresAt:Date.now()+180000,attempts:0,selected:new Map(),groups:new Map(),phone:input.phone,codeRequested:false};
 this.sessions.set(a.id,s);
 try{s.auth=await this.store.auth(a.id,!!input.resume);if(!this.current(s)){await s.auth.close();return this.view()}this.open(s);s.timer=setTimeout(()=>{if(this.current(s)&&s.status!=="CONNECTED"){s.status="FAILED";s.error="PAIR_TIMEOUT";void this.stop(s)}},180000);return this.view(s)}catch{if(this.current(s)){s.status="FAILED";s.error="CONNECT_FAILED";await this.stop(s)}return this.view(s)}
 }
 private open(s:Session){const socket=this.factory(s.auth!.auth);s.socket=socket;
 const albums=new MediaAlbumBuffer(items=>{if(!this.current(s)||s.socket!==socket||s.status!=="CONNECTED")return;const actor:Actor={id:s.owner,role:"ADMIN",name:"Administrador"},identity=this.selfIdentity(actor);if(!identity)return;if(this.onSelfMediaBatch)void this.onSelfMediaBatch(actor,identity,items).catch(()=>{});else for(const m of items)void this.onSelfMedia?.(actor,identity,m.event,m.kind,m.load).catch(()=>{});});
 socket.ev.on("messages.upsert",event=>{
   if(!this.current(s)||s.socket!==socket||s.status!=="CONNECTED"||event.type!=="notify")return;
   const actor:Actor={id:s.owner,role:"ADMIN",name:"Administrador"};
   const identity=this.selfIdentity(actor);if(!identity)return;
   const aliases=new Set([this.selfJid(s),jidNormalizedUser(socket.user?.lid),jidNormalizedUser(socket.user?.phoneNumber)].filter(v=>v&&/@(s\.whatsapp\.net|lid)$/.test(v)));
   for(const m of event.messages){
     if(!m.key.fromMe||!m.key.id||this.outgoing.has(m.key.id)||!aliases.has(jidNormalizedUser(m.key.remoteJid??undefined)))continue;
     const timestamp=Number(m.messageTimestamp)*1000;
     if(!Number.isFinite(timestamp)||Math.abs(Date.now()-timestamp)>120000)continue;
     const reaction=m.message?.reactionMessage;
     if(reaction?.key?.id&&reaction.key.fromMe&&aliases.has(jidNormalizedUser(reaction.key.remoteJid??undefined))&&reaction.text&&this.onSelfReaction){void this.onSelfReaction(actor,identity,m.key.id,reaction.key.id,reaction.text).catch(()=>{});continue;}
     const album=m.message?.albumMessage;if(album&&(this.onSelfMediaBatch||this.onSelfMedia)){albums.header(m.key.id,Number(album.expectedImageCount??0)+Number(album.expectedVideoCount??0));continue;}
     const image=m.message?.imageMessage,video=m.message?.videoMessage,asset=image??video;
     if(asset&&(this.onSelfMediaBatch||this.onSelfMedia)){const kind=image?"IMAGE":"VIDEO",mime=asset.mimetype??"",size=Number(asset.fileLength);
       if(!["image/jpeg","image/png","video/mp4"].includes(mime)||!Number.isFinite(size)||size<=0||size>16*1024*1024)continue;
       const assoc=m.message?.messageContextInfo?.messageAssociation;const parent=assoc?.associationType===1&&assoc.parentMessageKey?.fromMe!==false&&(!assoc.parentMessageKey?.remoteJid||aliases.has(jidNormalizedUser(assoc.parentMessageKey.remoteJid)))?assoc.parentMessageKey?.id??undefined:undefined;
       albums.add({event:m.key.id,kind,caption:asset.caption??undefined,index:parent?assoc?.messageIndex??undefined:undefined,load:async()=>{requireThat(this.current(s)&&s.socket===socket&&this.selfIdentity(actor)===identity,"NOT_CONNECTED");const stream=await downloadMediaMessage(m,"stream",{});const chunks:Buffer[]=[];let received=0;try{for await(const chunk of stream){const b=Buffer.from(chunk);received+=b.length;requireThat(received<=16*1024*1024,"MEDIA_SIZE");chunks.push(b)}}finally{stream.destroy()}return new File([new Uint8Array(Buffer.concat(chunks))],"creative",{type:mime})}},parent);continue;
     }
     const command=m.message?.conversation??m.message?.extendedTextMessage?.text??nativeResponse(m.message??undefined);
     if(typeof command!=="string")continue;
     albums.flushPending();
     if(/^MARKBOT\s+(AJUDA|APROVAR\s+[0-9a-f-]{36}|RECUSAR\s+[0-9a-f-]{36}|ALTERAR\s+[0-9a-f-]{36})$/i.test(command.trim())){
       if(this.onSelfCommand)void this.onSelfCommand(actor,identity,m.key.id,command).catch(()=>{});
     }else if(this.onSelfAI&&!command.startsWith("🤖 MarkBot")&&!/^MarkBot ·/i.test(command)){
       const quoted=m.message?.extendedTextMessage?.contextInfo?.stanzaId??undefined;
       void this.onSelfAI(actor,identity,m.key.id,command,quoted).catch(()=>{});
     }
   }
 });
 socket.ev.on("messages.update",updates=>{
  if(!this.current(s)||s.socket!==socket||s.status!=="CONNECTED")return;
  const actor:Actor={id:s.owner,role:"ADMIN",name:"Administrador"},identity=this.selfIdentity(actor);if(!identity)return;
  const aliases=new Set([this.selfJid(s),jidNormalizedUser(socket.user?.lid),jidNormalizedUser(socket.user?.phoneNumber)].filter(Boolean));
  for(const {key,update} of updates)if(key.fromMe&&key.id&&typeof update.status==="number"){if(aliases.has(jidNormalizedUser(key.remoteJid??undefined))&&this.onSelfReceipt)void this.onSelfReceipt(actor,identity,key.id,update.status).catch(()=>{});else if(key.remoteJid&&[...s.selected.values()].some(d=>d.id===key.remoteJid)&&this.onLabReceipt)void this.onLabReceipt(actor,identity,key.id,update.status).catch(()=>{});}
 });
 socket.ev.on("messages.reaction",updates=>{
  if(!this.current(s)||s.socket!==socket||s.status!=="CONNECTED"||!this.onSelfReaction)return;
  const actor:Actor={id:s.owner,role:"ADMIN",name:"Administrador"},identity=this.selfIdentity(actor);if(!identity)return;
  const aliases=new Set([this.selfJid(s),jidNormalizedUser(socket.user?.lid),jidNormalizedUser(socket.user?.phoneNumber)].filter(Boolean));
  for(const {key,reaction} of updates){
   const event=reaction.key,ts=Number(reaction.senderTimestampMs);
   if(!key.fromMe||!key.id||!event?.fromMe||!event.id||!reaction.text||!Number.isFinite(ts)||Math.abs(Date.now()-ts)>120000||!aliases.has(jidNormalizedUser(key.remoteJid??undefined))||!aliases.has(jidNormalizedUser(event.remoteJid??undefined)))continue;
   void this.onSelfReaction(actor,identity,event.id,key.id,reaction.text).catch(()=>{});
  }
 });
 socket.ev.on("group-participants.update",()=>{if(this.current(s)&&s.socket===socket)s.loadedAt=undefined});
 socket.ev.on("groups.update",()=>{if(this.current(s)&&s.socket===socket)s.loadedAt=undefined});
 socket.ev.on("creds.update",data=>{if(this.current(s)&&s.socket===socket)void s.auth!.update(data).catch(()=>{s.status="FAILED";s.error="CREDENTIAL_STORE_FAILED";void this.stop(s)})});
 socket.ev.on("connection.update",u=>{if(u.connection==="close")albums.clear();if(this.current(s)&&s.socket===socket)void this.update(s,socket,u).catch(()=>{if(this.current(s)){s.status="FAILED";s.error="CONNECTION_FAILED";void this.stop(s)}})});
 }
 private async update(s:Session,socket:WASocket,u:Partial<ConnectionState>){
 if(u.qr&&s.status==="WAITING"){s.qr=u.qr;if(s.phone&&!s.codeRequested){s.codeRequested=true;s.code=await socket.requestPairingCode(s.phone);s.qr=null}}
 if(u.connection==="open"){const jid=this.selfJid(s);requireThat(jid,"ACCOUNT_IDENTITY_UNAVAILABLE");if([...this.sessions.values()].some(other=>other!==s&&other.status==="CONNECTED"&&this.selfJid(other)===jid)){s.status="FAILED";s.error="ACCOUNT_ALREADY_LINKED";await this.stop(s);return}await s.auth!.activate();const selected=await this.destinations.load(s.owner,hash(jid));if(!this.current(s)||s.socket!==socket)return;s.selected=selected;s.status="CONNECTED";s.qr=null;s.code=null;s.error=null;s.attempts=0;s.loadedAt=undefined;this.stopTimer(s)}
 if(u.connection==="close"){
 s.socket=undefined;s.qr=null;s.code=null;s.groups.clear();s.selected.clear();const code=(u.lastDisconnect?.error as {output?:{statusCode?:number}}|undefined)?.output?.statusCode;
 if(code===DisconnectReason.loggedOut){s.status="DISCONNECTED";s.error="LOGGED_OUT";await this.stop(s);await this.store.remove(s.owner);await this.destinations.clear(s.owner);return}
 if(code===DisconnectReason.connectionReplaced){s.status="FAILED";s.error="SESSION_REPLACED";await this.stop(s);return}
 if(code===DisconnectReason.forbidden||code===DisconnectReason.badSession||code===DisconnectReason.multideviceMismatch){s.status="FAILED";s.error="CONNECTION_RESTRICTED_OR_INVALID";await this.stop(s);return}
 if(code===DisconnectReason.restartRequired&&s.attempts<2){s.attempts++;this.open(s);return}
 if(s.status==="CONNECTED"||s.status==="RECONNECTING"){s.status="RECONNECTING";if(s.attempts<3){const wait=1000*2**s.attempts++;this.stopTimer(s);s.timer=setTimeout(()=>{if(this.current(s)&&s.status==="RECONNECTING"){this.open(s);s.timer=setTimeout(()=>{if(this.current(s)&&s.status==="RECONNECTING"){s.status="FAILED";s.error="RECONNECT_TIMEOUT";void this.stop(s)}},30000)}},wait);return}}
 s.status="FAILED";s.error="CONNECTION_CLOSED";await this.stop(s)
 }
 }
 async qrImage(a:Actor){this.admin(a);const s=this.sessions.get(a.id);requireThat(s?.status==="WAITING"&&s.qr&&Date.now()<s.expiresAt,"QR_NOT_AVAILABLE",404);return new Response(new Uint8Array(await QRCode.toBuffer(s.qr,{width:280,margin:2})),{headers:{"Content-Type":"image/png","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}})}
 async groups(a:Actor){this.admin(a);const s=this.sessions.get(a.id);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");const socket=s.socket,identity=this.selfIdentity(a)!;
 if(!s.loadedAt||Date.now()-s.loadedAt>15000){const list=Object.values(await socket.groupFetchAllParticipating()).map(g=>groupDestination(g,socket.user)).filter((g):g is Destination=>!!g);requireThat(this.current(s)&&s.socket===socket&&s.status==="CONNECTED","NOT_CONNECTED");const next=new Map<string,Destination>();for(const g of list)next.set(destinationKey(a.id,identity,g.id),g);
 for(const [key,g] of s.selected){if(g.kind==="CHANNEL"){next.set(key,g);continue;}if(!next.has(key)){await this.destinations.remove(a.id,identity,key);s.selected.delete(key);}}
 s.groups=next;s.loadedAt=Date.now();}
 return [...s.groups.entries()].map(([key,g])=>({key,name:g.name,members:g.members,kind:g.kind,selected:s.selected.has(key),publishable:g.kind!=="COMMUNITY"}))
 }
 async select(a:Actor,key:string){this.admin(a);const s=this.sessions.get(a.id);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");const g=s.groups.get(key);requireThat(g,"GROUP_NOT_AVAILABLE",404);const socket=s.socket,identity=this.selfIdentity(a)!;requireThat(g.kind!=="COMMUNITY","SELECT_COMMUNITY_SUBGROUP");const fresh=g.kind==="CHANNEL"?await this.channelMetadata(socket,"jid",g.id):groupDestination(await socket.groupMetadata(g.id),socket.user);requireThat(fresh,"ADMIN_PERMISSION_REQUIRED",403);requireThat(this.current(s)&&s.socket===socket&&s.status==="CONNECTED","NOT_CONNECTED");await this.destinations.select(a.id,identity,key,fresh);s.selected.set(key,fresh);return {key,name:fresh.name,members:fresh.members,kind:fresh.kind,mode:"LAB_ONLY"}}
 private async channelMetadata(socket:WASocket,type:"jid"|"invite",key:string):Promise<Destination|null>{const g=await socket.newsletterMetadata(type,key);if(!g||!g.id.endsWith("@newsletter"))return null;const raw=g as unknown as {viewer_metadata?:{role?:string},thread_metadata?:{name?:{text?:string},subscribers_count?:string}};const role=raw.viewer_metadata?.role;if(role!=="ADMIN"&&role!=="OWNER")return null;const members=Number(g.subscribers??raw.thread_metadata?.subscribers_count??0);return {id:g.id,name:g.name??raw.thread_metadata?.name?.text??"Canal",members:Number.isSafeInteger(members)&&members>=0?members:0,kind:"CHANNEL"}}
 async discoverChannel(a:Actor,invite:string){this.admin(a);const s=this.sessions.get(a.id);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");const socket=s.socket;const g=await this.channelMetadata(socket,"invite",invite);requireThat(g,"CHANNEL_ADMIN_UNVERIFIED",403);requireThat(this.current(s)&&s.socket===socket,"NOT_CONNECTED");const key=destinationKey(a.id,this.selfIdentity(a)!,g.id);s.groups.set(key,g);return {key,name:g.name,members:g.members,kind:g.kind,selected:s.selected.has(key)}}
 async selectedDestination(a:Actor,key:string){this.admin(a);const s=this.sessions.get(a.id);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");const g=s.selected.get(key),socket=s.socket;requireThat(g,"DESTINATION_NOT_SELECTED",403);const fresh=g.kind==="CHANNEL"?await this.channelMetadata(socket,"jid",g.id):groupDestination(await socket.groupMetadata(g.id),socket.user);requireThat(fresh&&fresh.kind!=="COMMUNITY"&&this.current(s)&&s.socket===socket&&s.selected.has(key),"ADMIN_PERMISSION_REQUIRED",403);return fresh}
 newMessageId(a:Actor){const s=this.sessions.get(a.id);this.admin(a);requireThat(s?.status==="CONNECTED"&&s.socket,"NOT_CONNECTED");return generateMessageIDV2(s.socket.user?.id)}
 async sendSelectedTest(a:Actor,identity:string,key:string,messageId:string){requireThat(this.enabled(),"LAB_DISABLED",403);const s=this.sessions.get(a.id),socket=s?.socket,g=await this.selectedDestination(a,key);requireThat(s&&socket&&this.current(s)&&s.socket===socket&&this.selfIdentity(a)===identity&&s.selected.has(key),"NOT_CONNECTED");const sent=await socket.sendMessage(g.id,{text:"MarkBot · mensagem de laboratório autorizada pelo administrador. Não é uma campanha comercial.",linkPreview:null},{messageId,useCachedGroupMetadata:false});requireThat(sent?.key.id===messageId,"LAB_SEND_UNCERTAIN");return messageId}
 async deselect(a:Actor,key:string){this.admin(a);const s=this.sessions.get(a.id),identity=this.selfIdentity(a);requireThat(s&&identity,"NOT_CONNECTED");await this.destinations.remove(a.id,identity,key);s.selected.delete(key);return this.status(a)}
 async pause(a:Actor){this.admin(a);const s=this.sessions.get(a.id);requireThat(s,"NOT_CONNECTED",404);s.status="PAUSED";await this.stop(s);return this.view(s)}
 async disconnect(a:Actor){this.admin(a);const s=this.sessions.get(a.id);this.sessions.delete(a.id);if(s)await this.stop(s,true);await this.store.remove(a.id);await this.destinations.clear(a.id);return {...this.view(),error:s?.error??null,notice:"Confira os dispositivos vinculados no WhatsApp."}}
 async cancel(a:Actor){this.admin(a);const s=this.sessions.get(a.id);requireThat(s?.status==="WAITING"||s?.status==="FAILED","NO_PENDING_LINK");return this.disconnect(a)}
 async close(){for(const s of this.sessions.values()){this.sessions.delete(s.owner);await this.stop(s)}}
}

