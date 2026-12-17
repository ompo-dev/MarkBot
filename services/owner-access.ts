// Owner is an additional capability, not a replacement for marketplace roles.
export function isOwner(actor:{id:string;role:string},configuredId?:string):boolean{
 return !!configuredId&&actor.role==='ADMIN'&&actor.id===configuredId;
}
type WhatsAppIdentity={id?:string;lid?:string;phoneNumber?:string};
const phoneFromJid=(jid:string|undefined)=>/^(\d{8,15})(?::\d+)?@s\.whatsapp\.net$/.exec(jid??"")?.[1];
function matchesVerifiedPhone(configured:string,verified:unknown){
 if(!/^\d{8,15}$/.test(configured))return false;
 if(verified===configured)return true;
 // WhatsApp can retain the pre-migration Brazilian mobile identifier.
 // Compare the complete country code, area code and legacy mobile number.
 const mobile=/^(55[1-9]\d)9([89]\d{7})$/.exec(configured);
 return !!mobile&&verified===mobile[1]+mobile[2];
}
export function ownerPhoneMatches(phone:string|undefined,identity:WhatsAppIdentity|null|undefined):boolean{
 if(!phone||!identity)return false;
 return matchesVerifiedPhone(phone,phoneFromJid(identity.id))||
  matchesVerifiedPhone(phone,phoneFromJid(identity.phoneNumber)??identity.phoneNumber);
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
 return !!lid&&matchesVerifiedPhone(phone,keys["lid-mapping:"+lid.split("@")[0]+"_reverse"]);
}
