import {createCipheriv,createDecipheriv,randomBytes} from "node:crypto";
import {mkdir,readFile,readdir,writeFile,rename,rm,open} from "node:fs/promises";
import {join} from "node:path";
import {BufferJSON,initAuthCreds,proto,type AuthenticationState,type SignalDataTypeMap} from "baileys";
import {requireThat} from "../../packages/domain";
type Saved={creds:AuthenticationState["creds"];keys:Record<string,unknown>};
export interface SealedStorage{
 key:Buffer;
 list(owner:string):Promise<string[]>;
 read(owner:string,connectionId:string):Promise<Buffer|null>;
 write(owner:string,connectionId:string,blob:Buffer):Promise<void>;
 remove(owner:string,connectionId:string):Promise<void>;
 setResumeEnabled?(owner:string,connectionId:string,enabled:boolean):Promise<void>;
}
export class SessionStore {
 private key?:Buffer;
 constructor(private root=process.env.CONNECTOR_DIR??".data/connector",private storage?:SealedStorage){}
 get legacyFirst(){return !this.storage;}
 async setResumeEnabled(owner:string,connectionId:string,enabled:boolean){this.file(owner,connectionId);await this.storage?.setResumeEnabled?.(owner,connectionId,enabled);}
 private file(owner:string,connectionId?:string){requireThat(/^[a-f0-9-]{36}$/.test(owner),"INVALID_OWNER");if(!connectionId||connectionId==="legacy")return join(this.root,owner+".sealed");requireThat(/^[a-f0-9-]{36}$/.test(connectionId),"INVALID_CONNECTION");return join(this.root,owner+"."+connectionId+".sealed")}
 private aad(owner:string,connectionId?:string){return Buffer.from(connectionId&&connectionId!=="legacy"?owner+":"+connectionId:owner)}
 async list(owner:string):Promise<string[]>{
  requireThat(/^[a-f0-9-]{36}$/.test(owner),"INVALID_OWNER");
  if(this.storage)return this.storage.list(owner);
  let entries:string[];try{entries=await readdir(this.root)}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return [];throw e}
  const out:string[]=[];
  for(const name of entries){
   if(name===owner+".sealed")out.push("legacy");
   else if(name.startsWith(owner+".")&&name.endsWith(".sealed")){const cid=name.slice(owner.length+1,-7);if(/^[a-f0-9-]{36}$/.test(cid))out.push(cid);}
  }
  return out;
 }
 private async secret(){if(this.storage){requireThat(this.storage.key.length===32,"SESSION_STORE_UNREADABLE");return this.storage.key;}if(this.key)return this.key;await mkdir(this.root,{recursive:true,mode:0o700});const path=join(this.root,"master.key");try{await writeFile(path,randomBytes(32),{flag:"wx",mode:0o600})}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e}const key=await readFile(path);requireThat(key.length===32,"SESSION_STORE_UNREADABLE");return this.key=key}
 async load(owner:string,connectionId?:string):Promise<Saved|null>{
  let cid=connectionId;
  if(!cid){const ids=await this.list(owner);cid=ids.includes("legacy")?"legacy":ids[0];if(!cid)return null;}
  const path=this.file(owner,cid);let b:Buffer|null;try{b=this.storage?await this.storage.read(owner,cid):await readFile(path)}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return null;throw e}if(!b)return null;requireThat(b.length>28,"SESSION_STORE_UNREADABLE");const d=createDecipheriv("aes-256-gcm",await this.secret(),b.subarray(0,12));d.setAAD(this.aad(owner,cid));d.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString("utf8"),BufferJSON.reviver)
 }
 async save(owner:string,state:Saved,connectionId?:string){const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",await this.secret(),iv);c.setAAD(this.aad(owner,connectionId));const enc=Buffer.concat([c.update(JSON.stringify(state,BufferJSON.replacer)),c.final()]);const path=this.file(owner,connectionId),blob=Buffer.concat([iv,c.getAuthTag(),enc]);if(this.storage){await this.storage.write(owner,connectionId??"legacy",blob);return}const temp=path+"."+randomBytes(8).toString("hex")+".tmp";try{const file=await open(temp,"wx",0o600);try{await file.writeFile(blob);await file.sync()}finally{await file.close()}await rename(temp,path)}finally{await rm(temp,{force:true}).catch(()=>{})}}
 async remove(owner:string,connectionId?:string){const path=this.file(owner,connectionId);if(this.storage)await this.storage.remove(owner,connectionId??"legacy");else await rm(path,{force:true})}
 async sealPix(owner:string,value:string){const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",await this.secret(),iv);c.setAAD(Buffer.from("pix:"+owner));return Buffer.concat([iv,c.update(value,"utf8"),c.final(),c.getAuthTag()]).toString("base64")}
 async auth(owner:string,resume:boolean,connectionId?:string){
 const saved=resume?await this.load(owner,connectionId):null;requireThat(!resume||saved,"NO_SAVED_SESSION",404);
 const state:Saved=saved??{creds:initAuthCreds(),keys:{}};
 let enabled=resume;let pending:Promise<void>|null=null;let closed=false;let revision=0,savedRevision=0;
 const flushTo=async(target:number)=>{while(savedRevision<target){if(!pending){const at=revision;const snapshot=JSON.parse(JSON.stringify(state,BufferJSON.replacer),BufferJSON.reviver) as Saved;pending=this.save(owner,snapshot,connectionId).then(()=>{savedRevision=at}).finally(()=>{pending=null})}await pending}};
 const persist=()=>{if(!enabled||closed)return Promise.resolve();return flushTo(++revision)};
 const auth:AuthenticationState={creds:state.creds,keys:{async get<T extends keyof SignalDataTypeMap>(type:T,ids:string[]){const out:Record<string,SignalDataTypeMap[T]>={};for(const id of ids){let v=state.keys[type+":"+id];if(type==="app-state-sync-key"&&v)v=proto.Message.AppStateSyncKeyData.fromObject(v as object);if(v!=null)out[id]=v as SignalDataTypeMap[T]}return out},async set(data){for(const [type,values] of Object.entries(data))for(const [id,v] of Object.entries(values??{})){const key=type+":"+id;if(v==null)delete state.keys[key];else state.keys[key]=v}await persist()},async clear(){state.keys={};await persist()}}};
 return {auth,update:async(data:Partial<AuthenticationState["creds"]>)=>{Object.assign(state.creds,data);await persist()},activate:async()=>{enabled=true;await persist()},flush:async()=>{if(enabled)await flushTo(revision)},close:async()=>{closed=true;if(enabled)await flushTo(revision).catch(()=>{})}};
 }
}

