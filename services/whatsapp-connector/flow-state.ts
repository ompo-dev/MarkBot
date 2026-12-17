// A conversation step is navigation, never a commercial status or proof of approval.
export const roleSteps={
 ADVERTISER:["ADV","RESUME","FORMATS","AGENT","TEXT","CARD_COUNT","CARD_TEXT","CARD_MEDIA","CARD_LINK","CARD_LABEL","CARD_LINK_INDEX","CARD_EDIT_LINK","CARD_EDIT_INDEX","CARD_EDIT_TEXT","CARD_LABEL_INDEX","CARD_EDIT_LABEL","MEDIA","REPLACE","LINK","ACTIONS","REVIEW","EDIT","EDIT_MEDIA","REMOVE","REPLACE_INDEX","CARD_TEXTS","CTA_LABEL","CATEGORY","DATE","TIME","PRICE","BUDGET","PREF","GEO","REACH","TARGET","FINAL","FINAL_EDIT","ADS","CAMPAIGN","DATA"],
 ADMIN:["ADMIN","GROUPS","GROUP","GROUP_CONFIRM","ENROLL_CATEGORY","ENROLL_GEO","ENROLL_DAYS","ENROLL_HOURS","ENROLL_APPROVAL","PIX_KEY","ENROLL_CONFIRM","INVENTORY","INV_DETAIL","RULES","RULE_HOURS","RULE_DAYS","RULE_LIMIT","RULE_MIN","RULE_CONFIRM","PAUSE_CONFIRM","OFFERS","OFFER_DETAIL","OFFER_CONFIRM","BALANCE"]
} as const;
export const pendingTypes:Record<string,readonly string[]>={
 FINAL:["CAMPAIGN"],GROUP_CONFIRM:["SELECT","DESELECT"],RULE_CONFIRM:["RULES"],PAUSE_CONFIRM:["PAUSE"],ENROLL_CONFIRM:["ENROLL"],OFFER_CONFIRM:["OFFER_DECISION"]
};
export const draftFreeSteps=new Set(["ADV","ADS","CAMPAIGN","DATA"]);
export const cardSteps=new Set(["CARD_TEXT","CARD_MEDIA","CARD_LINK","CARD_LABEL","CARD_EDIT_TEXT","CARD_EDIT_LINK","CARD_EDIT_LABEL"]);
export const campaignSteps=new Set(["CATEGORY","DATE","TIME","PRICE","BUDGET","PREF","GEO","REACH","TARGET","FINAL","FINAL_EDIT"]);
export function validPending(step:string,role:string|null,pending:{type?:string}|null,code:string|null){
 return !!pending&&!!code&&/^[a-f0-9]{8}$/.test(code)&&!!pendingTypes[step]?.includes(pending.type??"")&&(step==="FINAL"?role==="ADVERTISER":role==="ADMIN");
}
export function recoverStep(role:string|null,step:string,draft:boolean,ctx:Record<string,any>,active:boolean){
 if(!role)return "ROOT";
 if(role!=="ADMIN"&&role!=="ADVERTISER")return "ROOT";
 if(!(roleSteps[role] as readonly string[]).includes(step))return role==="ADMIN"?"ADMIN":"ADV";
 if(role==="ADVERTISER"){
  if(step==="CAMPAIGN"&&!active)return "ADS";
  if(!draft&&!draftFreeSteps.has(step))return "ADV";
 }else{
  if(["OFFER_DETAIL","OFFER_CONFIRM"].includes(step)&&!ctx.offerId)return "OFFERS";
  if((step==="GROUP"||step==="GROUP_CONFIRM"||step.startsWith("ENROLL_"))&&!ctx.group?.key)return "GROUPS";
  if((step==="INV_DETAIL"||step==="RULES"||step.startsWith("RULE_")||step==="PAUSE_CONFIRM")&&!ctx.destination?.id)return "INVENTORY";
  if(step.startsWith("RULE_")&&!ctx.rules)return "INV_DETAIL";
 }
 return step;
}
export function campaignStatusLabel(status:string,payment?:string){
 const labels:Record<string,string>={DRAFT:"Rascunho",PREVIEW_READY:"Aguardando aprovação do criativo",CREATIVE_APPROVED:"Criativo aprovado",NO_INVENTORY:"Sem inventário disponível",WAIT_ADMIN:"Aguardando aprovação dos grupos",QUOTE_READY:"Cotação disponível",WAIT_PAYMENT:"Aguardando pagamento",SCHEDULED:"Agendado",COMPLETED:"Publicado",REFUND_REVIEW:"Devolução pendente",REFUNDED:"Devolvido",EXPIRED:"Expirado",CANCELLED:"Cancelado"};
 if(["CREATIVE_APPROVED","NO_INVENTORY","WAIT_ADMIN"].includes(status)&&payment==="PAID")return "Pagamento confirmado · "+(status==="NO_INVENTORY"?"sem inventário disponível":"distribuição em andamento");
 return labels[status]??"Estado não reconhecido ("+status+")";
}
// Draft metadata must survive navigation to another profile, but must not drive that profile.
const draftContextKeys=["agent","agentOperation","agentHistory","agentQuestion","expectedMedia","needsInstagram","instagramLink","needsPurchaseCTA","purchaseDraftLink","purchaseViaInstagramOffered","keepCtaUrlInText","cardLabelsRequired","formatLocked","geoAnswered"] as const;
export function draftContext(ctx:Record<string,any>){
 return Object.fromEntries(draftContextKeys.filter(k=>ctx[k]!==undefined).map(k=>[k,ctx[k]]));
}
