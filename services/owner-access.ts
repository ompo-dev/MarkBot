// Owner is an additional capability, not a replacement for marketplace roles.
export function isOwner(actor:{id:string;role:string},configuredId?:string):boolean{
 return !!configuredId&&actor.role==='ADMIN'&&actor.id===configuredId;
}
export function ownerPhoneMatches(phone:string|undefined,identity:{id?:string;phoneNumber?:string}|null|undefined):boolean{
 if(!phone||!/^\d{8,15}$/.test(phone)||!identity)return false;
 const verified=(value:string|undefined)=>typeof value==="string"&&value.replace(/:\d+@/,"@")===phone+"@s.whatsapp.net";
 return verified(identity.id)||verified(identity.phoneNumber)||identity.phoneNumber===phone;
}
