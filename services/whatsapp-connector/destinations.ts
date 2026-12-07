import type {Database} from "../../packages/db";
import {all} from "../../packages/db";
import {hash} from "../../packages/domain";
import type {GroupMetadata,Contact} from "baileys";
import {jidNormalizedUser} from "baileys";
export type DestinationKind="GROUP"|"COMMUNITY"|"COMMUNITY_SUBGROUP"|"COMMUNITY_ANNOUNCEMENTS"|"CHANNEL";
export type Destination={id:string;name:string;members:number;kind:DestinationKind};
export function groupDestination(g:GroupMetadata,user?:Contact):Destination|null{
 if(!user||!g.id.endsWith("@g.us"))return null;
 const own=new Set([user.id,user.lid,user.phoneNumber].filter(Boolean).map(v=>jidNormalizedUser(v)));
 if(!g.participants.some(p=>(p.admin==="admin"||p.admin==="superadmin"||p.isAdmin||p.isSuperAdmin)&&[p.id,p.lid,p.phoneNumber].filter(Boolean).some(v=>own.has(jidNormalizedUser(v)))))return null;
 return {id:g.id,name:g.subject,members:Math.max(0,g.size??g.participants.length),kind:g.isCommunityAnnounce?"COMMUNITY_ANNOUNCEMENTS":g.isCommunity?"COMMUNITY":g.linkedParent?"COMMUNITY_SUBGROUP":"GROUP"};
}
export function destinationKey(owner:string,identity:string,jid:string){const h=hash(owner+":"+identity+":"+jid);return h.slice(0,8)+"-"+h.slice(8,12)+"-4"+h.slice(13,16)+"-a"+h.slice(17,20)+"-"+h.slice(20,32)}
export class DestinationStore {
 private memory=new Map<string,Map<string,Destination>>();
 constructor(private db?:Database){}
 private scope(a:string,i:string){return a+":"+i}
 async load(a:string,i:string):Promise<Map<string,Destination>>{
 if(!this.db)return new Map(this.memory.get(this.scope(a,i)));
 return new Map((await all(this.db,"SELECT destination_key,external_id,name,members,kind FROM connector_destinations WHERE admin_id=$1 AND identity_hash=$2",[a,i])).map(r=>[r.destination_key,{id:r.external_id,name:r.name,members:r.members,kind:r.kind}]));
 }
 async select(a:string,i:string,key:string,d:Destination){
 if(this.db)await this.db.query("INSERT INTO connector_destinations(admin_id,identity_hash,destination_key,external_id,name,members,kind) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(admin_id,identity_hash,destination_key) DO UPDATE SET name=excluded.name,members=excluded.members,kind=excluded.kind",[a,i,key,d.id,d.name,d.members,d.kind]);
 else{const m=await this.load(a,i);m.set(key,d);this.memory.set(this.scope(a,i),m)}
 }
 async remove(a:string,i:string,key:string){
 if(this.db)await this.db.tx(async q=>{const rows=await all(q,"DELETE FROM connector_destinations WHERE admin_id=$1 AND identity_hash=$2 AND destination_key=$3 RETURNING external_id",[a,i,key]);for(const r of rows)await q.query("UPDATE destinations SET state='PAUSED',consent_revision=consent_revision+1 WHERE admin_id=$1 AND external_id=$2 AND state IN ('ACTIVE','PENDING')",[a,"wa-sandbox:"+hash(r.external_id)])});
 else this.memory.get(this.scope(a,i))?.delete(key);
 }
 async clear(a:string,identity?:string){if(this.db)await this.db.tx(async q=>{const rows=identity?await all(q,"DELETE FROM connector_destinations WHERE admin_id=$1 AND identity_hash=$2 RETURNING external_id",[a,identity]):await all(q,"DELETE FROM connector_destinations WHERE admin_id=$1 RETURNING external_id",[a]);for(const r of rows)await q.query("UPDATE destinations SET state='PAUSED',consent_revision=consent_revision+1 WHERE admin_id=$1 AND external_id=$2 AND state IN ('ACTIVE','PENDING')",[a,"wa-sandbox:"+hash(r.external_id)])});else if(identity)this.memory.delete(this.scope(a,identity));else for(const k of this.memory.keys())if(k.startsWith(a+":"))this.memory.delete(k)}
}

