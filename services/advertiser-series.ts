import {completeLedgerDays} from "./financial-series";
export type DailyCount={day:string;value:number};
export type AdvertiserSeries={campaigns:DailyCount[];published:DailyCount[];reach:DailyCount[];views:DailyCount[]|null};
type Point={day:string;value:number};
export function advertiserSeries(created:Point[],published:{day:string;count:number;reach:number}[],views:Point[]|null=null,now=new Date()):AdvertiserSeries{
 const complete=(rows:Point[])=>completeLedgerDays(rows.map(p=>({day:p.day,cents:Number(p.value)})),now).map(p=>({day:p.day,value:p.cents}));
 return {campaigns:complete(created),published:complete(published.map(p=>({day:p.day,value:p.count}))),reach:complete(published.map(p=>({day:p.day,value:p.reach}))),views:views===null?null:complete(views)};
}
