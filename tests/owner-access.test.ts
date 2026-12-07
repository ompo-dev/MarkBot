import {test,expect} from 'bun:test';
import {isOwner} from '../services/owner-access';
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
