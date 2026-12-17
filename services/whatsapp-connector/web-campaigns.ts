import {z} from "zod";
import {all,one} from "../../packages/db";
import {CampaignInput,Creative,hours,requireThat,time,type Geo} from "../../packages/domain";
import {brazilianState,isBrazil} from "../../packages/domain/brazil";
import {readOwnedMedia,upload} from "../../packages/campaigns/media";
import type {Actor,Market} from "../../packages/campaigns/market";
import {pricingFactors,quote,quoteV2} from "../../packages/pricing";
import type {ConnectionService} from "./connection-service";

const webCampaign=CampaignInput.omit({mode:true});
const draft=z.object({campaign:webCampaign,creative:Creative}).strict();
const priceInput=webCampaign.pick({geo:true,desiredAudience:true}).extend({
  scheduledAt:webCampaign.shape.scheduledAt.optional(),
  category:webCampaign.shape.category.optional(),
  presentation:Creative.shape.presentation,
  hasMedia:z.boolean().optional(),
}).strict();
const previewKind="WEB_CAMPAIGN_PREVIEW";

function brazilianCampaignGeo(geo:Geo):Geo{
  requireThat(!geo.country||isBrazil(geo.country),"BRAZIL_ONLY_CAMPAIGN",400);
  const state=geo.state?brazilianState(geo.state)?.uf:undefined;
  requireThat(!geo.state||state,"INVALID_BRAZIL_STATE",400);
  return {country:"Brasil",state,city:geo.city,neighborhood:geo.neighborhood,street:geo.street};
}

export class WebCampaigns {
  constructor(private market:Market,private connector:ConnectionService){}

  private async consent(a:Actor){
    return one(this.market.db,"SELECT identity_hash FROM self_chat_consent WHERE admin_id=$1 AND enabled",[a.id]);
  }

  async price(a:Actor,input:unknown){
    this.market.role(a,"ADMIN");
    const x=priceInput.parse(input),at=x.scheduledAt?time(x.scheduledAt):undefined,now=this.market.now();
    requireThat(at===undefined||at>now+hours(12),"BOOKING_CUTOFF");
    const geo=brazilianCampaignGeo(x.geo);
    const config=await this.market.pricingConfig(this.market.db);
    const creative={presentation:x.presentation,media:x.hasMedia?[{kind:x.presentation}]:[]};
    const estimate=(members:number,scarcity=0)=>config.version===2
      ? quoteV2(members,1000,0,pricingFactors(geo,at,now,creative,scarcity,1),config.parameters)
      : quote(members,geo,1000,0);
    const reference=estimate(1000);
    const inventory=x.category&&x.scheduledAt?await this.market.estimateInventory({...x,geo,category:x.category,scheduledAt:x.scheduledAt,creative}):null;
    const estimatedCents=inventory&&inventory.coverage>=x.desiredAudience?inventory.cost:estimate(x.desiredAudience,at===undefined?0:1).gross;
    return {centsPerThousand:"centsPerThousand" in reference?reference.centsPerThousand:reference.gross,estimatedCents};
  }

  async upload(a:Actor,file:File){
    this.market.role(a,"ADMIN");
    requireThat(await this.consent(a),"SELF_CHAT_DISABLED");
    return upload(this.market,await this.market.linkedAdvertiser(a),file);
  }

  async create(a:Actor,input:unknown){
    this.market.role(a,"ADMIN");
    const {campaign,creative}=draft.parse(input);
    const geo=brazilianCampaignGeo(campaign.geo);
    requireThat(!["BUTTONS","LIST"].includes(creative.presentation??"")||creative.actions?.length,"INVALID_ACTIONS",400);
    requireThat(process.env.MARKBOT_MODE!=="cloud-sandbox"||!creative.media.length,"PERSISTENT_STORAGE_REQUIRED",503);
    const consent=await this.consent(a);
    requireThat(consent,"SELF_CHAT_DISABLED");
    const profile=await this.market.linkedAdvertiser(a);
    const created=await this.market.createCampaign(profile,{...campaign,geo,mode:"SIMULATED"},{creative,enqueue:async(q,cid,rid)=>{
      const current=await one(q,"SELECT 1 FROM self_chat_consent WHERE admin_id=$1 AND identity_hash=$2 AND enabled FOR SHARE",[a.id,consent.identity_hash]);
      requireThat(current,"SELF_CHAT_DISABLED");
      await q.query("INSERT INTO outbox(id,user_id,text,kind) VALUES($1,$2,$3,$4)",[rid,a.id,consent.identity_hash,previewKind]);
      await q.query("INSERT INTO job_outbox(id,queue,kind) VALUES($1,'whatsapp','flush')",[rid]);
      await this.market.event(q,a.id,"WEB_CAMPAIGN_DRAFT_CREATED",cid);
    }});
    return {...created,preview:creative,scheduledAt:campaign.scheduledAt,whatsapp:"PENDING"};
  }

  async status(a:Actor,cid:string){
    this.market.role(a,"ADMIN");
    const row=await one(this.market.db,`
      SELECT r.state,r.created_at,c.scheduled_at,c.status,o.text AS identity,v.id AS revision_id,v.content_hash
      FROM outbox o JOIN creatives v ON v.id=o.id JOIN campaigns c ON c.id=v.campaign_id
      JOIN ai_advertiser_profiles p ON p.admin_id=o.user_id AND p.advertiser_id=c.advertiser_id
      LEFT JOIN self_chat_receipts r ON r.admin_id=o.user_id AND r.identity_hash=o.text AND r.event_id=o.id AND r.direction='OUT'
      WHERE c.id=$1 AND o.user_id=$2 AND o.kind=$3`,[cid,a.id,previewKind]);
    requireThat(row,"NOT_FOUND",404);
    let whatsapp="PENDING";
    if(row.state==="SENT")whatsapp="SENT";
    else if(row.state==="UNCERTAIN"||row.state==="CLAIMED"&&time(row.created_at)<this.market.now()-120000)whatsapp="UNCERTAIN";
    else if(time(row.scheduled_at)<=this.market.now()||row.status==="CANCELLED")whatsapp="EXPIRED";
    else if((await this.consent(a))?.identity_hash!==row.identity)whatsapp="CONSENT_REQUIRED";
    return {whatsapp,status:row.status,revisionId:row.revision_id,hash:row.content_hash};
  }

  async approve(a:Actor,cid:string,revisionId:string,digest:string){
    this.market.role(a,"ADMIN");
    const draft=await one(this.market.db,`
      SELECT c.advertiser_id,o.text AS identity FROM outbox o JOIN creatives v ON v.id=o.id
      JOIN campaigns c ON c.id=v.campaign_id JOIN ai_advertiser_profiles p ON p.admin_id=o.user_id AND p.advertiser_id=c.advertiser_id
      WHERE c.id=$1 AND v.id=$2 AND o.user_id=$3 AND o.kind=$4`,[cid,revisionId,a.id,previewKind]);
    requireThat(draft,"NOT_FOUND",404);
    const profile:Actor={id:draft.advertiser_id,name:"Anunciante",role:"ADVERTISER"};
    return this.market.approveCreative(profile,cid,revisionId,digest,async(q,c)=>{
      requireThat(time(c.scheduled_at)>this.market.now()+hours(12),"BOOKING_CUTOFF");
      const consent=await one(q,"SELECT 1 FROM self_chat_consent WHERE admin_id=$1 AND identity_hash=$2 AND enabled FOR SHARE",[a.id,draft.identity]);
      requireThat(consent,"SELF_CHAT_DISABLED");
      await q.query("INSERT INTO ai_checkout_intents(campaign_id,admin_id,identity_hash,max_cents,upfront) VALUES($1,$2,$3,$4,true)",[cid,a.id,draft.identity,c.budget_cents]);
    });
  }

  async flush(a:Actor,identity:string){
    const rows=await all(this.market.db,`
      SELECT v.id,v.content,c.advertiser_id FROM outbox o JOIN creatives v ON v.id=o.id
      JOIN campaigns c ON c.id=v.campaign_id JOIN ai_advertiser_profiles p ON p.admin_id=o.user_id AND p.advertiser_id=c.advertiser_id
      WHERE o.user_id=$1 AND o.text=$2 AND o.kind=$3 AND c.scheduled_at>$4 AND c.status NOT IN ('CANCELLED','EXPIRED')
      AND NOT EXISTS(SELECT 1 FROM self_chat_receipts r WHERE r.admin_id=o.user_id AND r.identity_hash=o.text AND r.event_id=o.id AND r.direction='OUT')
      ORDER BY o.created_at LIMIT 5`,[a.id,identity,previewKind,new Date(this.market.now()).toISOString()]);
    for(const row of rows){
      if((await this.consent(a))?.identity_hash!==identity||!this.connector.hasConnectedIdentity(a,identity))break;
      const claim=await one(this.market.db,"INSERT INTO self_chat_receipts(admin_id,identity_hash,event_id,direction,state) VALUES($1,$2,$3,'OUT','CLAIMED') ON CONFLICT DO NOTHING RETURNING event_id",[a.id,identity,row.id]);
      if(!claim)continue;
      let transportId:string|null=null;
      try{
        const creative=Creative.parse(row.content);
        const assets=await Promise.all(creative.media.map(async asset=>({...await readOwnedMedia(this.market,row.advertiser_id,asset.ref,asset.kind),kind:asset.kind})));
        const format=creative.presentation??(creative.format==="CAROUSEL"?"CAROUSEL":assets[0]?.kind??(creative.link?"CTA":"TEXT"));
        requireThat((await this.consent(a))?.identity_hash===identity,"SELF_CHAT_DISABLED");
        transportId=await this.connector.previewCreative(a,identity,format,creative.text,creative.link,assets,"Prévia do seu anúncio",creative);
      }catch{/* A transport error can occur after submission. Preserve the receipt. */}
      await this.market.db.query("UPDATE self_chat_receipts SET state=$4,transport_id=$5 WHERE admin_id=$1 AND identity_hash=$2 AND event_id=$3 AND direction='OUT'",[a.id,identity,row.id,transportId?"SENT":"UNCERTAIN",transportId]);
    }
  }
}
