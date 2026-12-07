import {open,readFile,link,unlink,mkdir,stat} from "node:fs/promises";
import {dirname} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import {sealBackup,openBackup} from "./backup-envelope";
const MAX=128*1024*1024;
export type BackupEntry={name:string;bytes:Uint8Array};
// Bounded, versioned archive. Names are identifiers, never filesystem paths.
export function packBackup(entries:BackupEntry[]){
 if(entries.length>10000||new Set(entries.map(e=>e.name)).size!==entries.length)throw Error("BACKUP_ENTRIES");
 let size=0;
 const data=entries.map(e=>{
  if(!/^[a-zA-Z0-9._-]{1,128}$/.test(e.name)||e.name==="."||e.name==="..")throw Error("BACKUP_ENTRY_NAME");
  size+=e.bytes.byteLength;if(size>MAX)throw Error("BACKUP_SIZE");
  return {name:e.name,size:e.bytes.byteLength,sha256:createHash("sha256").update(e.bytes).digest("hex"),data:Buffer.from(e.bytes).toString("base64")};
 });
 return Buffer.from(JSON.stringify({version:1,entries:data}));
}
export function unpackBackup(data:Uint8Array):BackupEntry[]{
 if(data.byteLength>MAX*2)throw Error("BACKUP_SIZE");
 const archive=JSON.parse(Buffer.from(data).toString("utf8"));
 if(archive.version!==1||!Array.isArray(archive.entries)||archive.entries.length>10000)throw Error("BACKUP_FORMAT");
 const seen=new Set<string>();let size=0;
 return archive.entries.map((e:any)=>{
  if(typeof e.name!=="string"||!(/^[a-zA-Z0-9._-]{1,128}$/.test(e.name))||e.name==="."||e.name===".."||seen.has(e.name)||typeof e.data!=="string")throw Error("BACKUP_ENTRY_NAME");
  seen.add(e.name);
  const bytes=Buffer.from(e.data,"base64");size+=bytes.length;
  if(size>MAX||bytes.length!==e.size||createHash("sha256").update(bytes).digest("hex")!==e.sha256)throw Error("BACKUP_INTEGRITY");
  return {name:e.name,bytes};
 });
}
// No silent overwrite; fsync before atomically publishing a complete archive.
export async function saveBackup(path:string,entries:BackupEntry[],key:Uint8Array){
 await mkdir(dirname(path),{recursive:true,mode:0o700});
 const temp=path+"."+randomUUID()+".tmp",payload=sealBackup(packBackup(entries),key);
 try{
  const f=await open(temp,"wx",0o600);
  try{await f.writeFile(payload);await f.sync();}finally{await f.close();}
  await link(temp,path);
 }finally{await unlink(temp).catch(()=>{});}
 return payload.byteLength;
}
export async function loadBackup(path:string,key:Uint8Array){
 const info=await stat(path);if(!info.isFile()||info.size>MAX*2+32)throw Error("BACKUP_SIZE");
 return unpackBackup(openBackup(await readFile(path),key));
}
