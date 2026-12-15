import {expect,test} from "bun:test";
import {quoteV2,pricingV2} from "../packages/pricing";
import {selectInventory} from "../packages/pricing/inventory";
import {InventoryMemo} from "../packages/pricing/cache";
const neutral={geo:0,category:0,scarcity:0,time:0,urgency:0,complexity:0};
test("identical concurrent solver requests coalesce without sharing caller-specific destination objects",async()=>{
 const memo=new InventoryMemo();
 try{
  const rows=Array.from({length:100},(_,i)=>({d:{id:String(i),members:100,marker:"a"},price:{gross:1000}}));
  const results=await Promise.all(Array.from({length:32},(_,i)=>memo.select(rows.map(r=>({...r,d:{...r.d,marker:String(i)}})),20000,1000,false)));
  expect(memo.metrics.misses).toBe(1);
  expect(memo.metrics.coalesced).toBe(31);
  for(const [i,r] of results.entries()){
   expect(r.cost).toBe(10000);expect(r.coverage).toBe(1000);expect(r.selected.every(x=>x.d.marker===String(i))).toBe(true);
  }
 }finally{memo.close();}
});
test("V2 prices preserve integer cents, minimum payouts and contribution at every IAP",()=>{
  expect(quoteV2(1000,1000,0,neutral).gross).toBe(15000);
  expect(quoteV2(1000,1000,0,{geo:1,category:1,scarcity:1,time:1,urgency:1,complexity:1}).gross).toBe(25500);
  for(let iap=0;iap<=100;iap++)for(const members of [1,13,100,500,1000,10000]){
    const q=quoteV2(members,1000+80*iap,137,neutral);
    expect(q.gross).toBe(q.admin+q.platform);
    expect(q.admin).toBeGreaterThanOrEqual(137);
    expect(q.contribution).toBeGreaterThanOrEqual(pricingV2.contributionCents);
    expect(Number.isSafeInteger(q.gross)).toBe(true);
  }
  expect(()=>quoteV2(1000,9000,0,{...neutral,geo:2})).toThrow("INVALID_PRICING_FACTORS");
});
test("inventory optimizer beats greedy and selects deterministic minimum-cost reach",()=>{
  const rows=[{d:{id:"A",members:6},price:{gross:6}},{d:{id:"B",members:5},price:{gross:5}},{d:{id:"C",members:5},price:{gross:5}}];
  const max=selectInventory(rows,10,10,true);
  expect(max.coverage).toBe(10);expect(max.cost).toBe(10);expect(max.optimal).toBe(true);
  const target=selectInventory([...rows,{d:{id:"D",members:10},price:{gross:9}}],10,10,false);
  expect(target.selected.map(x=>x.d.id)).toEqual(["D"]);
});
test("linear frontier equals exhaustive allocation on deterministic small markets",()=>{
 let seed=721;const rand=(n:number)=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n};
 for(let trial=0;trial<150;trial++){
  const rows=Array.from({length:9},(_,i)=>({d:{id:String(i),members:1+rand(40)},price:{gross:1+rand(50)}}));
  const budget=1+rand(160),desired=1+rand(140);
  const feasible=Array.from({length:1<<rows.length},(_,mask)=>rows.reduce((s,r,i)=>(mask&(1<<i))?{cost:s.cost+r.price.gross,reach:s.reach+r.d.members}:s,{cost:0,reach:0})).filter(s=>s.cost<=budget);
  for(const maximize of [true,false]){
   const targets=feasible.filter(s=>s.reach>=desired);
   const best=(!maximize&&targets.length?targets.sort((a,b)=>a.cost-b.cost||b.reach-a.reach):feasible.sort((a,b)=>b.reach-a.reach||a.cost-b.cost))[0];
   const actual=selectInventory(rows,budget,desired,maximize);
   expect(actual.optimal).toBe(true);expect(actual.cost).toBe(best.cost);expect(actual.coverage).toBe(best.reach);
   expect(actual.selected.reduce((n,x)=>n+x.price.gross,0)).toBe(actual.cost);
  }
 }
});
