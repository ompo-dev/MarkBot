import {expect,test} from "bun:test";
import {randomUUID} from "node:crypto";
import {EventEmitter} from "node:events";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import type {WASocket} from "baileys";
import {ConnectionService} from "../services/whatsapp-connector/connection-service";
import {SessionStore} from "../services/whatsapp-connector/session-store";
import {DestinationStore} from "../services/whatsapp-connector/destinations";
import {fetchGroupAvatar} from "../services/whatsapp-connector/group-avatar";

const png=new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG0kAAAAASUVORK5CYII=","base64"));
test("group avatar proxy accepts only bounded images from approved HTTPS origins",async()=>{
 let calls=0;
 const fetcher=async(_url:URL,options:RequestInit)=>{calls++;expect(options.redirect).toBe("error");return new Response(png);};
 expect((await fetchGroupAvatar("https://pps.whatsapp.net/photo",fetcher)).mime).toBe("image/png");
 for(const url of ["http://pps.whatsapp.net/a","https://whatsapp.net.evil.invalid/a","https://user@pps.whatsapp.net/a","https://127.0.0.1/a","https://pps.whatsapp.net:444/a"]){
  await expect(fetchGroupAvatar(url,fetcher)).rejects.toThrow("AVATAR_SOURCE_NOT_ALLOWED");
 }
 expect(calls).toBe(1);
 await expect(fetchGroupAvatar("https://pps.whatsapp.net/a",async()=>new Response("<svg/>"))).rejects.toThrow("AVATAR_NOT_AVAILABLE");
 await expect(fetchGroupAvatar("https://pps.whatsapp.net/a",async()=>new Response(new Uint8Array(262145)))).rejects.toThrow("AVATAR_TOO_LARGE");
});
test("managed community photos use Baileys previews, coalesce requests and isolate accounts",async()=>{
 const root=await mkdtemp(join(tmpdir(),"markbot-avatar-"));
 const actor={id:randomUUID(),role:"ADMIN" as const,name:"Admin"},other={...actor,id:randomUUID()};
 const ev=new EventEmitter();let queries=0,downloads=0;
 const socket={ev,user:{id:"123@s.whatsapp.net"},end(){},async groupFetchAllParticipating(){return {"a@g.us":{id:"a@g.us",subject:"Community",isCommunity:true,participants:[{id:"123@s.whatsapp.net",admin:"admin"}]},"b@g.us":{id:"b@g.us",subject:"Other group",participants:[{id:"456@s.whatsapp.net",admin:"admin"}]}}},async profilePictureUrl(jid:string,type:string){queries++;expect(jid).toBe("a@g.us");expect(type).toBe("preview");return "https://pps.whatsapp.net/photo";}} as unknown as WASocket;
 const service=new ConnectionService(new SessionStore(root),()=>socket,()=>true,new DestinationStore(),undefined,undefined,async()=>{downloads++;return {bytes:png,mime:"image/png"};});
 try{
  const link=await service.start(actor,{consent:true});ev.emit("connection.update",{connection:"open"});
  const deadline=Date.now()+2000;while(service.status(actor).status!=="CONNECTED"&&Date.now()<deadline)await Bun.sleep(20);
  const groups=await service.groups(actor,link.id!);expect(groups).toHaveLength(1);expect(groups[0].kind).toBe("COMMUNITY");
  const key=groups[0].key;
  await expect(service.groupAvatar(other,key,link.id!)).rejects.toThrow("NOT_CONNECTED");
  await expect(service.groupAvatar(actor,randomUUID(),link.id!)).rejects.toThrow("GROUP_NOT_AVAILABLE");
  const results=await Promise.all([service.groupAvatar(actor,key,link.id!),service.groupAvatar(actor,key,link.id!)]);
  for(const result of results){expect(result.headers.get("Content-Type")).toBe("image/png");expect(result.headers.get("Cache-Control")).toContain("no-store");expect(new Uint8Array(await result.arrayBuffer())).toEqual(png);}
  expect(queries).toBe(1);expect(downloads).toBe(1);
  await service.pause(actor,link.id!);
  await expect(service.groupAvatar(actor,key,link.id!)).rejects.toThrow("NOT_CONNECTED");
 }finally{await service.close();await rm(root,{recursive:true,force:true});}
});
