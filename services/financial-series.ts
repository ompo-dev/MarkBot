export type DailyMoney={day:string;cents:number};
// Fill only a period explicitly queried from the ledger. No transaction means zero movement.
export function completeLedgerDays(rows:DailyMoney[],now=new Date(),days=30):DailyMoney[]{
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const end=Date.parse(day+'T00:00:00Z');
 const values=new Map(rows.map(r=>[r.day,Number(r.cents)]));
 return Array.from({length:days},(_,i)=>{const key=new Date(end-(days-1-i)*86400000).toISOString().slice(0,10);return {day:key,cents:values.get(key)??0};});
}
