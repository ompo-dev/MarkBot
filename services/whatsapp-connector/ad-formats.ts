import {z} from "zod";
export const AdFormat=z.enum(["TEXT","IMAGE","VIDEO","BUTTONS","LIST","CTA","CAROUSEL"]);
export type AdFormat=z.infer<typeof AdFormat>;
export const formats:{id:AdFormat;label:string;example:string;need?:string}[]=[
 {id:"TEXT",label:"Texto",example:"Mensagem de divulgação sem anexos"},
 {id:"IMAGE",label:"Imagem + legenda",example:"[Foto do produto] + texto do anúncio",need:"Envie uma imagem JPG ou PNG."},
 {id:"VIDEO",label:"Vídeo + legenda",example:"[Vídeo do produto] + texto do anúncio",need:"Envie um vídeo MP4."},
 {id:"BUTTONS",label:"Botões de resposta",example:"Texto + botões como Tenho interesse / Mais informações"},
 {id:"LIST",label:"Lista interativa",example:"Texto + menu de opções, como Produtos / Horários / Contato"},
 {id:"CTA",label:"Botão de ação",example:"Texto + botão Abrir site ou Copiar código",need:"Informe o link HTTPS ou o conteúdo a copiar."},
 {id:"CAROUSEL",label:"Carrossel",example:"2–5 cartões com texto e imagem ou vídeo + botão de link",need:"Escolha de 2 a 5 cartões e preencha o texto e a mídia de cada um."}
];
export function carouselCountFromRequest(raw:string):number|null{
 const s=raw.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
 // A removal, replacement or addition is not a request for a new total.
 if(/\b(?:remov\w*|exclu\w*|tir\w*|adicion\w*|acrescent\w*|substitu\w*|troc\w*)\b/.test(s))return null;
 const m=/\b(\d{1,2}|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\s+(?:cards?|cartoes|cartao|imagens|fotos|videos|midias)\b/.exec(s);
 if(!m)return null;
 return ({um:1,uma:1,dois:2,duas:2,tres:3,quatro:4,cinco:5,seis:6,sete:7,oito:8,nove:9,dez:10} as Record<string,number>)[m[1]]??Number(m[1]);
}
export function parseReais(raw:string):number|null{
 const s=raw.trim().replace(/^R\$\s*/i,"").replace(/\s*(?:reais|real|brl)$/i,"").trim();
 if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(s)&&!/^\d+\.\d{1,2}$/.test(s))return null;
 const normalized=s.includes(",")?s.replaceAll(".","").replace(",","."):/^\d{1,3}(?:\.\d{3})+$/.test(s)?s.replaceAll(".",""):s;
 const cents=Math.round(Number(normalized)*100);
 return Number.isSafeInteger(cents)&&cents>0&&cents<=100000000?cents:null;
}
export function budgetFromRequest(raw:string,expectBudget:boolean):number|null{
 const explicit=raw.match(/(?:orçamento|orcamento|investir|verba|budget|gastar)\s*(?:de publicidade\s*)?(?:de|é|e|será|sera|:|=)?\s*(R\$\s*)?([\d.,]+)(?:\s*(?:reais|real))?/i);
 if(explicit)return parseReais(explicit[2]);
 if(expectBudget){const standalone=parseReais(raw);if(standalone!==null)return standalone;const prefix=/^\s*R\$\s*([\d.,]+)(?=\s|$)/i.exec(raw);if(prefix)return parseReais(prefix[1]);}
 return null;
}
export function formatFromRequest(raw:string):AdFormat|null{
 const s=raw.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
 const code=/^mb_fmt_(text|image|video|buttons|list|cta|carousel)$/.exec(s);
 if(code)return code[1].toUpperCase() as AdFormat;
 const v=s.replace(/^(?:quero|prefiro|escolho|usar|formato|modelo|tipo|mude|troque|transforme|converta)\s+(?:(?:mudar|trocar|transformar|converter|usar)\s+)?(?:(?:para|pra|em|de)\s+)?(?:(?:o|a|um|uma)\s+)?/,"").replace(/[.!?]+$/,"").trim();
 return ({"texto":"TEXT","imagem":"IMAGE","imagem + legenda":"IMAGE","foto":"IMAGE","video":"VIDEO","video + legenda":"VIDEO","botoes":"BUTTONS","botoes de resposta":"BUTTONS","lista":"LIST","lista interativa":"LIST","link":"CTA","botao de link":"CTA","botao de acao":"CTA","botao de copiar":"CTA","cta":"CTA","carrossel":"CAROUSEL","carrousel":"CAROUSEL","carousel":"CAROUSEL"} as Record<string,AdFormat>)[v]??null;
}
export function previewActions(kind:AdFormat):string[]{
 return kind==="BUTTONS"?["Tenho interesse","Mais informações"]:kind==="LIST"?["Produtos","Horários","Contato"]:[];
}

