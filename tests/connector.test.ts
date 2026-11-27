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
import {nativeButtons,nativeList,nativeUrl,nativeCarousel,nativeCopy,nativeResponse,nativeRelayNodes,textFallback,labRich} from "../services/whatsapp-connector/rich";
import {proto,type GroupMetadata} from "baileys";
import {MediaAlbumBuffer,type MediaItem} from "../services/whatsapp-connector/media-album";
const delay=()=>new Promise(r=>setTimeout(r,20));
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
 }finally{await c.close();await rm(root,{recursive:true,force:true})}
});
async function until(fn:()=>boolean){for(let i=0;i<100;i++){if(fn())return;await delay()}throw new Error("State transition timed out")}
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

