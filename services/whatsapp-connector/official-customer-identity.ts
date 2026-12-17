import {createHmac,randomBytes} from "node:crypto";
import {all,one,type Database,type Query} from "../../packages/db";
import {hash,id,requireThat} from "../../packages/domain";
import {verifiedBrazilPhone} from "../../packages/domain/brazil-phone";
import type {Actor} from "../../packages/campaigns/market";
import {MARKBOT_OFFICIAL_PHONE} from "../../packages/domain/official-contact";

/** Only a phone proven by the official socket or a completed pairing can be used. */
export class OfficialCustomerIdentity {
 constructor(private db:Database,private key:Buffer){}
 private digest(phone:string){requireThat(verifiedBrazilPhone(phone)===phone,"UNVERIFIED_CUSTOMER_PHONE",403);return createHmac("sha256",this.key).update("markbot:customer:"+phone).digest("hex");}
 private transaction<T>(scope:string,fn:(q:Query)=>Promise<T>){return this.db.scopedTx?this.db.scopedTx(scope,fn):this.db.tx(fn);}
 async resolve(phone:string):Promise<{actor:Actor;identity:string;advertiserId:string}>{
  const digest=this.digest(phone),identity=hash("official-customer:"+digest);
  const row=await this.transaction("official-customer:"+digest,async q=>{
   const existing=await one(q,"SELECT virtual_admin_id,advertiser_id FROM official_advertiser_identities WHERE phone_digest=$1 FOR UPDATE",[digest]);
   if(existing)return existing;
   const adminId=id(),advertiserId=id();
   await q.query("INSERT INTO users(id,name,role,token_hash,active,verified_at) VALUES($1,'Anunciante via WhatsApp','ADMIN',$2,true,now())",[adminId,hash(randomBytes(32).toString("hex"))]);
   await q.query("INSERT INTO users(id,name,role,token_hash,active,verified_at) VALUES($1,'Anunciante WhatsApp','ADVERTISER',$2,true,now())",[advertiserId,hash(randomBytes(32).toString("hex"))]);
   await q.query("INSERT INTO ai_advertiser_profiles(admin_id,advertiser_id) VALUES($1,$2)",[adminId,advertiserId]);
   await q.query("INSERT INTO official_advertiser_identities(phone_digest,virtual_admin_id,advertiser_id) VALUES($1,$2,$3)",[digest,adminId,advertiserId]);
   await q.query("INSERT INTO self_chat_consent(admin_id,identity_hash,enabled) VALUES($1,$2,true)",[adminId,identity]);
   await q.query("INSERT INTO ai_flow_preferences(admin_id,identity_hash,enabled) VALUES($1,$2,true)",[adminId,identity]);
   return {virtual_admin_id:adminId,advertiser_id:advertiserId};
  });
  return {actor:{id:row.virtual_admin_id,role:"ADMIN",name:"Anunciante WhatsApp"},identity,advertiserId:row.advertiser_id};
 }
 /** Pairing is verified by the separate WhatsApp handshake, never by typed phone. */
 async attachPairedAdmin(admin:Actor,phone:string){
  requireThat(admin.role==="ADMIN","FORBIDDEN",403);const digest=this.digest(phone);
  if(phone===MARKBOT_OFFICIAL_PHONE)return false;
  return this.transaction("official-customer:"+digest,async q=>{
   let visitor=await one(q,"SELECT virtual_admin_id,advertiser_id FROM official_advertiser_identities WHERE phone_digest=$1 FOR UPDATE",[digest]);
   const existing=await one(q,"SELECT advertiser_id FROM ai_advertiser_profiles WHERE admin_id=$1 FOR UPDATE",[admin.id]);
   if(!visitor){
    const virtualId=id(),advertiserId=existing?.advertiser_id??id(),identity=hash("official-customer:"+digest);
    await q.query("INSERT INTO users(id,name,role,token_hash,active,verified_at) VALUES($1,'Anunciante via WhatsApp','ADMIN',$2,true,now())",[virtualId,hash(randomBytes(32).toString("hex"))]);
    if(!existing){
     await q.query("INSERT INTO users(id,name,role,token_hash,active,verified_at) VALUES($1,'Anunciante WhatsApp','ADVERTISER',$2,true,now())",[advertiserId,hash(randomBytes(32).toString("hex"))]);
     await q.query("INSERT INTO ai_advertiser_profiles(admin_id,advertiser_id) VALUES($1,$2)",[admin.id,advertiserId]);
    }
    await q.query("INSERT INTO ai_advertiser_profiles(admin_id,advertiser_id) VALUES($1,$2)",[virtualId,advertiserId]);
    await q.query("INSERT INTO official_advertiser_identities(phone_digest,virtual_admin_id,advertiser_id,linked_at) VALUES($1,$2,$3,now())",[digest,virtualId,advertiserId]);
    await q.query("INSERT INTO self_chat_consent(admin_id,identity_hash,enabled) VALUES($1,$2,true)",[virtualId,identity]);
    await q.query("INSERT INTO ai_flow_preferences(admin_id,identity_hash,enabled) VALUES($1,$2,true)",[virtualId,identity]);
    return true;
   }
   if(existing&&existing.advertiser_id!==visitor.advertiser_id){
    // Merge only this authenticated customer's own advertiser history.
    const other=await all(q,"SELECT phone_digest FROM official_advertiser_identities WHERE advertiser_id=$1 AND phone_digest<>$2",[existing.advertiser_id,digest]);
    requireThat(!other.length,"ADVERTISER_IDENTITY_CONFLICT",409);
    await q.query("UPDATE campaigns SET advertiser_id=$1 WHERE advertiser_id=$2",[visitor.advertiser_id,existing.advertiser_id]);
    await q.query("INSERT INTO media(ref,user_id,kind,mime,bytes,created_at) SELECT ref,$1,kind,mime,bytes,created_at FROM media WHERE user_id=$2 ON CONFLICT DO NOTHING",[visitor.advertiser_id,existing.advertiser_id]);
    await q.query("UPDATE ai_advertiser_profiles SET advertiser_id=$1 WHERE advertiser_id=$2",[visitor.advertiser_id,existing.advertiser_id]);
   }
   if(!existing)await q.query("INSERT INTO ai_advertiser_profiles(admin_id,advertiser_id) VALUES($1,$2)",[admin.id,visitor.advertiser_id]);
   await q.query("UPDATE official_advertiser_identities SET linked_at=now() WHERE phone_digest=$1",[digest]);
   return true;
  });
 }
}
