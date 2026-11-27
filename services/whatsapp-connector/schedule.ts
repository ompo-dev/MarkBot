import {z} from "zod";
const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clock=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const ScheduleWindow=z.object({endDate:date.nullable().optional(),endTime:clock.nullable().optional(),times:z.array(clock).min(1).max(24).nullable().optional()});
export type ScheduleWindow=z.infer<typeof ScheduleWindow>;
type Request={date:string|null;localTime:string|null;window?:ScheduleWindow|null};
const day=(s:string)=>{const t=Date.parse(s+"T00:00:00Z");return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?t:NaN};
const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3));
const clockAt=(n:number)=>String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");
export function scheduleCandidates(d:Request):string[]{
 if(!d.date)return [];
 const start=day(d.date),end=day(d.window?.endDate??d.date);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<start||end-start>30*86400000)return [];
 let times=d.window?.times??(d.localTime?[d.localTime]:[]);
 if(d.window?.endTime){
  if(!d.localTime||d.window.times?.length)return [];
  const a=minutes(d.localTime),b=minutes(d.window.endTime);if(b<a)return [];
  times=[d.localTime];for(let n=Math.ceil((a+1)/60)*60;n<=b;n+=60)times.push(clockAt(n));if(!times.includes(d.window.endTime))times.push(d.window.endTime);
 }
 const slots:string[]=[];
 for(let t=start;t<=end;t+=86400000)for(const h of [...new Set(times)].sort())slots.push(new Date(t).toISOString().slice(0,10)+"T"+h+":00-03:00");
 return slots;
}
export function scheduleLabel(d:Request){
 const fmt=(s:string)=>s.split("-").reverse().join("/");
 const dates=d.date?fmt(d.date)+(d.window?.endDate&&d.window.endDate!==d.date?" a "+fmt(d.window.endDate):""):"Dia a definir";
 const hours=d.window?.times?.join(", ")??(d.localTime?d.localTime+(d.window?.endTime?"–"+d.window.endTime:""):"Horário a definir");
 return dates+" · "+hours;
}
