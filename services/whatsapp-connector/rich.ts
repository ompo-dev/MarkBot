import {proto,prepareWAMessageMedia,normalizeMessageContent,type WASocket,type BinaryNode} from "baileys";
import {deflateSync} from "node:zlib";
import {requireThat,MixedButtons,type AdButton} from "../../packages/domain";
export type RichKind="BUTTONS"|"LIST"|"CTA"|"CAROUSEL";
export type RichVariant="NATIVE"|"CARD"|"TEXT";
type NativeButton=proto.Message.InteractiveMessage.NativeFlowMessage.INativeFlowButton;
const button=(name:string,params:object):NativeButton=>({name,buttonParamsJson:JSON.stringify(params)});
const quick=(label:string,id:string)=>button("quick_reply",{display_text:label,id});
const flow=(buttons:NativeButton[]):proto.Message.InteractiveMessage.INativeFlowMessage=>({buttons,messageVersion:1,messageParamsJson:"{}"});
const single=(text:string,buttons:NativeButton[]):proto.IMessage=>({interactiveMessage:{header:{title:"MarkBot",hasMediaAttachment:false},body:{text},nativeFlowMessage:flow(buttons)}});
// Message-type metadata only. Never claim a business identity or inject a bot identity.
export function nativeRelayNodes(message:proto.IMessage):BinaryNode[]{
 const buttons=message.interactiveMessage?.nativeFlowMessage?.buttons;
 if(!buttons?.length||!buttons.every(b=>["quick_reply","single_select","cta_url","cta_copy"].includes(b.name??"")))return [];
 return [{tag:"biz",attrs:{},content:[{tag:"interactive",attrs:{type:"native_flow",v:"1"},content:[{tag:"native_flow",attrs:{v:"9",name:"mixed"}}]}]}];
}
export function nativeButtons(text:string,choices:{label:string,id:string}[]):proto.IMessage{
 requireThat(text.length<=4096&&choices.length>=1&&choices.length<=3&&choices.every(c=>c.label.length<=20&&c.id.length<=200),"INVALID_RICH_MESSAGE");
 return single(text,choices.map(c=>quick(c.label,c.id)));
}
export function nativeMixed(text:string,buttons:AdButton[]):proto.IMessage{
 requireThat(text.length<=4096,"INVALID_RICH_MESSAGE");
 return single(text,MixedButtons.parse(buttons).map((b,i)=>b.type==="REPLY"?quick(b.label,"MB_PREVIEW_"+(i+1)):b.type==="URL"?button("cta_url",{display_text:b.label,url:b.url,merchant_url:b.url}):button("cta_copy",{display_text:b.label,copy_code:b.code})));
}
export function nativeList(text:string,choices:{label:string,id:string}[]):proto.IMessage{
 requireThat(text.length<=4096&&choices.length>=1&&choices.length<=10&&choices.every(c=>c.label.length<=24&&c.id.length<=200),"INVALID_RICH_MESSAGE");
 return single(text,[button("single_select",{title:"Selecionar",sections:[{title:"Opções",rows:choices.map(c=>({title:c.label,id:c.id}))}]})]);
}
export function nativeUrl(text:string,url:string,label="Abrir site"):proto.IMessage{
 const u=new URL(url);requireThat(u.protocol==="https:"&&!u.username&&!u.password&&text.length<=4096,"INVALID_CTA");
 requireThat(label.length>0&&label.length<=20,"INVALID_CTA_LABEL");
 return single(text,[button("cta_url",{display_text:label,url:u.href,merchant_url:u.href})]);
}
export function nativeCopy(text:string,code:string,label="Copiar Pix",image?:proto.Message.IImageMessage):proto.IMessage{
 requireThat(text.length<=4096&&code.trim().length>0&&code.length<=2048,"INVALID_COPY_CODE");
 requireThat(label.trim().length>0&&label.length<=20,"INVALID_CTA_LABEL");
 const message=single(text,[button("cta_copy",{display_text:label,copy_code:code})]);
 if(image)message.interactiveMessage!.header={title:"MarkBot",hasMediaAttachment:true,imageMessage:image};
 return message;
}
export function nativeCarousel(text:string,cards:{header:proto.Message.InteractiveMessage.IHeader;body:string;url:string;label?:string}[]):proto.IMessage{
 requireThat(cards.length>=2&&cards.length<=5&&cards.every(c=>c.body.length<=160&&!!(c.header.imageMessage||c.header.videoMessage)),"INVALID_CAROUSEL");
 return {interactiveMessage:{body:{text},carouselMessage:{messageVersion:1,cards:cards.map(c=>{const u=new URL(c.url);requireThat(u.protocol==="https:"&&!u.username&&!u.password,"INVALID_CTA");const label=c.label??"Ver detalhes";requireThat(label.trim().length>0&&label.length<=20,"INVALID_CTA_LABEL");return {header:{...c.header,hasMediaAttachment:true},body:{text:c.body},nativeFlowMessage:{buttons:[button("cta_url",{display_text:label,url:u.href})]}}})}}};
}
// Tiny synthetic lab assets. No external image URL or personal media is requested.
export function png(color:number[],card=false):Buffer{
 const chunk=(name:string,data:Buffer)=>{const head=Buffer.from(name),b=Buffer.concat([head,data]);let crc=0xffffffff;for(const v of b){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}const len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,b,sum])};
 const h=Buffer.alloc(13);h.writeUInt32BE(128,0);h.writeUInt32BE(80,4);h[8]=8;h[9]=2;
 const rows=Buffer.alloc(80*(1+128*3));for(let y=0;y<80;y++)for(let x=0;x<128;x++)for(let k=0;k<3;k++){const line=card&&x>=20&&((y>=25&&y<31&&x<108)||(y>=40&&y<44&&x<84)||(y>=51&&y<55&&x<98));rows[y*(1+128*3)+1+x*3+k]=line?240:color[k];}
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",h),chunk("IDAT",deflateSync(rows)),chunk("IEND",Buffer.alloc(0))]);
}
export async function labRich(kind:RichKind,socket:WASocket,variant:Exclude<RichVariant,"TEXT">="NATIVE"):Promise<proto.IMessage>{
 const body="MarkBot · teste de formato (sem campanha comercial)";
 const testChoices=[{label:"Aprovar",id:"MARKBOT AJUDA"},{label:"Recusar",id:"MARKBOT AJUDA"},{label:"Solicitar alteração",id:"MARKBOT AJUDA"}].map((x,i)=>({...x,id:"MARKBOT TESTE "+(i+1)}));
 if(variant==="CARD"&&kind!=="CAROUSEL"){
  const message=kind==="BUTTONS"?nativeButtons(body,testChoices):kind==="LIST"?nativeList(body,testChoices):nativeUrl(body,"https://example.com/");
  const cards:proto.Message.IInteractiveMessage[]=[];
  for(const [i,color] of [[0,[22,138,87]],[1,[68,104,197]]] as const){
    const media=await prepareWAMessageMedia({image:png([...color]),mimetype:"image/png"},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});
    requireThat(media.imageMessage,"MEDIA_PREPARATION_FAILED");
    cards.push({header:{imageMessage:media.imageMessage,hasMediaAttachment:true},body:{text:"Teste "+kind+" · cartão "+(i+1)},nativeFlowMessage:message.interactiveMessage!.nativeFlowMessage});
  }
  return {interactiveMessage:{body:{text:body+" · variante em carrossel"},carouselMessage:{messageVersion:1,cards}}};
 }
 if(kind==="BUTTONS")return nativeButtons("MarkBot · teste de três botões (nenhuma decisão comercial será executada)",testChoices);
 if(kind==="LIST")return nativeList(body,[{label:"Ajuda",id:"MARKBOT AJUDA"}]);
 if(kind==="CTA")return nativeUrl(body,"https://example.com/");
 const cards=[];for(const [i,color] of [[0,[22,138,87]],[1,[68,104,197]]] as const){const media=await prepareWAMessageMedia({image:png([...color]),mimetype:"image/png"},{upload:socket.waUploadToServer,mediaUploadTimeoutMs:15000});requireThat(media.imageMessage,"MEDIA_PREPARATION_FAILED");cards.push({header:{imageMessage:media.imageMessage},body:"Cartão de teste "+(i+1),url:"https://example.com/"})}
 return nativeCarousel(body,cards);
}
export function nativeResponse(content:proto.IMessage|undefined):string|undefined{
 content=normalizeMessageContent(content);
 const legacy=content?.buttonsResponseMessage?.selectedButtonId??content?.listResponseMessage?.singleSelectReply?.selectedRowId??content?.templateButtonReplyMessage?.selectedId;
 if(legacy&&legacy.length<=200)return legacy;
 const raw=content?.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
 if(!raw||raw.length>4096)return;
 try{const p=JSON.parse(raw);return typeof p.id==="string"&&p.id.length<=200?p.id:undefined}catch{return}
}
export function textFallback(kind:RichKind){
 if(kind==="CTA")return "MarkBot · teste de link clicável\nhttps://example.com/";
 if(kind==="LIST")return "MarkBot · menu de teste\n1. Ajuda\nResponda MARKBOT AJUDA.";
 if(kind==="BUTTONS")return "MarkBot · teste de aprovação\nResponda MARKBOT AJUDA. As propostas também aceitam ✅, ❌ e ✏️.";
 return "MarkBot · teste de carrossel\nO formato de carrossel nativo permanece disponível.";
}

