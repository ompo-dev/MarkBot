import {expect,test} from "bun:test";
import {quoteV2,pricingV2} from "../packages/pricing";
import {selectInventory} from "../packages/pricing/inventory";
const neutral={geo:0,category:0,scarcity:0,time:0,urgency:0,complexity:0};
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
