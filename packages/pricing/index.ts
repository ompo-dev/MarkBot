import {
  categories,
  AdPresentation,
  geoKeys,
  type Geo,
  type Rules,
  requireThat,
} from "../domain";
import {isBrazil} from "../domain/brazil";
export function openness(r: Rules) {
  const C = (100 * r.categories.length) / categories.length,
    D = (100 * r.days.length) / 7,
    H = 100 * Math.min(1, (r.days.length * (r.endHour - r.startHour)) / 40),
    Q = 100 * Math.min(1, r.weeklyLimit / 7);
  const E = Math.max(
    0,
    100 -
      (r.exclusive ? 30 : 0) -
      (r.minNoticeHours > 72 ? 20 : 0) -
      (r.formatRestriction||r.formats&&r.formats.length<AdPresentation.options.length ? 15 : 0) -
      (r.extraReview ? 20 : 0),
  );
  const iap = Math.round(0.25 * C + 0.2 * D + 0.2 * H + 0.2 * Q + 0.15 * E);
  return { iap, shareBps: 1000 + 80 * iap, components: { C, D, H, Q, E } };
}
export function quote(
  members: number,
  geo: Geo,
  shareBps: number,
  minPayoutCents: number,
) {
  const brazilDefault=geo.country&&!geo.continent&&isBrazil(geo.country);
  const filterCount=geoKeys.filter(key=>geo[key]&&!(key==="country"&&brazilDefault)).length;
  const factor = [7000, 7500, 8500, 9000, 10000, 14500, 17000][filterCount];
  const denom = 10000 - shareBps - 600;
  requireThat(denom > 0, "PLACEMENT_INVIAVEL");
  const floor = Math.max(
    Math.ceil((350 * 10000) / denom),
    Math.ceil((minPayoutCents * 10000) / shareBps),
  );
  const gross = Math.max(
    Math.round((((15000 * members) / 1000) * factor) / 10000),
    floor,
  );
  const admin = Math.floor((gross * shareBps) / 10000),
    platform = gross - admin,
    cost = 150 + Math.ceil((gross * 600) / 10000);
  return {
    gross,
    admin,
    platform,
    cost,
    shareBps,
    floor,
    contribution: platform - cost,
    viable: admin >= minPayoutCents && platform - cost >= 200,
  };
}
const currencyFormatter=new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"});
export const brl = (n: number) => currencyFormatter.format(n/100);
export const pricingV2={baseCentsPerThousand:15000,maxPremiumBps:7000,weights:{geo:3000,category:2000,scarcity:2000,time:1500,urgency:1000,complexity:500},fixedCents:150,variableBps:600,contributionCents:200};
export type PricingFactors=Record<keyof typeof pricingV2.weights,number>;
export type PricingParameters=typeof pricingV2;
export function quoteV2(members:number,shareBps:number,minPayoutCents:number,factors:PricingFactors,p:PricingParameters=pricingV2){
  requireThat(Number.isSafeInteger(members)&&members>0&&Number.isInteger(shareBps)&&shareBps>=1000&&shareBps<=9000&&Number.isSafeInteger(minPayoutCents)&&minPayoutCents>=0,"INVALID_PRICING_INPUT",400);
  const keys=Object.keys(pricingV2.weights) as (keyof PricingFactors)[];
  requireThat([p.baseCentsPerThousand,p.maxPremiumBps,p.fixedCents,p.variableBps,p.contributionCents,...keys.map(k=>p.weights[k])].every(x=>Number.isSafeInteger(x)&&x>=0)&&keys.reduce((n,k)=>n+p.weights[k],0)===10000&&p.baseCentsPerThousand>0&&p.maxPremiumBps<=10000,"INVALID_PRICING_PARAMETERS");
  requireThat(keys.every(k=>Number.isFinite(factors[k])&&factors[k]>=0&&factors[k]<=1),"INVALID_PRICING_FACTORS",400);
  const score=keys.reduce((n,k)=>n+p.weights[k]*factors[k],0)/10000;
  const premiumBps=Math.round(p.maxPremiumBps*score);
  const centsPerThousand=p.baseCentsPerThousand*(10000+premiumBps)/10000;
  const denom=10000-shareBps-p.variableBps;
  requireThat(denom>0,"PLACEMENT_INVIAVEL");
  const floor=Math.max(1,Math.ceil((p.fixedCents+p.contributionCents)*10000/denom),Math.ceil(minPayoutCents*10000/shareBps));
  let gross=Math.max(floor,Math.round(members*p.baseCentsPerThousand*(10000+premiumBps)/10000000));
  const split=(g:number)=>{const admin=Math.floor(g*shareBps/10000),platform=g-admin,cost=p.fixedCents+Math.ceil(g*p.variableBps/10000);return {admin,platform,cost,contribution:platform-cost}};
  // At cent boundaries rounding may violate the floor by one cent.
  while(split(gross).admin<minPayoutCents||split(gross).contribution<p.contributionCents)gross++;
  return {gross,...split(gross),shareBps,floor,viable:true,version:2,score,premiumBps,centsPerThousand:Math.round(centsPerThousand),factors:{...factors},parameters:p};
}
const hourFormatter=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Sao_Paulo",hour:"2-digit",hourCycle:"h23"});
export function pricingFactors(geo:Geo,scheduledAt:number|undefined,now:number,creative?:{presentation?:string;format?:string;media?:unknown[]},scarcity=0,categoryPrecision=0):PricingFactors{
  const hour=scheduledAt===undefined?0:Number(hourFormatter.format(new Date(scheduledAt)));
  const country=geo.country&&!isBrazil(geo.country);
  const depth=geo.street?1:geo.neighborhood?.85:geo.city?.65:geo.state?.35:country?.15:geo.continent?.05:0;
  const geoPrecision=Math.min(1,.8*depth+.2*geoKeys.filter(key=>key==="country"?country:geo[key]).length/geoKeys.length);
  return {geo:geoPrecision,category:categoryPrecision,scarcity,time:hour>=18&&hour<22?1:hour>=8&&hour<18?.5:0,urgency:scheduledAt===undefined?0:Math.max(0,Math.min(1,1-(scheduledAt-now)/86400000/3)),complexity:creative?.format==="CAROUSEL"||creative?.presentation==="CAROUSEL"?1:creative?.presentation==="VIDEO"?.8:creative?.media?.length?.5:creative?.presentation==="LIST"?.3:creative?.presentation==="BUTTONS"||creative?.presentation==="CTA"?.2:0};
}
