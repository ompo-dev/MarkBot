import {all,one,type Query,type Database} from "../packages/db";
import {id,hash,requireThat} from "../packages/domain";
import type {Actor} from "../packages/campaigns/market";

export async function prepareTrackingLinks(q:Query,deliveryId:string,creative:{link?:string;cardLinks?:string[];format?:string;presentation?:string;media?:unknown[]}){
  const urls=creative.cardLinks?.length?creative.cardLinks:creative.link?(creative.format==="CAROUSEL"||creative.presentation==="CAROUSEL"?(creative.media??[]).map(()=>creative.link!):[creative.link]):[];
  if(!urls.length)return [];
  const entries=urls.map((url,index)=>{
    const parsed=new URL(url);
    requireThat(parsed.protocol==="https:"&&!parsed.username&&!parsed.password,"INVALID_TRACKING_DESTINATION");
    return {id:id(),action_index:index,target_url:parsed.href};
  });
  await q.query("INSERT INTO tracking_links(id,delivery_id,action_index,target_url) SELECT x.id,$1,x.action_index,x.target_url FROM jsonb_to_recordset($2::jsonb) AS x(id text,action_index integer,target_url text) ON CONFLICT(delivery_id,action_index) DO NOTHING",[deliveryId,JSON.stringify(entries)]);
  const saved=await all(q,"SELECT id,action_index,target_url FROM tracking_links WHERE delivery_id=$1 ORDER BY action_index",[deliveryId]);
  requireThat(saved.length===entries.length&&saved.every((x,i)=>x.action_index===i&&x.target_url===entries[i].target_url),"TRACKING_CREATIVE_CONFLICT",409);
  return saved;
}
function trackingEnabled(){return process.env.MARKBOT_TRACKING_ENABLED==="true";}
export async function publicationCreative(q:Query,deliveryId:string,creative:Record<string,any>,base=process.env.MARKBOT_TRACKING_BASE_URL){
  if(!trackingEnabled()||!base)return {content:creative,tracking:false};
  const origin=new URL(base);
  requireThat(origin.protocol==="https:"&&!origin.username&&!origin.password&&origin.pathname==="/"&&!origin.search&&!origin.hash,"INVALID_TRACKING_BASE_URL");
  const links=await prepareTrackingLinks(q,deliveryId,creative);
  const urls=links.map(l=>new URL("/r/"+encodeURIComponent(l.id),origin).href);
  if(!urls.length)return {content:creative,tracking:false};
  const content={...creative};
  if(creative.format==="CAROUSEL"||creative.presentation==="CAROUSEL"){content.cardLinks=urls;delete content.link;}else content.link=urls[0];
  return {content,tracking:true};
}
export async function clickRedirect(db:Database,linkId:string){
  // No tracking for previews or simulated deliveries. No phone numbers, IPs or device fingerprints stored.
  requireThat(trackingEnabled(),"TRACKING_DISABLED",404);
  // Keep click ingestion independent of the marketplace-wide exclusive fence.
  // A shared fence + unique event scope retains transaction/restore coordination.
  const click=id();
  const run=async(q:Query)=>{
    const link=await one(q,"SELECT t.*,l.status,l.evidence FROM tracking_links t JOIN deliveries l ON l.id=t.delivery_id WHERE t.id=$1",[linkId]);
    requireThat(link&&["PUBLISHED","SETTLED"].includes(link.status)&&link.evidence?.realPublication===true,"NOT_FOUND",404);
    const target=new URL(link.target_url);
    requireThat(target.protocol==="https:"&&!target.username&&!target.password,"INVALID_TRACKING_DESTINATION");
    await q.query("INSERT INTO metric_events(id,delivery_id,event_key,kind,source,occurred_at,tracking_link_id) VALUES($1,$2,$3,'CLICK','LINK_REDIRECT',now(),$4)",[click,link.delivery_id,"click:"+click,linkId]);
    target.searchParams.set("mb_click",click);
    return {url:target.href};
  };
  return db.scopedTx?db.scopedTx("tracking-click:"+click,run):db.tx(run);
}
export async function recordConversion(db:Database,actor:Actor,input:{clickId:string;externalId:string;valueCents?:number}){
  requireThat(trackingEnabled()&&actor.role==="ADVERTISER","FORBIDDEN",403);
  requireThat(typeof input.externalId==="string"&&input.externalId.length>0&&input.externalId.length<=128&&(input.valueCents===undefined||Number.isSafeInteger(input.valueCents)&&input.valueCents>=0&&input.valueCents<=100000000),"INVALID_CONVERSION",400);
  const key="conversion:"+hash(actor.id+":"+input.externalId);
  const run=async(q:Query)=>{
    const click=await one(q,"SELECT e.id,e.delivery_id,e.tracking_link_id FROM metric_events e JOIN deliveries l ON l.id=e.delivery_id JOIN proposals p ON p.id=l.proposal_id JOIN campaigns c ON c.id=p.campaign_id WHERE e.id=$1 AND e.kind='CLICK' AND e.source='LINK_REDIRECT' AND c.advertiser_id=$2 AND l.evidence->>'realPublication'='true' AND l.status IN ('PUBLISHED','SETTLED') AND e.occurred_at>=now()-interval '30 days'",[input.clickId,actor.id]);
    requireThat(click,"NOT_FOUND",404);
    const inserted=await one(q,"INSERT INTO metric_events(id,delivery_id,event_key,kind,source,occurred_at,tracking_link_id,attributed_click_id,value_cents) VALUES($1,$2,$3,'CONVERSION','ADVERTISER_REPORTED',now(),$4,$5,$6) ON CONFLICT(event_key) DO NOTHING RETURNING id",[id(),click.delivery_id,key,click.tracking_link_id,click.id,input.valueCents??null]);
    if(!inserted){const previous=await one(q,"SELECT attributed_click_id,value_cents FROM metric_events WHERE event_key=$1",[key]);requireThat(previous?.attributed_click_id===click.id&&(previous.value_cents??null)===(input.valueCents??null),"CONVERSION_CONFLICT");}
    return {accepted:true,duplicate:!inserted,source:"ADVERTISER_REPORTED"};
  };
  return db.scopedTx?db.scopedTx(key,run):db.tx(run);
}
export async function campaignMetrics(q:Query,campaignId:string){
  const row=await one(q,"SELECT count(*) FILTER(WHERE l.evidence->>'realPublication'='true' AND l.status IN ('PUBLISHED','SETTLED'))::int AS verified,count(*) FILTER(WHERE l.evidence->>'realPublication'='true' AND l.status IN ('PUBLISHED','SETTLED') AND EXISTS(SELECT 1 FROM tracking_links t WHERE t.delivery_id=l.id))::int AS tracked,sum(p.gross_cents) FILTER(WHERE l.evidence->>'realPublication'='true' AND l.status IN ('PUBLISHED','SETTLED'))::bigint AS spent FROM deliveries l JOIN proposals p ON p.id=l.proposal_id WHERE p.campaign_id=$1",[campaignId]);
  const tracked=Number(row?.tracked??0),verified=Number(row?.verified??0);
  const events=await one(q,"SELECT count(*) FILTER(WHERE e.kind='CLICK' AND e.source='LINK_REDIRECT')::int AS clicks,count(*) FILTER(WHERE e.kind='CONVERSION' AND e.source='ADVERTISER_REPORTED')::int AS conversions,sum(e.value_cents) FILTER(WHERE e.kind='CONVERSION' AND e.source='ADVERTISER_REPORTED')::bigint AS value FROM metric_events e JOIN deliveries l ON l.id=e.delivery_id JOIN proposals p ON p.id=l.proposal_id WHERE p.campaign_id=$1 AND l.evidence->>'realPublication'='true'",[campaignId]);
  return {verifiedRealPublications:verified,spentCents:verified?Number(row?.spent??0):null,actualViews:null,clicks:tracked?Number(events?.clicks??0):null,conversions:tracked&&Number(events?.conversions)>0?Number(events.conversions):null,conversionValueCents:events?.value==null?null:Number(events.value),clickScope:tracked?"RAW_LINK_REQUESTS":null,conversionScope:tracked?"ADVERTISER_REPORTED":null};
}
export async function campaignMetricsMany(q:Query,campaignIds:string[]){
  const rows=await all(q,"SELECT p.campaign_id,count(*)::int AS verified,count(*) FILTER(WHERE EXISTS(SELECT 1 FROM tracking_links t WHERE t.delivery_id=l.id))::int AS tracked,sum(p.gross_cents)::bigint AS spent FROM deliveries l JOIN proposals p ON p.id=l.proposal_id WHERE p.campaign_id=ANY($1::text[]) AND l.evidence->>'realPublication'='true' AND l.status IN ('PUBLISHED','SETTLED') GROUP BY p.campaign_id",[campaignIds]);
  const events=await all(q,"SELECT p.campaign_id,count(*) FILTER(WHERE e.kind='CLICK' AND e.source='LINK_REDIRECT')::int AS clicks,count(*) FILTER(WHERE e.kind='CONVERSION' AND e.source='ADVERTISER_REPORTED')::int AS conversions,sum(e.value_cents) FILTER(WHERE e.kind='CONVERSION' AND e.source='ADVERTISER_REPORTED')::bigint AS value FROM metric_events e JOIN deliveries l ON l.id=e.delivery_id JOIN proposals p ON p.id=l.proposal_id WHERE p.campaign_id=ANY($1::text[]) AND l.evidence->>'realPublication'='true' GROUP BY p.campaign_id",[campaignIds]);
  const byId=new Map(rows.map(r=>[r.campaign_id,r])),eventById=new Map(events.map(r=>[r.campaign_id,r]));
  return new Map(campaignIds.map(cid=>{const row=byId.get(cid),event=eventById.get(cid),tracked=Number(row?.tracked??0),verified=Number(row?.verified??0);return [cid,{verifiedRealPublications:verified,spentCents:verified?Number(row?.spent??0):null,actualViews:null,clicks:tracked?Number(event?.clicks??0):null,conversions:tracked&&Number(event?.conversions)>0?Number(event?.conversions):null,conversionValueCents:event?.value==null?null:Number(event.value),clickScope:tracked?"RAW_LINK_REQUESTS":null,conversionScope:tracked?"ADVERTISER_REPORTED":null}]}));
}
