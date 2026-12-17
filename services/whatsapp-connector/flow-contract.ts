import {z} from "zod";
import {Category,Geo,Rules} from "../../packages/domain";
import {formats,type AdFormat} from "./ad-formats";

export const adContracts:Record<AdFormat,string[]>={
 TEXT:["text"],IMAGE:["text","image"],VIDEO:["text","video"],
 BUTTONS:["text","actions (1–3 labels, max 20 characters)"],
 LIST:["text","actions (1–10 labels, max 24 characters)"],
 CTA:["text","link (HTTPS) or explicitly supplied copy code"],CAROUSEL:["carouselCount (2–5)","cardTexts (max 160 characters each)","media (one per card, same type)","cardLinks (HTTPS, one per card)","cardLabels (button text, max 20 characters each)"]
};
export const adSchemaGuide=formats.map(f=>({id:f.id,label:f.label,required:adContracts[f.id]}));
// A native CTA carries its own destination. Keep distinct URLs in the copy.
export function withoutCtaUrl(text:string,link:string):string{
 const key=(value:string)=>{try{const u=new URL(value);u.hash="";return u.href.replace(/\/$/,"");}catch{return value}};
 const destination=key(link);
 const label=/^\s*(?:[📲🔗👉🌐]\s*)?(?:(?:instagram|link(?: de compra)?|site|acesse|visite(?: nosso)? instagram|comprar agora)\s*:?\s*)?[*_\s:.-]*$/iu;
 const lines:string[]=[];
 for(const line of text.split("\n")){
  let removed=false;
  const result=line.replace(/https?:\/\/[^\s<>]+/gi,raw=>{
   const url=raw.replace(/[.,;!?\)\]]+$/,"");
   if(key(url)!==destination)return raw;
   removed=true;return "";
  });
  if(removed&&label.test(result)){if(lines.length&&label.test(lines.at(-1)!)&&lines.at(-1)!.trim())lines.pop();continue;}
  lines.push(removed?result.replace(/[ \t]*(?:instagram|link(?: de compra)?|site)\s*:\s*$/i,"").replace(/[ \t]+([,.!?;:])/g,"$1").trimEnd():result);
 }
 return lines.join("\n").replace(/\n{3,}/g,"\n\n").trim();
}
type CreativeFields={
 adFormat?:AdFormat|null;text?:string;link?:string|null;ctaCopyCode?:string;media?:{kind:string}[];actions?:string[];buttonPlan?:{type:string;label:string;url?:string|null;code?:string|null}[];
 carouselCount?:number;cardTexts?:string[];cardLinks?:string[];cardLabels?:string[]
};
export function nextCreativeField(d:CreativeFields|null,expectedMedia?:string,requireCardLabels=false):{step:string;card?:number}{
 if(!d?.adFormat)return {step:"FORMATS"};
 const media=d.media??[];
 if(d.adFormat==="CAROUSEL"){
  const n=d.carouselCount??0;
  if(n<2||n>5||n<media.length||n<(d.cardTexts?.length??0))return {step:"CARD_COUNT"};
  for(let card=0;card<n;card++){
   if(!d.cardTexts?.[card])return {step:"CARD_TEXT",card};
   if(!media[card])return {step:"CARD_MEDIA",card};
   if(!d.cardLinks?.[card])return {step:"CARD_LINK",card};
   if(requireCardLabels&&!d.cardLabels?.[card])return {step:"CARD_LABEL",card};
  }
  if(media.length!==n||!media.every(m=>m.kind===media[0].kind))return {step:"MEDIA"};
  return {step:"REVIEW"};
 }
 if(!d.text)return {step:"TEXT"};
 const kind=d.adFormat==="IMAGE"||d.adFormat==="VIDEO"?d.adFormat:d.adFormat==="CTA"?expectedMedia:undefined;
 if(kind&&(media.length!==1||media[0]?.kind!==kind))return {step:"MEDIA"};
 if(d.adFormat==="CTA"&&d.buttonPlan?.length){if(d.buttonPlan.some(b=>b.type==="URL"&&!b.url||b.type==="COPY"&&!b.code))return {step:"LINK"};}
 else if(d.adFormat==="CTA"&&!d.link&&!d.ctaCopyCode)return {step:"LINK"};
 if((d.adFormat==="BUTTONS"||d.adFormat==="LIST")&&!d.actions?.length)return {step:"ACTIONS"};
 return {step:"REVIEW"};
}
export function nextCampaignField(d:{category?:unknown;date?:unknown;localTime?:unknown;geo?:object;budgetCents?:number|null;desiredAudience?:number|null},askGeo:boolean){
 if(!d.category)return "CATEGORY";
 if(!d.date)return "DATE";
 if(!d.localTime)return "TIME";
 if(askGeo&&!Object.keys(d.geo??{}).length)return "GEO";
 if(!d.budgetCents&&!d.desiredAudience)return "PRICE";
 return "FINAL";
}
export const operationKinds=["CREATE_AD","LIST_ADS","AD_DATA","VIEW_AD","EDIT_AD","STATUS","GROUPS","ENROLL_GROUP","EDIT_RULES","PAUSE_GROUP","DESELECT_GROUP","BALANCE","OFFERS","INVENTORY"] as const;
export const operationSchema=z.object({
 role:z.enum(["ADVERTISER","ADMIN"]).nullish().catch(null),
 intent:z.enum(operationKinds).nullish().catch(null),
 groupName:z.string().trim().min(1).max(120).nullish().catch(null),
 campaignName:z.string().trim().min(1).max(120).nullish().catch(null),
 category:Category.nullish().catch(null),geo:Geo.nullish().catch(null),
 days:Rules.shape.days.nullish().catch(null),
 startHour:Rules.shape.startHour.nullish().catch(null),endHour:Rules.shape.endHour.nullish().catch(null),
 autoApprove:z.boolean().nullish().catch(null),
 weeklyLimit:Rules.shape.weeklyLimit.nullish().catch(null),
 minPayoutCents:Rules.shape.minPayoutCents.nullish().catch(null)
});
export type OperationFields=z.infer<typeof operationSchema>;
export const operationRole=(intent:NonNullable<OperationFields["intent"]>)=>["CREATE_AD","LIST_ADS","AD_DATA","VIEW_AD","EDIT_AD","STATUS"].includes(intent)?"ADVERTISER":"ADMIN";
export const enrollmentFields=["category","geo","days","startHour","endHour","autoApprove"] as const;
export function nextEnrollment(ctx:Record<string,unknown>){
 if(ctx.category==null)return "ENROLL_CATEGORY";
 if(ctx.geo==null)return "ENROLL_GEO";
 if(!Array.isArray(ctx.days)||!ctx.days.length)return "ENROLL_DAYS";
 if(typeof ctx.startHour!=="number"||typeof ctx.endHour!=="number"||ctx.startHour>=ctx.endHour)return "ENROLL_HOURS";
 if(typeof ctx.autoApprove!=="boolean")return "ENROLL_APPROVAL";
 return "PIX_KEY";
}
export function mergeEnrollment(ctx:Record<string,unknown>,fields:OperationFields){
 for(const key of enrollmentFields){const value=fields[key];if(value!=null)ctx[key]=value;}
 if(Array.isArray(ctx.days))ctx.days=[...new Set(ctx.days)].sort();
}
