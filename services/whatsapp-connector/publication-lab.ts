import {all,one} from "../../packages/db";
import {requireThat} from "../../packages/domain";
import type {Market,Actor} from "../../packages/campaigns/market";
import type {ConnectionService} from "./connection-service";
export class PublicationLab{
 constructor(private market:Market,private connector:ConnectionService){connector.onLabReceipt=async(a,i,t,s)=>{if([2,3,4,5].includes(s))await market.db.query("UPDATE connector_lab_deliveries SET transport_status=GREATEST(COALESCE(transport_status,0),$4) WHERE admin_id=$1 AND identity_hash=$2 AND transport_id=$3",[a.id,i,t,s])}}
 async send(a:Actor,key:string,requestId:string,consent:boolean){
 this.market.role(a,"ADMIN");this.market.dev();requireThat(consent,"LAB_GROUP_CONSENT_REQUIRED",403);
 const identity=this.connector.selfIdentity(a);requireThat(identity,"NOT_CONNECTED");await this.connector.selectedDestination(a,key);
 const messageId=this.connector.newMessageId(a);
 const claim=await this.market.db.tx(async q=>{const existing=await one(q,"SELECT request_id,destination_key,identity_hash,transport_id,state,transport_status FROM connector_lab_deliveries WHERE admin_id=$1 AND request_id=$2",[a.id,requestId]);if(existing){requireThat(existing.destination_key===key&&existing.identity_hash===identity,"REQUEST_CONFLICT");return {existing}}const recent=await one(q,"SELECT request_id FROM connector_lab_deliveries WHERE admin_id=$1 AND identity_hash=$2 AND destination_key=$3 AND created_at>now()-interval '60 seconds'",[a.id,identity,key]);requireThat(!recent,"LAB_TEST_COOLDOWN",429);await q.query("INSERT INTO connector_lab_deliveries(admin_id,identity_hash,request_id,destination_key,transport_id,state) VALUES($1,$2,$3,$4,$5,'CLAIMED')",[a.id,identity,requestId,key,messageId]);return {existing:null}});
 if(claim.existing)return {...claim.existing,replayed:true};
 try{await this.connector.sendSelectedTest(a,identity,key,messageId);await this.market.db.query("UPDATE connector_lab_deliveries SET state='SUBMITTED' WHERE admin_id=$1 AND request_id=$2",[a.id,requestId]);return {requestId,transportId:messageId,state:"SUBMITTED",verifiedPublication:false}}catch{await this.market.db.query("UPDATE connector_lab_deliveries SET state='UNCERTAIN' WHERE admin_id=$1 AND request_id=$2",[a.id,requestId]);return {requestId,state:"UNCERTAIN",verifiedPublication:false}}
 }
 async list(a:Actor){this.market.role(a,"ADMIN");const identity=this.connector.selfIdentity(a);requireThat(identity,"NOT_CONNECTED");return all(this.market.db,"SELECT request_id,destination_key,transport_id,state,transport_status,created_at FROM connector_lab_deliveries WHERE admin_id=$1 AND identity_hash=$2 ORDER BY created_at DESC LIMIT 50",[a.id,identity])}
}
