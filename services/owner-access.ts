// Owner is an additional capability, not a replacement for marketplace roles.
export function isOwner(actor:{id:string;role:string},configuredId?:string):boolean{
 return !!configuredId&&actor.role==='ADMIN'&&actor.id===configuredId;
}
type WhatsAppIdentity={id?:string;lid?:string;phoneNumber?:string};
export function ownerPhoneMatches(phone:string|undefined,identity:WhatsAppIdentity|null|undefined):boolean{
 if(!phone||!/^\d{8,15}$/.test(phone)||!identity)return false;
 const verified=(value:string|undefined)=>typeof value==="string"&&value.replace(/:\d+@/,"@")===phone+"@s.whatsapp.net";
 return verified(identity.id)||verified(identity.phoneNumber)||identity.phoneNumber===phone;
}
export function ownWhatsAppLid(identity:WhatsAppIdentity|null|undefined){
 for(const value of [identity?.lid,identity?.id]){
  const normalized=value?.replace(/:\d+@/,"@");
  if(normalized&&/^\d+@(?:hosted\.)?lid$/.test(normalized))return normalized;
 }
}
export function savedOwnerPhoneMatches(phone:string,identity:WhatsAppIdentity|null|undefined,keys:Record<string,unknown>){
 if(ownerPhoneMatches(phone,identity))return true;
 const lid=ownWhatsAppLid(identity);
 return !!lid&&keys["lid-mapping:"+lid.split("@")[0]+"_reverse"]===phone;
}
