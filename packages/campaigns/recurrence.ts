import {all,type Query} from "../db";
import {id,requireThat,time,hours} from "../domain";
export function recurrenceSlots(first:string,slots:string[]|undefined,budget:number,now:number){
 const times=(slots??[first]).map(time).sort((a,b)=>a-b);
 requireThat(times.length>=1&&times.length<=30&&new Set(times).size===times.length&&times.every(t=>Number.isFinite(t)&&t>now+hours(12)&&t<=now+hours(24*90))&&times[0]===time(first),"INVALID_RECURRENCE",400);
 requireThat(Number.isSafeInteger(budget)&&budget>=times.length,"INVALID_RECURRENCE_BUDGET",400);
 return times.map((t,i)=>({slot_at:new Date(t).toISOString(),budget_cents:Math.floor(budget/times.length)+(i<budget%times.length?1:0)}));
}
export async function saveOccurrences(q:Query,cid:string,first:string,slots:string[]|undefined,budget:number,now:number){
 if(!slots)return;
 for(const s of recurrenceSlots(first,slots,budget,now))await q.query("INSERT INTO campaign_occurrences(id,campaign_id,slot_at,budget_cents) VALUES($1,$2,$3,$4)",[id(),cid,s.slot_at,s.budget_cents]);
}
export async function occurrences(q:Query,c:{id:string;scheduled_at:string;budget_cents:number}){
 const rows=await all(q,"SELECT id,slot_at,budget_cents FROM campaign_occurrences WHERE campaign_id=$1 ORDER BY slot_at",[c.id]);
 return rows.length?rows:[{id:null,slot_at:c.scheduled_at,budget_cents:c.budget_cents}];
}
export function sufficientCoverage(slots:Record<string,any>[],placements:Record<string,any>[],desired:number){
 return slots.every(s=>{const p=placements.filter(x=>time(x.slot_at)===time(s.slot_at));return p.reduce((n,x)=>n+Number(x.members),0)>=Math.ceil(desired*.8)&&p.reduce((n,x)=>n+Number(x.gross_cents),0)<=Number(s.budget_cents)});
}
