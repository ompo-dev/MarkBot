import {z} from "zod";

const ddd=/^(?:1[1-9]|2[12478]|3[1-578]|4[1-9]|5[1345]|6[1-9]|7[134579]|8[1-9]|9[1-9])$/;
const allowed=/^\+?[\d\s().-]+$/;
export const BRAZIL_PHONE_ERROR="Informe um DDD válido e o número brasileiro (+55).";
function national(value:string){
 const raw=value.trim();if(!raw||!allowed.test(raw))return null;
 const digits=raw.replace(/\D/g,"");
 if(raw.startsWith("+"))return digits.startsWith("55")?digits.slice(2):null;
 if(digits.length>11)return digits.startsWith("55")?digits.slice(2):null;
 return digits;
}
// Brazilian mobile (nine digits) or fixed-line (eight digits). No silent
// country substitution, truncation or insertion of a guessed subscriber digit.
export const BrazilPhone=z.string().max(40).transform((value,ctx)=>{
 const local=national(value);
 if(!local||!ddd.test(local.slice(0,2))||!/^(?:9\d{8}|[2-5]\d{7})$/.test(local.slice(2))){
  ctx.addIssue({code:"custom",message:BRAZIL_PHONE_ERROR});return z.NEVER;
 }
 return "55"+local;
});
export function parseBrazilPhone(value:string){const parsed=BrazilPhone.safeParse(value);return parsed.success?parsed.data:null;}
export function formatBrazilPhoneInput(value:string){
 if(!value.trim())return "+55";
 const local=national(value);
 if(local===null||local.length>11)return value; // keep invalid paste visible
 if(!local)return "+55";
 const area=local.slice(0,2),subscriber=local.slice(2);
 if(!subscriber)return "+55 ("+area;
 const split=subscriber.startsWith("9")?5:4;
 return "+55 ("+area+") "+subscriber.slice(0,split)+(subscriber.length>split?"-"+subscriber.slice(split):"");
}
// Only for a phone identifier obtained from an authenticated WhatsApp socket.
// Older Brazilian mobile JIDs can omit the ninth digit; never apply this to
// an arbitrary browser number or to a LID.
export function verifiedBrazilPhone(value:string|undefined){
 const digits=/^(55\d{10,11})(?::\d+)?@s\.whatsapp\.net$/.exec(value??"")?.[1]??(/^55\d{10,11}$/.test(value??"")?value:null);
 if(!digits)return null;
 const legacy=/^(55\d{2})([6-9]\d{7})$/.exec(digits);
 return parseBrazilPhone(legacy?legacy[1]+"9"+legacy[2]:digits);
}
