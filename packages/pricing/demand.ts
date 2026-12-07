import {all,type Query} from "../db";
import {geoMatches,geoSearchKey,hours,time} from "../domain";
export function adaptiveScarcity(available:number,desired:number,demand:number,buyers:number){
 const baseline=Math.max(0,Math.min(1,1-available/Math.max(1,desired*2)));
 const confidence=Math.min(1,Math.max(0,(buyers-2)/8));
 const pressure=Math.max(0,Math.min(1,(desired+demand)/Math.max(1,available)/2));
 return {scarcity:baseline*(1-confidence)+pressure*confidence,baseline,pressure,confidence,available,desired,demand,buyers};
}
export async function observedDemand(q:Query,c:Record<string,any>,available:number,desired:number,now:number){
 const at=time(c.scheduled_at);
 const rows=await all(q,"SELECT advertiser_id,CASE WHEN geo_match IS NULL THEN geo ELSE NULL END AS legacy_geo,MAX(LEAST(desired_audience,1000000)) AS desired_audience FROM campaigns WHERE mode=$1 AND category=$2 AND id<>$3 AND scheduled_at BETWEEN $4 AND $5 AND status IN ('WAIT_ADMIN','QUOTE_READY','WAIT_PAYMENT','SCHEDULED','COMPLETED') AND created_at>=$6 AND (geo_match IS NULL OR geo_match @> $7::jsonb OR geo_match <@ $7::jsonb) GROUP BY advertiser_id,CASE WHEN geo_match IS NULL THEN geo ELSE NULL END",[c.mode,c.category,c.id??"",new Date(at-hours(24*7)).toISOString(),new Date(at+hours(24*7)).toISOString(),new Date(now-hours(24*30)).toISOString(),JSON.stringify(geoSearchKey(c.geo))]);
 // One bounded demand observation per advertiser. Sandbox and assisted inventories never mix.
 const buyers=new Map<string,number>();
 for(const r of rows)if(!r.legacy_geo||geoMatches(c.geo,r.legacy_geo)||geoMatches(r.legacy_geo,c.geo))buyers.set(r.advertiser_id,Math.max(buyers.get(r.advertiser_id)??0,Number(r.desired_audience)));
 return {...adaptiveScarcity(available,desired,[...buyers.values()].reduce((a,b)=>a+b,0),buyers.size),mode:c.mode,observedAt:new Date(now).toISOString(),windowDays:7};
}
