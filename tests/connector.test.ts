import {test,expect} from "bun:test";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {EventEmitter} from "node:events";
import {randomUUID} from "node:crypto";
import type {WASocket} from "baileys";
import {ConnectionService} from "../services/whatsapp-connector/connection-service";
import {SessionStore} from "../services/whatsapp-connector/session-store";
import {groupDestination,destinationKey,DestinationStore} from "../services/whatsapp-connector/destinations";
import {nativeButtons,nativeList,nativeUrl,nativeCarousel,nativeCopy,nativeMixed,nativeResponse,nativeRelayNodes,textFallback,labRich} from "../services/whatsapp-connector/rich";
import {renderButtonPreview} from "../services/whatsapp-connector/preview-image";
import {Creative,type AdButton} from "../packages/domain";
import {proto,type GroupMetadata} from "baileys";
import {MediaAlbumBuffer,type MediaItem} from "../services/whatsapp-connector/media-album";
const delay=()=>new Promise(r=>setTimeout(r,20));
test("official socket replies to verified linked customers without using their personal socket",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-official-routing-"));
 const owner={id:randomUUID(),name:"Official",role:"ADMIN" as const},customer={...owner,id:randomUUID(),name:"Customer"},other={...owner,id:randomUUID()};
 const phones=["555121850797","5551999990000","5551999991111"],sockets:any[]=[],sent:any[]=[],incoming:any[]=[];
 const c=new ConnectionService(new SessionStore(root),()=>{const index=sockets.length;const socket={ev:new EventEmitter(),user:{id:phones[index]+"@s.whatsapp.net"},end(){},sendMessage:async(jid:string,content:any)=>{sent.push({index,jid,content});return {key:{id:randomUUID()}}}};sockets.push(socket);return socket as unknown as WASocket;},()=>true);
 c.officialConversationChannel=true;
 c.onOfficialMessage=async input=>{incoming.push(input);if(input.customer)await c.sendSelf(input.customer.actor,input.customer.identity,"Olá!");};
 let personalCalls=0;c.onSelfAI=async()=>{personalCalls++;};
 try{
  for(const [index,a] of [owner,customer,other].entries()){await c.start(a,{consent:true});sockets[index].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");}
  expect(await c.officialReady()).toBe(true);
  await expect(c.pause(owner)).rejects.toThrow("OFFICIAL_SESSION_PROTECTED");
  await expect(c.disconnect(owner,"all")).rejects.toThrow("OFFICIAL_SESSION_PROTECTED");
  await expect(c.disconnect(owner)).rejects.toThrow("OFFICIAL_SESSION_PROTECTED");
  expect(await c.officialReady()).toBe(true);
  const emit=(index:number,peer:string,fromMe=false)=>sockets[index].ev.emit("messages.upsert",{type:"notify",messages:[{key:{id:randomUUID(),remoteJid:peer,fromMe},messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:"Quero anunciar"}}]});
  emit(0,phones[1]+"@s.whatsapp.net");await until(()=>sent.length===1);
  expect(incoming[0].customer.actor.id).toBe(customer.id);expect(sent[0].index).toBe(0);expect(sent[0].jid).toBe(phones[1]+"@s.whatsapp.net");
  // WhatsApp may deliver the sender as a LID with a verified alternate PN.
  // Replies must retain that exact incoming address, including subsequent sends.
  sockets[0].ev.emit("messages.upsert",{type:"notify",messages:[{key:{id:randomUUID(),remoteJid:"987654321@lid",remoteJidAlt:phones[1]+"@s.whatsapp.net",fromMe:false},messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:"Oi"}}]});
  await until(()=>sent.length===2);
  expect(incoming[1].customer.actor.id).toBe(customer.id);expect(sent[1].index).toBe(0);expect(sent[1].jid).toBe("987654321@lid");
  await c.sendSelf(customer,c.selfIdentity(customer)!,"Resposta posterior");expect(sent[2].jid).toBe("987654321@lid");
  emit(1,phones[1]+"@s.whatsapp.net",true);emit(1,phones[2]+"@s.whatsapp.net");await delay();
  expect(personalCalls).toBe(0);expect(incoming).toHaveLength(2);
  await expect(c.sendSelf(other,c.selfIdentity(customer)!,"Not allowed")).rejects.toThrow("SELF_CHAT_NOT_CONNECTED");
  const identity=c.selfIdentity(customer)!;await c.pause(customer);expect(await c.conversationReady(customer,identity)).toBe(false);
 }finally{await c.close();await rm(root,{recursive:true,force:true});}
});
test("mixed native payload and readable self-chat preview preserve all three independent button types",async()=>{
 const buttons:AdButton[]=[{type:"REPLY",label:"Tenho interesse"},{type:"URL",label:"Abrir loja",url:"https://example.com/loja"},{type:"COPY",label:"Copiar cupom",code:"VERAO20"}];
 expect(Creative.safeParse({text:"Confira nossas ofertas",presentation:"CTA",mixedButtons:buttons}).success).toBe(true);
 expect(Creative.safeParse({text:"Oferta",presentation:"CTA",mixedButtons:[...buttons,buttons[0]]}).success).toBe(false);
 expect(Creative.safeParse({text:"Oferta",presentation:"CTA",mixedButtons:[{type:"URL",label:"Link"}]}).success).toBe(false);
 expect(Creative.safeParse({text:"Oferta",presentation:"CTA",mixedButtons:buttons,link:"https://example.com"}).success).toBe(false);
 const native=nativeMixed("Confira nossas ofertas",buttons);
 expect(native.interactiveMessage!.nativeFlowMessage!.buttons!.map(b=>b.name)).toEqual(["quick_reply","cta_url","cta_copy"]);
 expect(JSON.parse(native.interactiveMessage!.nativeFlowMessage!.buttons![2].buttonParamsJson!)).toEqual({display_text:"Copiar cupom",copy_code:"VERAO20"});
 const image=await renderButtonPreview("Confira as novidades & ofertas da nossa loja!",buttons,true);
 expect(image.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");expect(image.readUInt32BE(16)).toBe(640);
 const connector=new ConnectionService(),sent:any[]=[];
 connector.sendSelf=async(_a,_i,msg)=>{sent.push(msg);return "message"};
 const a={id:"owner",name:"Owner",role:"ADMIN" as const};
 expect(await connector.previewReadable(a,"identity","CTA","Confira nossas ofertas",undefined,[],"Prévia",{mixedButtons:buttons})).toBe("message");
 expect(sent[0].image.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
 expect(sent[0].caption).toContain("https://example.com/loja");expect(sent[0].caption).toContain("VERAO20");
 sent.length=0;connector.sendSelf=async(_a,_i,msg)=>{if(typeof msg!=="string")throw Error("image unavailable");sent.push(msg);return "fallback"};
 expect(await connector.previewReadable(a,"identity","CTA","Confira nossas ofertas",undefined,[],"Prévia",{mixedButtons:buttons})).toBe("fallback");
 expect(sent[0]).toContain("Tenho interesse");expect(sent[0]).toContain("VERAO20");
});
test("album buffer waits for all parts, orders them and coalesces unassociated media",async()=>{
 const delivered:string[][]=[];const buffer=new MediaAlbumBuffer(items=>delivered.push(items.map(x=>x.event)),30,200);
 const item=(event:string,index?:number):MediaItem=>({event,index,kind:"IMAGE",load:async()=>{throw Error("no download during grouping")}});
 try{
  buffer.header("album-a",2);buffer.add(item("second",1),"album-a");await delay();expect(delivered).toEqual([]);
  buffer.add(item("second",1),"album-a");buffer.add(item("first",0),"album-a");expect(delivered).toEqual([["first","second"]]);
  buffer.add(item("loose1"));await delay();buffer.add(item("loose2"));expect(delivered.length).toBe(1);
  await new Promise(r=>setTimeout(r,60));expect(delivered).toEqual([["first","second"],["loose1","loose2"]]);
 }finally{buffer.clear()}
});
test("WhatsApp album events are dispatched as one batch in original order",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-album-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};const events=new EventEmitter();
 const socket={ev:events,user:{id:"123:1@s.whatsapp.net"},end(){}} as unknown as WASocket;
 const c=new ConnectionService(new SessionStore(root),()=>socket,()=>true);const received:string[][]=[];c.onSelfMediaBatch=async(_a,_i,items)=>{received.push(items.map(x=>x.event))};
 try{
  await c.start(a,{consent:true});events.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
  const emit=(id:string,message:object)=>events.emit("messages.upsert",{type:"notify",messages:[{key:{remoteJid:"123@s.whatsapp.net",fromMe:true,id},messageTimestamp:Math.floor(Date.now()/1000),message}]});
  const part=(index:number)=>({imageMessage:{mimetype:"image/jpeg",fileLength:512},messageContextInfo:{messageAssociation:{associationType:1,parentMessageKey:{id:"album",remoteJid:"123@s.whatsapp.net",fromMe:true},messageIndex:index}}});
  emit("album",{albumMessage:{expectedImageCount:2}});emit("photo2",part(1));await delay();expect(received).toEqual([]);
  emit("photo1",part(0));await delay();expect(received).toEqual([["photo1","photo2"]]);
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});
test("incomplete carousel preview sends a native-format mockup with clearly identified placeholder media",async()=>{
 const service=new ConnectionService(),calls:any[][]=[];
 service.previewCreative=async(...args)=>{calls.push(args);return calls.length===1?null:"demo-message"};
 const result=await service.previewDraft({id:"owner",role:"ADMIN",name:"Owner"},"identity","CAROUSEL","Pão fresco!",undefined,[]);
 expect(result.illustrative).toBe(true);expect(result.messageId).toBe("demo-message");
 expect(calls[1][2]).toBe("CAROUSEL");expect(calls[1][3]).toBe("Pão fresco!");
 expect(calls[1][5]).toHaveLength(2);expect(calls[1][6]).toBe("Prévia · mídia e link de exemplo");
 expect(calls[1][4]).toBe("https://example.com/");
});
test("native CTA preview relays an interactive button with the original image",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-cta-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};const ev=new EventEmitter();const relayed:any[]=[];
 const socket={ev,user:{id:"123:1@s.whatsapp.net"},end(){},waUploadToServer:async()=>({mediaUrl:"https://example.com/image",directPath:"/test/image"}),relayMessage:async(_jid:string,message:any)=>{relayed.push(message)}} as unknown as WASocket;
 const c=new ConnectionService(new SessionStore(root),()=>socket,()=>true);
 try{
  await c.start(a,{consent:true});ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
  const bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG0kAAAAASUVORK5CYII=","base64");
  await c.previewCreative(a,c.selfIdentity(a)!,"CTA","Promoção especial!","https://instagram.com/loja",[{kind:"IMAGE",bytes,mime:"image/png"}],"",{ctaLabel:"Comprar agora"});
  expect(relayed).toHaveLength(1);const msg=relayed[0].interactiveMessage;expect(msg.header.hasMediaAttachment).toBe(true);expect(msg.header.imageMessage).toBeTruthy();expect(msg.body.text).toBe("Promoção especial!");expect(msg.nativeFlowMessage.buttons[0].name).toBe("cta_url");expect(JSON.parse(msg.nativeFlowMessage.buttons[0].buttonParamsJson)).toMatchObject({display_text:"Comprar agora",url:"https://instagram.com/loja"});
  await c.previewCreative(a,c.selfIdentity(a)!,"CTA","Cupom",undefined,[],"",{ctaLabel:"Copiar cupom",ctaCopyCode:"AB-123\n  CD"});
  expect(relayed).toHaveLength(2);
  const button=relayed[1].interactiveMessage.nativeFlowMessage.buttons[0];
  expect(button.name).toBe("cta_copy");
  expect(JSON.parse(button.buttonParamsJson)).toEqual({display_text:"Copiar cupom",copy_code:"AB-123\n  CD"});
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});
async function until(fn:()=>boolean,timeoutMs=2000){const deadline=Date.now()+timeoutMs;while(Date.now()<deadline){if(fn())return;await delay()}throw new Error("State transition timed out")}
test("QR, ownership, group consent, pause, encrypted resume and disconnect",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-connector-"));
 const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const},b={...a,id:randomUUID()};
 const store=new SessionStore(root);
 let socket:any;
 const factory=()=>{const ev=new EventEmitter();socket={ev,user:{id:"123@s.whatsapp.net"},end(){},async logout(){},async groupFetchAllParticipating(){return {"a@g.us":{id:"a@g.us",subject:"Allowed group",participants:[{id:"123@s.whatsapp.net",admin:"admin"}]},"b@g.us":{id:"b@g.us",subject:"Not managed",participants:[{id:"456@s.whatsapp.net",admin:"admin"}]}}},async groupMetadata(){return {id:"a@g.us",subject:"Allowed group",participants:[{id:"123@s.whatsapp.net",admin:"admin"}]}}};return socket as WASocket};
 const service=new ConnectionService(store,factory,()=>true);
 try{
  await expect(service.start(a,{consent:false})).rejects.toThrow("CONSENT_REQUIRED");
  expect((await service.start(a,{consent:true})).status).toBe("WAITING");
  socket.ev.emit("connection.update",{qr:"test-qr"});
  expect(service.status(a).qrAvailable).toBe(true);
  expect(service.status(b).qrAvailable).toBe(false);
  await expect(service.qrImage(b)).rejects.toThrow("QR_NOT_AVAILABLE");
  expect((await service.qrImage(a)).headers.get("Content-Type")).toBe("image/png");
  socket.ev.emit("connection.update",{connection:"open"});
  await until(()=>service.status(a).status==="CONNECTED");
  expect(service.status(a).qrAvailable).toBe(false);
  const groups=await service.groups(a);expect(groups.length).toBe(1);
  await expect(service.select(b,groups[0].key)).rejects.toThrow("NOT_CONNECTED");
  expect((await service.select(a,groups[0].key)).name).toBe("Allowed group");
  await service.pause(a);
  expect(service.status(a).status).toBe("PAUSED");
  expect((await store.load(a.id))?.creds).toBeDefined();
  const encrypted=await readFile(join(root,a.id+".sealed"));
  expect(encrypted.includes(Buffer.from("registrationId"))).toBe(false);
  expect((await service.start(a,{consent:true,resume:true})).status).toBe("WAITING");
  socket.ev.emit("connection.update",{connection:"open"});
  await until(()=>service.status(a).status==="CONNECTED");
  expect((await service.groups(a))[0].selected).toBe(true);
  await service.disconnect(a);
  expect(await store.load(a.id)).toBeNull();
  expect(service.status(a).status).toBe("IDLE");
 }finally{await service.close();await rm(root,{recursive:true,force:true})}
});
test("concurrent group reads share a request and keep the last valid snapshot on a transient error",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-group-cache-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};const ev=new EventEmitter();let calls=0,fail=false;
 const socket={ev,user:{id:"123@s.whatsapp.net"},end(){},async groupFetchAllParticipating(){calls++;await delay();if(fail)throw Error('temporary failure');return {"a@g.us":{id:"a@g.us",subject:"Allowed",participants:[{id:"123@s.whatsapp.net",admin:"admin"}]}}}} as unknown as WASocket;
 const c=new ConnectionService(new SessionStore(root),()=>socket,()=>true);
 try{await c.start(a,{consent:true});ev.emit('connection.update',{connection:'open'});await until(()=>c.status(a).status==='CONNECTED');const results=await Promise.all([c.groups(a),c.groups(a),c.groups(a)]);expect(calls).toBe(1);expect(results.every(g=>g.length===1)).toBe(true);fail=true;ev.emit('groups.update',[]);await expect(c.groups(a)).rejects.toThrow('temporary failure');expect(c.cachedGroups(a).length).toBe(1);await expect(c.groups(a)).rejects.toThrow('temporary failure');expect(calls).toBe(2);expect(c.cachedGroups({...a,id:randomUUID()}).length).toBe(0);}finally{await c.close();await rm(root,{recursive:true,force:true})}
});
test("communities and linked subgroups are distinguished without reading messages",()=>{
 const g={id:"1@g.us",subject:"group",participants:[{id:"123@s.whatsapp.net",admin:"admin"}]} as GroupMetadata;
 const user={id:"123:1@s.whatsapp.net"};
 expect(groupDestination(g,user)?.kind).toBe("GROUP");
 expect(groupDestination({...g,linkedParent:"parent@g.us"},user)?.kind).toBe("COMMUNITY_SUBGROUP");
 expect(groupDestination({...g,isCommunity:true},user)?.kind).toBe("COMMUNITY");
 expect(groupDestination({...g,isCommunityAnnounce:true},user)?.kind).toBe("COMMUNITY_ANNOUNCEMENTS");
 expect(groupDestination(g,{id:"other@s.whatsapp.net"})).toBeNull();
 expect(destinationKey("a","x",g.id)).toBe(destinationKey("a","x",g.id));
 expect(destinationKey("a","x",g.id)).not.toBe(destinationKey("b","x",g.id));
});
test("native interactive payloads round trip and reject invalid inputs",()=>{
 const roundTrip=(m:proto.IMessage)=>proto.Message.decode(proto.Message.encode(m).finish());
 const pix=roundTrip(nativeCopy("Total: R$ 150,00","DEV_ONLY_CODE","Copiar Pix",{mimetype:"image/png"}));
 expect(pix.interactiveMessage?.header?.hasMediaAttachment).toBe(true);
 expect(pix.interactiveMessage?.header?.imageMessage?.mimetype).toBe("image/png");
 expect(pix.interactiveMessage?.body?.text).toBe("Total: R$ 150,00");
 const copy=pix.interactiveMessage?.nativeFlowMessage?.buttons?.[0];
 expect(copy?.name).toBe("cta_copy");expect(JSON.parse(copy!.buttonParamsJson!)).toEqual({display_text:"Copiar Pix",copy_code:"DEV_ONLY_CODE"});
 expect(()=>nativeCopy("teste","   ","Copiar")).toThrow("INVALID_COPY_CODE");
 expect(()=>nativeCopy("teste","cupom"," ".repeat(4))).toThrow("INVALID_CTA_LABEL");
 expect(()=>nativeCopy("teste","cupom","x".repeat(21))).toThrow("INVALID_CTA_LABEL");
 const b=roundTrip(nativeButtons("teste",[{label:"Ajuda",id:"MARKBOT AJUDA"}]));
 expect(b.interactiveMessage?.nativeFlowMessage?.buttons?.[0].name).toBe("quick_reply");
 expect(b.interactiveMessage?.nativeFlowMessage?.messageVersion).toBe(1);
 expect(b.interactiveMessage?.nativeFlowMessage?.messageParamsJson).toBe("{}");
 expect(b.interactiveMessage?.header?.hasMediaAttachment).toBe(false);
 expect(nativeRelayNodes(b)).toEqual([{tag:"biz",attrs:{},content:[{tag:"interactive",attrs:{type:"native_flow",v:"1"},content:[{tag:"native_flow",attrs:{v:"9",name:"mixed"}}]}]}]);
 const list=roundTrip(nativeList("teste",[{label:"Ajuda",id:"MARKBOT AJUDA"}]));
 expect(list.interactiveMessage?.nativeFlowMessage?.buttons?.[0].name).toBe("single_select");
 expect(roundTrip(nativeUrl("teste","https://example.com")).interactiveMessage?.nativeFlowMessage?.buttons?.[0].name).toBe("cta_url");
 expect(()=>nativeUrl("teste","file:///local")).toThrow("INVALID_CTA");
 const cards=[{header:{imageMessage:{mimetype:"image/png"}},body:"a",url:"https://example.com/a"},{header:{imageMessage:{mimetype:"image/png"}},body:"b",url:"https://example.com/b"}];
 expect(roundTrip(nativeCarousel("teste",cards)).interactiveMessage?.carouselMessage?.cards?.length).toBe(2);
 expect(roundTrip(nativeCarousel("teste",cards)).interactiveMessage?.carouselMessage?.cards?.map(c=>JSON.parse(c.nativeFlowMessage!.buttons![0].buttonParamsJson!).url)).toEqual(["https://example.com/a","https://example.com/b"]);
 expect(nativeRelayNodes(nativeCarousel("teste",cards))).toEqual([]);
 expect(nativeResponse({interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id:"MARKBOT AJUDA"})}}})).toBe("MARKBOT AJUDA");
 expect(nativeResponse({viewOnceMessage:{message:{interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:JSON.stringify({id:"MARKBOT AJUDA"})}}}}})).toBe("MARKBOT AJUDA");
 expect(nativeResponse({buttonsResponseMessage:{selectedButtonId:"MARKBOT AJUDA"}})).toBe("MARKBOT AJUDA");
 expect(nativeResponse({listResponseMessage:{singleSelectReply:{selectedRowId:"MARKBOT AJUDA"}}})).toBe("MARKBOT AJUDA");
 expect(textFallback("CTA")).toContain("https://example.com/");
});
test("lab gate and administrator role are mandatory",async()=>{
 const service=new ConnectionService(undefined,undefined,()=>false);
 const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};
 await expect(service.start(a,{consent:true})).rejects.toThrow("LAB_DISABLED");
 expect(()=>service.status({...a,role:"ADVERTISER"})).toThrow("FORBIDDEN");
});
test("lab buttons contain three distinct non-commercial actions",async()=>{
 const m=await labRich("BUTTONS",{} as WASocket);
 const buttons=m.interactiveMessage?.nativeFlowMessage?.buttons??[];
 expect(buttons.length).toBe(3);
 expect(buttons.map(b=>JSON.parse(b.buttonParamsJson!).display_text)).toEqual(["Aprovar","Recusar","Solicitar alteração"]);
 expect(new Set(buttons.map(b=>JSON.parse(b.buttonParamsJson!).id)).size).toBe(3);
});
test("only fresh explicit self-chat commands are processed",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-self-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};const events=new EventEmitter();const sent:string[]=[];
 const socket={ev:events,user:{id:"123:1@s.whatsapp.net",lid:"888:1@lid"},end(){},async logout(){},async sendMessage(jid:string){sent.push(jid);return {key:{id:"test-out"}}}} as unknown as WASocket;
 const c=new ConnectionService(new SessionStore(root),()=>socket,()=>true);const received:string[]=[];c.onSelfCommand=async(_a,_i,event)=>{received.push(event)};
 try{
 await c.start(a,{consent:true});events.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
 const emit=(remoteJid:string,text:string,id:string,fromMe=true,type="notify",age=0)=>events.emit("messages.upsert",{type,messages:[{key:{remoteJid,fromMe,id},messageTimestamp:Math.floor(Date.now()/1000)-age,message:{conversation:text}}]});
 emit("999@s.whatsapp.net","MARKBOT AJUDA","other");emit("1@g.us","MARKBOT AJUDA","group");emit("123@s.whatsapp.net","minhas notas","private");emit("123@s.whatsapp.net","MARKBOT AJUDA","old",true,"append");emit("123@s.whatsapp.net","MARKBOT AJUDA","stale",true,"notify",300);emit("123@s.whatsapp.net","MARKBOT AJUDA","not-me",false);emit("888@lid","MARKBOT AJUDA","own");
 await delay();expect(received).toEqual(["own"]);await c.sendSelf(a,c.selfIdentity(a)!,"Test");expect(sent).toEqual(["123@s.whatsapp.net"]);
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});
test("multiple WhatsApp numbers can be linked, paused, resumed and disconnected independently",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-multi-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};
 const sockets=[{ev:new EventEmitter(),user:{id:"5511999990001:1@s.whatsapp.net",name:"Num 1"},end(){},async logout(){}},{ev:new EventEmitter(),user:{id:"5511999990002:1@s.whatsapp.net",name:"Num 2"},end(){},async logout(){}}];
 let idx=0;const c=new ConnectionService(new SessionStore(root),()=>sockets[idx++] as unknown as WASocket,()=>true);
 try{
  const s1=await c.start(a,{consent:true});sockets[0].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a,s1.id!).status==="CONNECTED");
  const s2=await c.start(a,{consent:true});sockets[1].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a,s2.id!).status==="CONNECTED");
  expect((await c.list(a)).length).toBe(2);
  await c.pause(a,s1.id!);expect(c.status(a,s1.id!).status).toBe("PAUSED");expect(c.status(a,s2.id!).status).toBe("CONNECTED");
  await c.disconnect(a,s1.id!);
  const remaining=await c.list(a);
  expect(remaining.length).toBe(1);expect(remaining[0].id).toBe(s2.id);expect(remaining[0].status).toBe("CONNECTED");
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});
test("transient WhatsApp disconnects keep retrying beyond three attempts and recover",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-reconnect-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};
 const sockets:{ev:EventEmitter;user:{id:string};end():void}[]=[];
 const factory=()=>{const socket={ev:new EventEmitter(),user:{id:"5511999990001:1@s.whatsapp.net"},end(){}};sockets.push(socket);return socket as unknown as WASocket};
 const c=new ConnectionService(new SessionStore(root),factory,()=>true,undefined,()=>5);
 try{
  await c.start(a,{consent:true});sockets[0].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
  for(let retry=1;retry<=4;retry++){
   sockets[sockets.length-1].ev.emit("connection.update",{connection:"close",lastDisconnect:{error:{output:{statusCode:408}}}});
   await until(()=>sockets.length===retry+1,2000);
   expect(c.status(a).status).toBe("RECONNECTING");
  }
  expect(c.status(a).status).toBe("RECONNECTING");
  expect(c.status(a).reconnectAttempts).toBe(4);
  expect(c.status(a).lastDisconnectCode).toBe(408);
  sockets[4].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
  expect(c.status(a).reconnectAttempts).toBe(0);
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});
test("a reconnect socket that never opens is timed out and retried",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-reconnect-timeout-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};
 const sockets:{ev:EventEmitter;user:{id:string};end():void}[]=[];
 const factory=()=>{const socket={ev:new EventEmitter(),user:{id:"5511999990001:1@s.whatsapp.net"},end(){}};sockets.push(socket);return socket as unknown as WASocket};
 const c=new ConnectionService(new SessionStore(root),factory,()=>true,undefined,()=>5,250);
 try{
  await c.start(a,{consent:true});sockets[0].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
  sockets[0].ev.emit("connection.update",{connection:"close",lastDisconnect:{error:{output:{statusCode:408}}}});
  await until(()=>sockets.length===2);expect(c.status(a).status).toBe("RECONNECTING");
  await until(()=>sockets.length===3);expect(sockets[1].end).toBeDefined();
  sockets[2].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});
test("a saved session interrupted before opening retries instead of failing permanently",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-resume-retry-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};
 const sockets:{ev:EventEmitter;user:{id:string};end():void}[]=[];
 const factory=()=>{const socket={ev:new EventEmitter(),user:{id:"5511999990001:1@s.whatsapp.net"},end(){}};sockets.push(socket);return socket as unknown as WASocket};
 const c=new ConnectionService(new SessionStore(root),factory,()=>true,undefined,()=>5,250);
 try{
  const first=await c.start(a,{consent:true});sockets[0].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
  await c.pause(a,first.id!);await c.start(a,{consent:true,resume:true,connectionId:first.id!});
  sockets[1].ev.emit("connection.update",{connection:"close",lastDisconnect:{error:{output:{statusCode:408}}}});
  await until(()=>sockets.length===3);expect(c.status(a).status).toBe("RECONNECTING");
  sockets[2].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
  expect(c.status(a).reconnectAttempts).toBe(0);
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});
test("first-time WhatsApp pairing survives 515 with the same credentials and persists only after open",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-pair-515-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};
 const store=new SessionStore(root),sockets:any[]=[],authStates:any[]=[];
 const c=new ConnectionService(store,auth=>{authStates.push(auth);const socket={ev:new EventEmitter(),user:{id:"5511999990001:1@s.whatsapp.net"},end(){}};sockets.push(socket);return socket as unknown as WASocket},()=>true,undefined,()=>5,250);
 try{
  const initial=await c.start(a,{consent:true});const first=sockets[0];
  first.ev.emit("connection.update",{qr:"test-qr"});expect(c.status(a,initial.id!).qrAvailable).toBe(true);
  first.ev.emit("creds.update",{me:{id:"5511999990001:1@s.whatsapp.net",name:"Admin"},registered:true});
  first.ev.emit("connection.update",{isNewLogin:true});
  first.ev.emit("connection.update",{connection:"close",lastDisconnect:{error:{output:{statusCode:515}}}});
  await until(()=>sockets.length===2);expect(c.status(a,initial.id!).status).toBe("RECONNECTING");expect(c.status(a,initial.id!).pairing).toBe(true);expect(c.status(a,initial.id!).qrAvailable).toBe(false);
  expect(authStates[1]).toBe(authStates[0]);expect(authStates[1].creds.me.id).toBe("5511999990001:1@s.whatsapp.net");expect(await store.load(a.id)).toBeNull();
  sockets[1].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a,initial.id!).status==="CONNECTED");
  expect(c.status(a,initial.id!).pairing).toBe(false);expect((await store.load(a.id))?.creds.me?.id).toBe("5511999990001:1@s.whatsapp.net");
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});
test("515 without paired credentials cannot manufacture an authenticated session",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-pair-unverified-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};const ev=new EventEmitter();let attempts=0;
 const c=new ConnectionService(new SessionStore(root),()=>{attempts++;return {ev,end(){}} as unknown as WASocket},()=>true);
 try{await c.start(a,{consent:true});ev.emit("connection.update",{connection:"close",lastDisconnect:{error:{output:{statusCode:515}}}});await until(()=>c.status(a).status==="FAILED");expect(attempts).toBe(1);expect(c.status(a).pairing).toBe(false);}finally{await c.close();await rm(root,{recursive:true,force:true})}
});
test("saved encryption keys survive a reconnect and stale sockets cannot replace current state",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-keys-reconnect-"));const a={id:randomUUID(),name:"Admin",role:"ADMIN" as const};
 const store=new SessionStore(root),sockets:any[]=[],states:any[]=[];
 const c=new ConnectionService(store,auth=>{states.push(auth);const socket={ev:new EventEmitter(),user:{id:"123:1@s.whatsapp.net"},end(){}};sockets.push(socket);return socket as unknown as WASocket},()=>true,undefined,()=>5,250);
 try{
  await c.start(a,{consent:true});sockets[0].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
  const key=Buffer.from([1,2,3,4]);const saving=states[0].keys.set({"session":{"test-session":key}});
  sockets[0].ev.emit("connection.update",{connection:"close",lastDisconnect:{error:{output:{statusCode:428}}}});
  await until(()=>sockets.length===2);await saving;
  expect((await states[1].keys.get("session",["test-session"]))["test-session"]).toEqual(key);
  expect((await store.load(a.id))?.keys["session:test-session"]).toEqual(key);
  sockets[1].ev.emit("connection.update",{connection:"open"});await until(()=>c.status(a).status==="CONNECTED");
  sockets[0].ev.emit("connection.update",{connection:"close",lastDisconnect:{error:{output:{statusCode:401}}}});
  await delay();expect(c.status(a).status).toBe("CONNECTED");expect(await store.load(a.id)).not.toBeNull();
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});

