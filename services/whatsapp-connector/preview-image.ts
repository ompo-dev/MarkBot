// Render locally: no external URL requests, browser or LLM-generated image.
export type PreviewButton={type:"REPLY"|"URL"|"COPY";label:string};
const xml=(s:string)=>s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function lines(text:string,limit=39){
 const result:string[]=[];
 for(const paragraph of text.split("\n")){
  let line="";
  for(const word of paragraph.split(/\s+/)){
   if(!word)continue;
   const parts=Array.from(word);
   if(parts.length>limit){if(line){result.push(line);line="";}while(parts.length>limit)result.push(parts.splice(0,limit).join(""));line=parts.join("");continue;}
   if(Array.from(line+" "+word).length>limit&&line){result.push(line);line=word;}else line+=(line?" ":"")+word;
  }
  result.push(line);
 }
 return result.length>46?[...result.slice(0,45),"… (texto completo na mensagem)"]:result;
}
export async function renderButtonPreview(text:string,buttons:PreviewButton[],illustrative=false){
 const {default:sharp}=await import("sharp");
 const rows=lines(text),bubbleTop=82,bodyY=bubbleTop+72,bodyEnd=bodyY+rows.length*34+12;
 const height=bodyEnd+buttons.length*68+42;
 const title=illustrative?"Prévia ilustrativa":"Prévia do anúncio";
 const icon=(type:PreviewButton["type"],y:number)=>type==="URL"?`<path d="M106 ${y+6}l20 -20m-12 0h12v12" fill="none" stroke="#067d64" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`:type==="COPY"?`<rect x="104" y="${y-15}" width="17" height="20" rx="3" fill="none" stroke="#067d64" stroke-width="2"/><path d="M124 ${y-10}h5v19h-17v-3" fill="none" stroke="#067d64" stroke-width="2"/>`:`<path d="M107 ${y-3}l9 -8v5h9q8 0 8 10m-26 -7l9 8v-5" fill="none" stroke="#067d64" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`;
 const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="${height}" viewBox="0 0 640 ${height}">
 <rect width="640" height="${height}" rx="18" fill="#e5ddd5"/>
 <rect x="0" y="0" width="640" height="61" rx="12" fill="#075e54"/>
 <text x="26" y="38" font-size="23" font-weight="600" fill="white">${title}</text>
 <rect x="26" y="${bubbleTop}" width="588" height="${height-bubbleTop-20}" rx="16" fill="#ffffff"/>
 <g font-family="DejaVu Sans, Arial, sans-serif">
 <text x="50" y="${bubbleTop+36}" font-size="22" font-weight="700" fill="#075e54">MarkBot</text>
 ${rows.map((r,i)=>`<text x="50" y="${bodyY+i*34}" font-size="23" fill="#182524">${xml(r)}</text>`).join("")}
 ${buttons.map((b,i)=>{const y=bodyEnd+i*68+34;return `<path d="M26 ${y-34}H614" stroke="#dce5df"/>${icon(b.type,y)}<text x="148" y="${y+7}" font-size="24" font-weight="600" fill="#067d64">${xml(b.label)}</text>`;}).join("")}
 </g></svg>`;
 return sharp(Buffer.from(svg),{limitInputPixels:5000000}).png().toBuffer();
}
