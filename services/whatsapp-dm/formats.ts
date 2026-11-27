import type {Actor} from "../../packages/campaigns/market";
export type Choice={id:string;title:string};
export function replyButtons(body:string,choices:Choice[]){
 if(!choices.length||choices.length>3||body.length>1024||choices.some(c=>c.title.length>20||c.id.length>200))throw new Error("INVALID_BUTTONS");
 return {type:"interactive",interactive:{type:"button",body:{text:body},action:{buttons:choices.map(c=>({type:"reply",reply:c}))}}};
}
export function replyList(body:string,choices:Choice[]){
 if(!choices.length||choices.length>10||body.length>1024||choices.some(c=>c.title.length>24||c.id.length>200))throw new Error("INVALID_LIST");
 return {type:"interactive",interactive:{type:"list",body:{text:body},action:{button:"Selecionar",sections:[{title:"Opções",rows:choices}]}}};
}
export function formatReply(a:Actor,command:string,reply:string){
 const c=command.trim().toUpperCase();
 if(["MENU","OI","OLA","OLÁ","INICIO","HELP","CANCELAR"].includes(c)){
 if(a.role==="ADMIN")return replyList(reply,[{id:"1",title:"Cadastrar grupo"},{id:"2",title:"Meus grupos"},{id:"3",title:"Propostas"},{id:"4",title:"Saldo"}]);
 if(a.role==="ADVERTISER")return replyButtons(reply,[{id:"1",title:"Criar anúncio"},{id:"2",title:"Minhas campanhas"},{id:"3",title:"Caixa de entrada"}]);
 }
 const m=reply.match(/(?:Responda APROVAR |Responda APROVAR\s)([0-9a-f-]{36})/i);
 if(a.role==="ADVERTISER"&&m&&reply.length<=1024)return replyButtons(reply,[{id:"APROVAR "+m[1],title:"Aprovar prévia"},{id:"MENU",title:"Voltar ao menu"}]);
 return {type:"text",text:{body:reply.slice(0,4096),preview_url:false}};
}
export function urlAction(body:string,url:string){
 const parsed=new URL(url);if(parsed.protocol!=="https:"||parsed.username||parsed.password||body.length>1024)throw new Error("INVALID_CTA");
 return {type:"interactive",interactive:{type:"cta_url",body:{text:body},action:{name:"cta_url",parameters:{display_text:"Abrir site",url}}}};
}
// A carousel is a separate, pre-approved template; never assume raw personal/group support.
export function carouselTemplate(name:string,language:string,cards:{mediaId:string;kind:"image"|"video";body:string}[]){
 if(!/^[a-z0-9_]{1,512}$/.test(name)||!/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language)||cards.length<2||cards.length>10||cards.some(c=>!/^\d{1,40}$/.test(c.mediaId)||!c.body||c.body.length>160||c.kind!==cards[0].kind))throw new Error("INVALID_CAROUSEL");
 return {type:"template",template:{name,language:{code:language},components:[{type:"carousel",cards:cards.map((c,card_index)=>({card_index,components:[{type:"header",parameters:[{type:c.kind,[c.kind]:{id:c.mediaId}}]},{type:"body",parameters:[{type:"text",text:c.body}]}]}))}]}};
}

