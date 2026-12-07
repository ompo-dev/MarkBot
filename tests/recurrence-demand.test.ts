import {test,expect} from "bun:test";
import {recurrenceSlots,sufficientCoverage} from "../packages/campaigns/recurrence";
import {adaptiveScarcity} from "../packages/pricing/demand";
test("recurrence splits cents exactly and rejects duplicates",()=>{
 const now=Date.parse("2026-12-05T00:00:00Z"),first="2026-12-07T12:00:00Z",second="2026-12-08T12:00:00Z";
 const slots=recurrenceSlots(first,[first,second],30001,now);
 expect(slots.map(s=>s.budget_cents)).toEqual([15001,15000]);
 expect(()=>recurrenceSlots(first,[first,first],30000,now)).toThrow();
 expect(sufficientCoverage(slots,[{slot_at:first,members:2000,gross_cents:10000}],1000)).toBe(false);
 expect(sufficientCoverage(slots,slots.map(s=>({...s,members:1000,gross_cents:s.budget_cents})),1000)).toBe(true);
});
test("adaptive price is bounded and insensitive to low sample demand",()=>{
 const low=adaptiveScarcity(2000,1000,1000000,2);
 expect(low.confidence).toBe(0);expect(low.scarcity).toBe(low.baseline);
 const high=adaptiveScarcity(2000,1000,20000,10);
 expect(high.confidence).toBe(1);expect(high.scarcity).toBe(1);
});
