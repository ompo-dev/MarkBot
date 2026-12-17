import {test,expect} from 'bun:test';
import {isOwner,ownerPhoneMatches,savedOwnerPhoneMatches} from '../services/owner-access';
import {advertiserSeries} from '../services/advertiser-series';
import {completeLedgerDays} from '../services/financial-series';
test('owner capability belongs only to the configured administrator',()=>{
 expect(isOwner({id:'creator',role:'ADMIN'},'creator')).toBe(true);
 expect(isOwner({id:'other',role:'ADMIN'},'creator')).toBe(false);
 expect(isOwner({id:'creator',role:'ADVERTISER'},'creator')).toBe(false);
 expect(isOwner({id:'creator',role:'OPERATOR'},'creator')).toBe(false);
 expect(isOwner({id:'creator',role:'ADMIN'},undefined)).toBe(false);
});
test('ledger series fills dates without movements and preserves actual recorded amounts in Sao Paulo time',()=>{
 expect(completeLedgerDays([{day:'2026-12-02',cents:500},{day:'2026-12-03',cents:-100}],new Date('2026-12-05T01:00:00Z'),3)).toEqual([{day:'2026-12-02',cents:500},{day:'2026-12-03',cents:-100},{day:'2026-12-04',cents:0}]);
});
test('owner phone authorization matches verified PN, not LID or pairing input',()=>{
 const phone='15550100000';
 expect(ownerPhoneMatches(phone,{id:phone+'@s.whatsapp.net'})).toBe(true);
 expect(ownerPhoneMatches(phone,{id:phone+':12@s.whatsapp.net'})).toBe(true);
 expect(ownerPhoneMatches(phone,{id:'123@lid',phoneNumber:phone+'@s.whatsapp.net'})).toBe(true);
 expect(ownerPhoneMatches(phone,{id:phone+'@lid'})).toBe(false);
 expect(ownerPhoneMatches(phone,{id:'15550100001@s.whatsapp.net'})).toBe(false);
 expect(ownerPhoneMatches(undefined,{id:phone+'@s.whatsapp.net'})).toBe(false);
 expect(ownerPhoneMatches(phone,null)).toBe(false);
});
test('owner access can restore the server-saved association for the paired WhatsApp LID',()=>{
 const phone='15550100000';
 const keys={'lid-mapping:777_reverse':phone};
 expect(savedOwnerPhoneMatches(phone,{id:'777:12@lid'},keys)).toBe(true);
 expect(savedOwnerPhoneMatches(phone,{id:'778@lid'},keys)).toBe(false);
 expect(savedOwnerPhoneMatches(phone,{id:phone+'@lid'},{})).toBe(false);
 expect(savedOwnerPhoneMatches(phone,{id:'777@g.us'},keys)).toBe(false);
});
test('advertiser charts preserve measured daily totals and never invent real views',()=>{
 const series=advertiserSeries([{day:'2026-12-03',value:2}],[{day:'2026-12-03',count:4,reach:1000}],null,new Date('2026-12-05T01:00:00Z'));
 expect(series.campaigns).toHaveLength(30);
 expect(series.campaigns.at(-2)).toEqual({day:'2026-12-03',value:2});
 expect(series.published.at(-2)?.value).toBe(4);
 expect(series.reach.at(-2)?.value).toBe(1000);
 expect(series.views).toBeNull();
 expect(advertiserSeries([],[],[{day:'2026-12-03',value:720}],new Date('2026-12-05T01:00:00Z')).views?.at(-2)?.value).toBe(720);
});
