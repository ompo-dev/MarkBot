import {createCipheriv,createDecipheriv,randomBytes} from "node:crypto";
import {mkdir,readFile,writeFile,rename,rm} from "node:fs/promises";
import {join} from "node:path";
import {BufferJSON,initAuthCreds,proto,type AuthenticationState,type SignalDataTypeMap} from "baileys";
import {requireThat} from "../../packages/domain";
type Saved={creds:AuthenticationState["creds"];keys:Record<string,unknown>};
export class SessionStore {
 private key?:Buffer;
 constructor(private root=process.env.CONNECTOR_DIR??".data/connector"){}
 private file(owner:string){requireThat(/^[a-f0-9-]{36}$/.test(owner),"INVALID_OWNER");return join(this.root,owner+".sealed")}
 private async secret(){if(this.key)return this.key;await mkdir(this.root,{recursive:true,mode:0o700});const path=join(this.root,"master.key");try{await writeFile(path,randomBytes(32),{flag:"wx",mode:0o600})}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e}const key=await readFile(path);requireThat(key.length===32,"SESSION_STORE_UNREADABLE");return this.key=key}
 async load(owner:string):Promise<Saved|null>{let b:Buffer;try{b=await readFile(this.file(owner))}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return null;throw e}requireThat(b.length>28,"SESSION_STORE_UNREADABLE");const d=createDecipheriv("aes-256-gcm",await this.secret(),b.subarray(0,12));d.setAAD(Buffer.from(owner));d.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString("utf8"),BufferJSON.reviver)}
 async save(owner:string,state:Saved){const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",await this.secret(),iv);c.setAAD(Buffer.from(owner));const enc=Buffer.concat([c.update(JSON.stringify(state,BufferJSON.replacer)),c.final()]);const path=this.file(owner),temp=path+"."+randomBytes(8).toString("hex")+".tmp";await writeFile(temp,Buffer.concat([iv,c.getAuthTag(),enc]),{mode:0o600,flag:"wx"});await rename(temp,path)}
 async remove(owner:string){await rm(this.file(owner),{force:true})}
 async sealPix(owner:string,value:string){const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",await this.secret(),iv);c.setAAD(Buffer.from("pix:"+owner));return Buffer.concat([iv,c.update(value,"utf8"),c.final(),c.getAuthTag()]).toString("base64")}
 async auth(owner:string,resume:boolean){
 const saved=resume?await this.load(owner):null;requireThat(!resume||saved,"NO_SAVED_SESSION",404);
 const state:Saved=saved??{creds:initAuthCreds(),keys:{}};
 let enabled=resume;let pending:Promise<void>|null=null;let closed=false;let revision=0,savedRevision=0;
 const flushTo=async(target:number)=>{while(savedRevision<target){if(!pending){const at=revision;const snapshot=JSON.parse(JSON.stringify(state,BufferJSON.replacer),BufferJSON.reviver) as Saved;pending=this.save(owner,snapshot).then(()=>{savedRevision=at}).finally(()=>{pending=null})}await pending}};
 const persist=()=>{if(!enabled||closed)return Promise.resolve();return flushTo(++revision)};
 const auth:AuthenticationState={creds:state.creds,keys:{async get<T extends keyof SignalDataTypeMap>(type:T,ids:string[]){const out:Record<string,SignalDataTypeMap[T]>={};for(const id of ids){let v=state.keys[type+":"+id];if(type==="app-state-sync-key"&&v)v=proto.Message.AppStateSyncKeyData.fromObject(v as object);if(v!=null)out[id]=v as SignalDataTypeMap[T]}return out},async set(data){for(const [type,values] of Object.entries(data))for(const [id,v] of Object.entries(values??{})){const key=type+":"+id;if(v==null)delete state.keys[key];else state.keys[key]=v}await persist()},async clear(){state.keys={};await persist()}}};
 return {auth,update:async(data:Partial<AuthenticationState["creds"]>)=>{Object.assign(state.creds,data);await persist()},activate:async()=>{enabled=true;await persist()},close:async()=>{closed=true;if(enabled)await flushTo(revision).catch(()=>{})}};
 }
}

