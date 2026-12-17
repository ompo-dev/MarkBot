import {Geo,categories} from "../../packages/domain";
import type {ScheduleWindow} from "./schedule";
export const norm=(s:string)=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/\s+/g," ");
export const categoryOptions=categories.map((id,n)=>({id,label:["Alimentação","Comércio","Educação","Tecnologia","Empregos","Esportes","Eventos","Serviços","Imóveis","Veículos"][n]}));
export function categoryInput(raw:string){const s=norm(raw);return categoryOptions.find(c=>norm(c.label)===s||norm(c.id)===s)?.id??null}
export function dateInput(raw:string,now:number,allowPast=false):{date:string;endDate?:string}|null{
 const s=norm(raw).replace(/^hoje,? dia\s+/,""),today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(now));
 const base=Date.parse(today+"T00:00:00Z"),relative=(n:number)=>new Date(base+n*86400000).toISOString().slice(0,10);
 if(s==="hoje")return {date:today};if(s==="amanha")return {date:relative(1)};
 const rel=/^daqui a (\d{1,2}) dias?$/.exec(s);if(rel)return {date:relative(Number(rel[1]))};
 const day=/^dia (\d{1,2})$/.exec(s);if(day){const date=today.slice(0,8)+day[1].padStart(2,"0"),t=Date.parse(date+"T00:00:00Z");return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===date&&(allowPast||date>=today)?{date}:null;}
 const parts=s.split(/\s+(?:a|ate)\s+/);if(parts.length>2)return null;
 function parse(v:string){if(v==="hoje")return today;if(v==="amanha")return relative(1);const br=/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(v);const d=br?(br[3]??today.slice(0,4))+"-"+br[2].padStart(2,"0")+"-"+br[1].padStart(2,"0"):/^\d{4}-\d{2}-\d{2}$/.test(v)?v:"";const t=Date.parse(d+"T00:00:00Z");return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d?d:null}
 const date=parse(parts[0]),end=parts[1]?parse(parts[1]):date;if(!date||!end||!allowPast&&end<today||end<date||Date.parse(end)-Date.parse(date)>30*86400000)return null;
 return {date,...(end!==date?{endDate:end}:{})};
}
export function timeInput(raw:string):{localTime:string;window:ScheduleWindow}|null{
 const s=norm(raw).replace(/^entre\s+/,"").replace(/^(?:das?|as)\s+/,"").replace(/\be as\s+/g,"e ");
 if(["qualquer horario","qualquer hora","qualquer","tanto faz","sem preferencia"].includes(s))return {localTime:"00:00",window:{endTime:"23:59"}};
 const range=s.split(/\s*(?:\s(?:a|as|ate|e)\s|[-–])\s*/);const parts=range.length>1?range:s.split(/\s*(?:,|\s+ou\s+)\s*/);
 function clock(v:string){const m=/^(\d{1,2})(?:[:h](\d{2}))?h?$/.exec(v.trim());if(!m||+m[1]>23||+(m[2]??0)>59)return null;return m[1].padStart(2,"0")+":"+(m[2]??"00")}
 const times=parts.map(clock);if(!times.length||times.length>24||times.some(x=>!x))return null;const ts=times as string[];
 if(range.length>1)return ts.length===2&&ts[0]<=ts[1]?{localTime:ts[0],window:{endTime:ts[1]}}:null;
 return {localTime:ts[0],window:ts.length>1?{times:[...new Set(ts)]}:{}};
}
export function geoInput(raw:string){
 if(["*","qualquer","sem localizacao","nenhum","pular"].includes(norm(raw)))return {};
 const fields:Record<string,string>={continente:"continent",pais:"country",estado:"state",cidade:"city",bairro:"neighborhood",rua:"street"};
 const v=raw.split(/[;\n]/).map(s=>s.trim());let value:Record<string,string>={};
 if(v.some(x=>x.includes(":"))){for(const part of v){const i=part.indexOf(":");const k=fields[norm(part.slice(0,i))];if(i<1||!k||value[k])return null;value[k]=part.slice(i+1).trim();}}
 else {const parts=raw.split("/").map(s=>s.trim());if(parts.length>6||parts.some(x=>!x))return null;value=Object.fromEntries(["continent","country","state","city","neighborhood","street"].slice(0,parts.length).map((k,n)=>[k,parts[n]]));}
 const r=Geo.safeParse(value);return r.success?r.data:null;
}
export function daysInput(raw:string){const s=norm(raw);if(["todos","todos os dias","*"].includes(s))return [0,1,2,3,4,5,6];const names=["domingo","segunda","terca","quarta","quinta","sexta","sabado"];const a=s.split(/[,;]+/).map(x=>x.trim().replace(/-feira$/,"")).map(x=>/^[0-6]$/.test(x)?Number(x):names.indexOf(x));return a.length&&a.every(x=>x>=0)?[...new Set(a)].sort():null}
export function pixInput(raw:string){const s=raw.trim();if(s.length>254)return null;if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)||/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)||/^\+\d{10,15}$/.test(s))return s;const n=s.replace(/[.\-/ ]/g,"");return /^\d{11}$|^\d{14}$/.test(n)?n:null}
export function httpsInput(raw:string){try{const url=new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw.trim())?raw.trim():"https://"+raw.trim());return url.protocol==="https:"&&url.hostname.includes(".")&&!url.username&&!url.password&&!/\s/.test(raw.trim())?url.href:null}catch{return null}}
