import {readFile,writeFile} from "node:fs/promises";
const root=process.argv[2]??"../JohnBot";
const load=(p:string)=>readFile(root+"/"+p,"utf8");
const css=(await load("src/styles/fidelity.css")).split(/\r?\n/);
const part=(a:number,b:number)=>css.slice(a-1,b).join("\n");
const raw=[part(4100,4260),part(4334,4422),part(5129,5141),part(5855,5892),part(13384,13386),part(13399,13407),part(47940,48019)].join("\n");
const native=raw.replace(/@apply \[([^:\]]+):([^\]]+)\];/g,(_,prop,value)=>prop+": "+value.replaceAll("_"," ")+";");
if(native.includes("@apply"))throw new Error("Unconverted style");
const layout=await readFile("apps/web/markbot-layout.css","utf8");
const out=["/* JohnBot: tokens.css and tokens-light.css, copied from local source. */",await load("src/brand/tokens.css"),await load("src/brand/tokens-light.css"),"/* JohnBot fidelity.css: selected UI primitives, translated from Tailwind arbitrary declarations. */",native,layout].join("\n");
await writeFile("apps/web/style.css",out);

