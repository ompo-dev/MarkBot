import { type Database, type Query, type Row, one, all } from "../db";
import {
  id,
  hash,
  canonicalJson,
  requireThat,
  DomainError,
  CampaignInput,
  DestinationInput,
  Creative,
  GroupSettingsInput,
  adPresentation,
  Rules,
  geoMatches,
  geoInventoryKeys,
  geoSearchKey,
  localWindow,
  hours,
  time,
  type Rules as RuleSet,
} from "../domain";
import { openness, quote, quoteV2, pricingFactors, brl } from "../pricing";
import {selectInventory} from "../pricing/inventory";
import type {InventoryMemo} from "../pricing/cache";
import {occurrences,saveOccurrences,sufficientCoverage} from "./recurrence";
import {observedDemand} from "../pricing/demand";
import {prepareTrackingLinks,campaignMetricsMany,publicationCreative} from "../../services/campaign-metrics";
import { FakeConnector } from "../../services/whatsapp-connector";
import { randomBytes } from "node:crypto";
export type Actor = {
  id: string;
  role: "ADVERTISER" | "ADMIN" | "OPERATOR";
  name: string;
};
const active = [
  "HELD",
  "PAYMENT_LOCK",
  "BOOKED",
  "DISPATCHING",
  "ASSISTED_PENDING",
  "PUBLISHED",
  "UNCERTAIN",
  "SETTLED",
  "DISPUTED",
];
const min = (...n: number[]) => Math.min(...n);
const iso = (n: number) => new Date(n).toISOString();
const mode = () => process.env.MARKBOT_MODE ?? "development";
const localDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",dateStyle:"short"});
const localDateTime=new Intl.DateTimeFormat("pt-BR",{timeZone:"America/Sao_Paulo",year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"numeric",second:"numeric"});
export class Market {
  constructor(
    public db: Database,
    public now = () => Date.now(),
    public connector = new FakeConnector(),
    public inventoryMemo?:InventoryMemo,
  ) {}
  private scoped<T>(scope:string|string[], fn:(q:Query)=>Promise<T>):Promise<T>{
    return this.db.scopedTx ? this.db.scopedTx(scope,fn) : this.db.tx(fn);
  }
  role(a: Actor, r: Actor["role"]) {
    requireThat(a.role === r, "FORBIDDEN", 403);
  }
  dev() {
    requireThat(
      mode() === "development" || mode() === "test" || mode() === "cloud-sandbox",
      "SANDBOX_DISABLED",
      403,
    );
  }
  async actor(token: string,localOnly=false): Promise<Actor> {
    const u = await one(
      this.db,
      "SELECT id,role,name FROM users WHERE token_hash=$1 AND active=true AND (session_expires_at IS NULL OR session_expires_at>now()) AND (NOT $2::boolean OR (role='ADMIN' AND session_expires_at IS NOT NULL))",
      [hash(token),localOnly],
    );
    requireThat(u, "UNAUTHORIZED", 401);
    return u as Actor;
  }
  async createUser(name: string, role: Actor["role"], phone?: string,sessionExpiresAt?:string) {
    this.dev();
    const token = randomBytes(32).toString("hex"),
      uid = id();
    await this.db.query(
      "INSERT INTO users(id,name,role,phone,token_hash,verified_at,dm_opt_in,session_expires_at) VALUES($1,$2,$3,$4,$5,now(),true,$6)",
      [uid, name, role, phone ?? null, hash(token),sessionExpiresAt??null],
    );
    return { id: uid, name, role, token };
  }
  async linkedAdvertiser(a:Actor):Promise<Actor>{
    this.role(a,"ADMIN");
    const existing=await one(this.db,"SELECT advertiser_id FROM ai_advertiser_profiles WHERE admin_id=$1",[a.id]);
    if(existing)return {id:existing.advertiser_id,role:"ADVERTISER",name:"Anunciante"};
    return this.scoped("advertiser-profile:"+a.id,async q=>{
      // The parent row also serializes the first use across web and WhatsApp.
      await q.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[a.id]);
      const linked=await one(q,"SELECT advertiser_id FROM ai_advertiser_profiles WHERE admin_id=$1",[a.id]);
      const advertiserId=linked?.advertiser_id??id();
      if(!linked){
        await q.query("INSERT INTO users(id,name,role,token_hash,verified_at) VALUES($1,$2,'ADVERTISER',$3,now())",[advertiserId,"Anunciante vinculado ao administrador",hash(randomBytes(32).toString("hex"))]);
        await q.query("INSERT INTO ai_advertiser_profiles(admin_id,advertiser_id) VALUES($1,$2)",[a.id,advertiserId]);
      }
      return {id:advertiserId,role:"ADVERTISER",name:"Anunciante"};
    });
  }
  async event(q: Query, a: string | null, action: string, resource: string) {
    const eventId=id();
    await q.query(
      "INSERT INTO audit(id,actor_id,action,resource_id) VALUES($1,$2,$3,$4)",
      [eventId, a, action, resource],
    );
    if(["SANDBOX_DESTINATION_VERIFIED","CONNECTOR_GROUP_SANDBOX_AUTHORIZED","GROUP_CONFIGURED","HELD","APPROVED","REJECTED","CHANGED"].includes(action))await q.query("INSERT INTO job_outbox(id,queue,kind) VALUES($1,'market','tick') ON CONFLICT DO NOTHING",[eventId]);
  }
  async notify(
    q: Query,
    user: string,
    text: string,
    kind: string,
    proposal?: string,
  ) {
    const notificationId=id();
    await q.query(
      "WITH notification AS (INSERT INTO outbox(id,user_id,text,kind,proposal_id) VALUES($1,$2,$3,$4,$5) RETURNING id) INSERT INTO job_outbox(id,queue,kind) SELECT id,'whatsapp','flush' FROM notification ON CONFLICT DO NOTHING",
      [notificationId, user, text, kind, proposal ?? null],
    );
  }
  async pricingConfig(q:Query,selectedVersion?:number){
    const version=selectedVersion??Number(process.env.MARKBOT_PRICING_VERSION??2);
    requireThat(version===1||version===2,"UNKNOWN_PRICING_VERSION");
    const row=await one(q,"SELECT parameters FROM pricing_parameters WHERE version=$1",[version]);
    requireThat(row,"PRICING_PARAMETERS_MISSING");
    return {version,parameters:row.parameters};
  }
  async proposalEvent(q:Query,pid:string,previous:string|null,next:string,actor:string|null,reason:string){
    await q.query("INSERT INTO proposal_events(id,proposal_id,actor_id,previous_status,next_status,reason,occurred_at,event_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(event_key) DO NOTHING",[id(),pid,actor,previous,next,reason,iso(this.now()),pid+":"+reason+":"+next]);
  }
  async scheduleDelivery(q:Query,pid:string,slotAt:string,content?:Record<string,any>){
    const did=id();
    await q.query("INSERT INTO deliveries(id,proposal_id,status,publish_at) VALUES($1,$2,'SCHEDULED',$3)",[did,pid,slotAt]);
    const creative=content??(await one(q,"SELECT r.content FROM proposals p JOIN creatives r ON r.id=p.revision_id WHERE p.id=$1",[pid]))?.content;
    if(creative)await prepareTrackingLinks(q,did,creative);
    return did;
  }
  async publicationPreview(a:Actor,pid:string){
    this.role(a,"ADMIN");
    return this.db.tx(async q=>{
      const p=await one(q,"SELECT l.id,r.content FROM deliveries l JOIN proposals p ON p.id=l.proposal_id JOIN creatives r ON r.id=p.revision_id WHERE p.id=$1 AND p.admin_id=$2 AND l.status IN ('SCHEDULED','ASSISTED_PENDING')",[pid,a.id]);
      requireThat(p,"NOT_FOUND",404);
      return {...await publicationCreative(q,p.id,p.content),sandbox:true};
    });
  }
  async campaign(q: Query, a: Actor, cid: string) {
    this.role(a, "ADVERTISER");
    const c = await one(
      q,
      "SELECT * FROM campaigns WHERE id=$1 AND advertiser_id=$2",
      [cid, a.id],
    );
    requireThat(c, "NOT_FOUND", 404);
    return c;
  }
  async destination(q: Query, a: Actor, did: string) {
    this.role(a, "ADMIN");
    const d = await one(
      q,
      "SELECT * FROM destinations WHERE id=$1 AND admin_id=$2",
      [did, a.id],
    );
    requireThat(d, "NOT_FOUND", 404);
    return d;
  }
  async rule(q: Query, did: string, at = this.now()) {
    return one(
      q,
      "SELECT * FROM destination_rules WHERE destination_id=$1 AND effective_at<=$2 ORDER BY version DESC LIMIT 1",
      [did, iso(at)],
    );
  }
  async createConnection(a: Actor,q:Query=this.db) {
    this.role(a, "ADMIN");
    this.dev();
    const cid = id();
    await q.query(
      "INSERT INTO connections(id,admin_id,identity_ref,state,heartbeat_at) VALUES($1,$2,$3,$4,$5)",
      [cid, a.id, "demo:" + cid, "SIMULATED", iso(this.now())],
    );
    return {
      id: cid,
      state: "SIMULATED",
      notice: "Nenhuma conta WhatsApp conectada",
    };
  }
  async connections(a: Actor) {
    this.role(a, "ADMIN");
    return all(
      this.db,
      "SELECT * FROM connections WHERE admin_id=$1 ORDER BY created_at DESC",
      [a.id],
    );
  }
  async revokeConnection(a: Actor, cid: string) {
    this.role(a, "ADMIN");
    return this.db.tx(async (q) => {
      const c = await one(
        q,
        "SELECT * FROM connections WHERE id=$1 AND admin_id=$2",
        [cid, a.id],
      );
      requireThat(c, "NOT_FOUND", 404);
      await q.query(
        "UPDATE connections SET state='REVOKED',consent_revision=consent_revision+1 WHERE id=$1",
        [cid],
      );
      await q.query(
        "UPDATE destinations SET state='REVOKED',consent_revision=consent_revision+1 WHERE connection_id=$1",
        [cid],
      );
      await this.event(q, a.id, "CONNECTION_REVOKED", cid);
      return { state: "REVOKED" };
    });
  }
  async createDestination(a: Actor, input: unknown) {
    this.role(a, "ADMIN");
    this.dev();
    const x = DestinationInput.parse(input);
    return this.scoped("external-destination:"+x.externalId,q=>this.createDestinationRecord(q,a,x));
  }
  private async createDestinationRecord(q:Query,a:Actor,x:ReturnType<typeof DestinationInput.parse>){
    requireThat(
      x.rules.categories.includes(x.category),
      "CATEGORY_NOT_ALLOWED",
    );
    if (x.mode === "SIMULATED") {
      const c = await one(
        q,
        "SELECT id FROM connections WHERE id=$1 AND admin_id=$2 AND state='SIMULATED'",
        [x.connectionId ?? "", a.id],
      );
      requireThat(c, "CONNECTION_REQUIRED");
    } else requireThat(!x.connectionId, "ASSISTED_WITH_CONNECTION");
    requireThat(
      !(await one(q, "SELECT id FROM destinations WHERE external_id=$1", [
        x.externalId,
      ])),
      "DUPLICATE_DESTINATION",
    );
    const did = id(),
      r = openness(x.rules);
    await q.query(
      "INSERT INTO destinations(id,admin_id,external_id,name,geo,category,members,mode,connection_id,kind,geo_match) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [
        did,
        a.id,
        x.externalId,
        x.name,
        JSON.stringify(x.geo),
        x.category,
        x.members,
        x.mode,
        x.connectionId ?? null,
        x.kind??"GROUP",
        JSON.stringify(geoSearchKey(x.geo)),
      ],
    );
    await q.query(
      "INSERT INTO destination_rules(id,destination_id,version,rules,iap,share_bps,effective_at) VALUES($1,$2,1,$3,$4,$5,$6)",
      [
        id(),
        did,
        JSON.stringify(x.rules),
        r.iap,
        r.shareBps,
        iso(this.now()),
      ],
    );
    await this.event(q, a.id, "DESTINATION_CREATED", did);
    return { id: did, state: "PENDING", ...r };
  }

  async groupSettings(a:Actor,did:string){
    const d=await this.destination(this.db,a,did);
    const current=await one(this.db,"SELECT version,rules,share_bps FROM destination_rules WHERE destination_id=$1 ORDER BY version DESC LIMIT 1",[did]);
    requireThat(current,"GROUP_SETTINGS_UNAVAILABLE",404);
    return {id:did,category:d.category,geo:d.geo,rules:current.rules,enabled:d.state==="ACTIVE",version:current.version,shareBps:current.share_bps,state:d.state};
  }
  async saveConnectorGroup(a:Actor,key:string,g:{id:string;name:string;members:number;kind:string},input:unknown){
    this.role(a,"ADMIN");this.dev();
    const settings=GroupSettingsInput.parse(input),externalId="wa-sandbox:"+hash(g.id);
    requireThat(settings.rules.categories.includes(settings.category),"CATEGORY_NOT_ALLOWED");
    requireThat(Number.isInteger(g.members)&&g.members>=1&&g.members<=100000&&g.kind!=="COMMUNITY","DESTINATION_UNAVAILABLE");
    return this.scoped("external-destination:"+externalId,async q=>{
      requireThat(await one(q,"SELECT 1 FROM connector_destinations WHERE admin_id=$1 AND destination_key=$2 AND external_id=$3 FOR SHARE",[a.id,key,g.id]),"DESTINATION_NOT_SELECTED",403);
      const existing=await one(q,"SELECT id,admin_id FROM destinations WHERE external_id=$1",[externalId]);
      let did:string;
      let version=1;
      const r=openness(settings.rules),state=settings.enabled?"ACTIVE":"PAUSED";
      if(existing){
        requireThat(existing.admin_id===a.id,"DUPLICATE_DESTINATION");
        await q.lockScopes?.(["destination:"+existing.id]);
        const d=await this.destination(q,a,existing.id);
        requireThat(d.mode==="SIMULATED"&&d.state!=="REVOKED","GROUP_NOT_AVAILABLE");
        requireThat(await one(q,"SELECT 1 FROM connections WHERE id=$1 AND admin_id=$2 AND state='SIMULATED' FOR SHARE",[d.connection_id,a.id]),"GROUP_NOT_AVAILABLE");
        const last=await one(q,"SELECT version FROM destination_rules WHERE destination_id=$1 ORDER BY version DESC LIMIT 1",[d.id]);
        requireThat(last&&last.version===settings.version,"GROUP_SETTINGS_CHANGED");
        version=last.version+1;
        did=d.id;
        await q.query("INSERT INTO destination_rules(id,destination_id,version,rules,iap,share_bps,effective_at) VALUES($1,$2,$3,$4,$5,$6,$7)",[id(),did,version,JSON.stringify(settings.rules),r.iap,r.shareBps,iso(this.now())]);
      }else{
        requireThat(settings.version===undefined,"GROUP_SETTINGS_CHANGED");
        const {id:connectionId}=await this.createConnection(a,q);
        const created=await this.createDestinationRecord(q,a,DestinationInput.parse({
          externalId,name:g.name.slice(0,120),kind:g.kind,members:g.members,mode:"SIMULATED",connectionId,
          category:settings.category,geo:settings.geo,rules:settings.rules,
        }));
        did=created.id;
      }
      await q.query(`UPDATE destinations SET consent_revision=consent_revision+CASE WHEN state<>$2 OR geo<>$3::jsonb OR category<>$4 THEN 1 ELSE 0 END,
        state=$2,geo=$3,category=$4,geo_match=$5,members=$6,verified_at=$7,authorized_at=COALESCE(authorized_at,$7)
        WHERE id=$1`,[did,state,JSON.stringify(settings.geo),settings.category,JSON.stringify(geoSearchKey(settings.geo)),g.members,iso(this.now())]);
      await this.event(q,a.id,settings.enabled?"GROUP_CONFIGURED":"DESTINATION_PAUSED",did);
      return {id:did,state,version,shareBps:r.shareBps};
    });
  }
  async verifyDestination(a: Actor, did: string) {
    this.role(a, "OPERATOR");
    this.dev();
    return this.scoped("destination:"+did,async (q) => {
      const d = await one(
        q,
        "SELECT * FROM destinations WHERE id=$1 AND state='PENDING'",
        [did],
      );
      requireThat(d, "NOT_FOUND", 404);
      if (d.mode === "SIMULATED")
        requireThat(
          await one(
            q,
            "SELECT id FROM connections WHERE id=$1 AND admin_id=$2 AND state='SIMULATED'",
            [d.connection_id, d.admin_id],
          ),
          "CONNECTION_REVOKED",
        );
      await q.query(
        "UPDATE destinations SET state='ACTIVE',verified_at=$2,authorized_at=$2 WHERE id=$1",
        [did, iso(this.now())],
      );
      await this.event(q, a.id, "SANDBOX_DESTINATION_VERIFIED", did);
      return { id: did, state: "ACTIVE", verification: "SANDBOX_ONLY" };
    });
  }
  async updateRules(a: Actor, did: string, input: unknown) {
    const x = Rules.parse(input);
    return this.scoped("destination:"+did,async (q) => {
      const d = await this.destination(q, a, did);
      requireThat(d.state !== "REVOKED", "REVOKED");
      requireThat(x.categories.includes(d.category), "CATEGORY_NOT_ALLOWED");
      const last = await one(
        q,
        "SELECT version FROM destination_rules WHERE destination_id=$1 ORDER BY version DESC LIMIT 1",
        [did],
      );
      const r = openness(x),
        at = iso(this.now() + hours(24));
      await q.query(
        "INSERT INTO destination_rules(id,destination_id,version,rules,iap,share_bps,effective_at) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [id(), did, last.version + 1, JSON.stringify(x), r.iap, r.shareBps, at],
      );
      return { ...r, effectiveAt: at };
    });
  }
  async configureGroup(a:Actor,did:string,category:string,geo:unknown,input:Partial<RuleSet>){
    const g=DestinationInput.shape.geo.parse(geo),cat=DestinationInput.shape.category.parse(category);
    return this.scoped("destination:"+did,async q=>{
      const d=await this.destination(q,a,did);requireThat(d.mode==="SIMULATED"&&d.state!=="REVOKED","GROUP_NOT_AVAILABLE");
      const last=await one(q,"SELECT version,rules FROM destination_rules WHERE destination_id=$1 ORDER BY version DESC LIMIT 1",[did]);
      const x=Rules.parse({...last.rules,...input}),r=openness(x);
      requireThat(x.categories.includes(cat),"CATEGORY_NOT_ALLOWED");
      await q.query("UPDATE destinations SET category=$2,geo=$3,consent_revision=consent_revision+1,geo_match=$4 WHERE id=$1",[did,cat,JSON.stringify(g),JSON.stringify(geoSearchKey(g))]);
      await q.query("INSERT INTO destination_rules(id,destination_id,version,rules,iap,share_bps,effective_at) VALUES($1,$2,$3,$4,$5,$6,$7)",[id(),did,last.version+1,JSON.stringify(x),r.iap,r.shareBps,iso(this.now())]);
      await this.event(q,a.id,"GROUP_CONFIGURED",did);
    });
  }
  // Internal sandbox-only enrollment after the connector has rechecked live group administration.
  async activateConnectorGroup(a:Actor,did:string,externalId:string){
    this.dev();requireThat(externalId.startsWith("wa-sandbox:"),"CONNECTOR_GROUP_REQUIRED");
    return this.db.tx(async q=>{
      const d=await this.destination(q,a,did);
      requireThat(d.mode==="SIMULATED"&&d.external_id===externalId&&d.state!=="REVOKED","GROUP_NOT_AVAILABLE");
      requireThat(await one(q,"SELECT id FROM connections WHERE id=$1 AND admin_id=$2 AND state='SIMULATED'",[d.connection_id,a.id]),"CONNECTION_REVOKED");
      await q.query("UPDATE destinations SET state='ACTIVE',verified_at=$2,authorized_at=$2 WHERE id=$1",[did,iso(this.now())]);
      await this.event(q,a.id,"CONNECTOR_GROUP_SANDBOX_AUTHORIZED",did);
    });
  }
  async pauseDestination(a: Actor, did: string, revoke = false) {
    return this.db.tx(async (q) => {
      await this.destination(q, a, did);
      await q.query(
        "UPDATE destinations SET state=$2,consent_revision=consent_revision+1 WHERE id=$1",
        [did, revoke ? "REVOKED" : "PAUSED"],
      );
      await this.event(
        q,
        a.id,
        revoke ? "DESTINATION_REVOKED" : "DESTINATION_PAUSED",
        did,
      );
      return { state: revoke ? "REVOKED" : "PAUSED" };
    });
  }
  async listDestinations(a: Actor) {
    this.role(a, "ADMIN");
    return all(
      this.db,
      "SELECT d.*,r.iap,r.share_bps FROM destinations d LEFT JOIN LATERAL (SELECT iap,share_bps FROM destination_rules WHERE destination_id=d.id AND effective_at<=$2 ORDER BY version DESC LIMIT 1) r ON true WHERE d.admin_id=$1 ORDER BY d.created_at DESC",
      [a.id, iso(this.now())],
    );
  }
  async createCampaign(a: Actor, input: unknown, initial?:{
    creative:Creative; enqueue:(q:Query,cid:string,revisionId:string)=>Promise<void>;
  }) {
    this.role(a, "ADVERTISER");
    this.dev();
    const x = CampaignInput.parse(input);
    requireThat(time(x.scheduledAt) > this.now() + hours(12), "BOOKING_CUTOFF");
    const cid = id();
    const config=await this.pricingConfig(this.db);
    return this.scoped("campaign:"+cid,async q=>{
    await q.query(
      "INSERT INTO campaigns(id,advertiser_id,title,category,geo,desired_audience,budget_cents,scheduled_at,mode,pricing_version,geo_match) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
      [
        cid,
        a.id,
        x.title,
        x.category,
        JSON.stringify(x.geo),
        x.desiredAudience,
        x.budgetCents,
        x.scheduledAt,
        x.mode,
        config.version,
        JSON.stringify(geoSearchKey(x.geo)),
      ],
    );
    await q.query("INSERT INTO campaign_windows(id,campaign_id,starts_at,ends_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[id(),cid,x.scheduledAt,iso(time(x.scheduledAt)+60000)]);
    await saveOccurrences(q,cid,x.scheduledAt,x.recurringSlots,x.budgetCents,this.now());
    if(!initial)return {id:cid,status:"DRAFT" as const};
    const revision=await this.addCreativeInTransaction(q,a,cid,initial.creative);
    await initial.enqueue(q,cid,revision.id);
    return {id:cid,status:revision.status,revisionId:revision.id,hash:revision.hash};
    });
  }
  async addCreative(a: Actor, cid: string, input: unknown) {
    const x = Creative.parse(input);
    return this.scoped("campaign:"+cid,q=>this.addCreativeInTransaction(q,a,cid,x));
  }
  private async addCreativeInTransaction(q:Query,a:Actor,cid:string,x:Creative){
      const c = await this.campaign(q, a, cid);
      requireThat(
        [
          "DRAFT",
          "PREVIEW_READY",
          "CREATIVE_APPROVED",
          "WAIT_ADMIN",
          "NO_INVENTORY",
          "QUOTE_READY",
        ].includes(c.status),
        "CAMPAIGN_LOCKED",
      );
      let totalBytes=0;
      for (const m of x.media) {
        const owned=await one(
            q,
            "SELECT ref,bytes FROM media WHERE ref=$1 AND user_id=$2 AND kind=$3",
            [m.ref, a.id, m.kind],
          );
        requireThat(owned,"MEDIA_NOT_OWNED",403);
        totalBytes+=owned.bytes;
      }
      requireThat(totalBytes<=40*1024*1024,"CREATIVE_MEDIA_TOTAL_LIMIT",400);
      const r = await one(
        q,
        "SELECT COALESCE(MAX(revision),0)::int AS n FROM creatives WHERE campaign_id=$1",
        [cid],
      );
      const rid = id(),
        digest = hash(canonicalJson(x));
      await q.query(
        "INSERT INTO creatives(id,campaign_id,revision,content,content_hash) VALUES($1,$2,$3,$4,$5)",
        [rid, cid, r.n + 1, JSON.stringify(x), digest],
      );
      await q.query(
        "UPDATE proposals SET status='CANCELLED' WHERE campaign_id=$1 AND status IN ('OFFERED','HELD')",
        [cid],
      );
      await q.query(
        "UPDATE campaigns SET status='PREVIEW_READY',approved_revision_id=NULL,quote_hash=NULL,quote_cents=NULL,quote_expires_at=NULL WHERE id=$1",
        [cid],
      );
      return {
        id: rid,
        revision: r.n + 1,
        hash: digest,
        preview: {
          label: "Publicidade",
          text: x.text,
          link: x.link,
          media: x.media,
        },
        status: "PREVIEW_READY" as const,
      };
  }
  async cancelCampaign(a:Actor,cid:string){
    return this.scoped("campaign:"+cid,async q=>{
      const c=await this.campaign(q,a,cid);
      if(c.status==="CANCELLED")return {status:"CANCELLED"};
      requireThat(["DRAFT","PREVIEW_READY","CREATIVE_APPROVED","NO_INVENTORY","WAIT_ADMIN","QUOTE_READY"].includes(c.status),"CAMPAIGN_LOCKED");
      requireThat(!await one(q,"SELECT id FROM payments WHERE campaign_id=$1",[cid]),"PAYMENT_EXISTS");
      await q.query("UPDATE proposals SET status='CANCELLED' WHERE campaign_id=$1 AND status IN ('OFFERED','HELD')",[cid]);
      await q.query("UPDATE campaigns SET status='CANCELLED',quote_hash=NULL,quote_cents=NULL,quote_expires_at=NULL WHERE id=$1",[cid]);
      await this.event(q,a.id,"CAMPAIGN_CANCELLED",cid);
      return {status:"CANCELLED"};
    });
  }
  private async reconcileOffers(q:Query,cid?:string){
    const now=iso(this.now()),cutoff=iso(this.now()+hours(12));
    await q.query("UPDATE campaigns c SET status=CASE WHEN c.scheduled_at<=$2 AND NOT EXISTS(SELECT 1 FROM payments pay WHERE pay.campaign_id=c.id AND pay.upfront AND pay.status='PAID') THEN 'EXPIRED' ELSE 'NO_INVENTORY' END,quote_hash=NULL,quote_cents=NULL,quote_expires_at=NULL WHERE c.status IN ('WAIT_ADMIN','QUOTE_READY') AND ($3::text IS NULL OR c.id=$3) AND NOT EXISTS(SELECT 1 FROM proposals p WHERE p.campaign_id=c.id AND ((p.status='OFFERED' AND p.expires_at>$1) OR (p.status='HELD' AND p.hold_until>$1)))",[now,cutoff,cid??null]);
  }
  async preview(a: Actor, cid: string) {
    await this.campaign(this.db, a, cid);
    const r = await one(
      this.db,
      "SELECT * FROM creatives WHERE campaign_id=$1 ORDER BY revision DESC LIMIT 1",
      [cid],
    );
    requireThat(r, "NO_CREATIVE", 404);
    return {
      id: r.id,
      hash: r.content_hash,
      preview: { label: "Publicidade", ...r.content },
    };
  }
  async canEditExisting(a:Actor,cid:string){
    const c=await this.campaign(this.db,a,cid);
    return c.mode==="SIMULATED"&&["CREATIVE_APPROVED","NO_INVENTORY","WAIT_PAYMENT"].includes(c.status)&&time(c.scheduled_at)>this.now()+hours(12)&&!await one(this.db,"SELECT id FROM proposals WHERE campaign_id=$1 LIMIT 1",[cid]);
  }
  async editExisting(a:Actor,cid:string,previous:string,input:unknown){
    this.dev();const x=Creative.parse(input);
    return this.db.tx(async q=>{
      const c=await this.campaign(q,a,cid);
      requireThat(c.mode==="SIMULATED"&&["CREATIVE_APPROVED","NO_INVENTORY","WAIT_PAYMENT"].includes(c.status)&&time(c.scheduled_at)>this.now()+hours(12)&&c.approved_revision_id===previous&&!await one(q,"SELECT id FROM proposals WHERE campaign_id=$1 LIMIT 1",[cid]),"CAMPAIGN_LOCKED");
      let bytes=0;for(const asset of x.media){const owned=await one(q,"SELECT bytes FROM media WHERE ref=$1 AND user_id=$2 AND kind=$3",[asset.ref,a.id,asset.kind]);requireThat(owned,"MEDIA_NOT_OWNED");bytes+=owned.bytes;}
      requireThat(bytes<=40*1024*1024,"CREATIVE_MEDIA_TOTAL_LIMIT");
      const last=await one(q,"SELECT COALESCE(MAX(revision),0)::int AS n FROM creatives WHERE campaign_id=$1",[cid]),rid=id();
      await q.query("INSERT INTO creatives(id,campaign_id,revision,content,content_hash,approved_at,approved_by) VALUES($1,$2,$3,$4,$5,$6,$7)",[rid,cid,last.n+1,JSON.stringify(x),hash(canonicalJson(x)),iso(this.now()),a.id]);
      await q.query("UPDATE campaigns SET approved_revision_id=$2,title=$3 WHERE id=$1",[cid,rid,x.text.slice(0,120)]);
      await this.event(q,a.id,"CAMPAIGN_CREATIVE_EDITED",cid);
      return {id:rid};
    });
  }
  async approveCreative(a: Actor, cid: string, rid: string, digest: string, onApproval?:(q:Query,campaign:Row)=>Promise<void>) {
    return this.scoped("campaign:"+cid,async (q) => {
      const c = await this.campaign(q, a, cid);
      requireThat(c.status === "PREVIEW_READY", "INVALID_STATE");
      const r = await one(
        q,
        "SELECT * FROM creatives WHERE campaign_id=$1 ORDER BY revision DESC LIMIT 1",
        [cid],
      );
      requireThat(
        r && r.id === rid && r.content_hash === digest,
        "PREVIEW_CHANGED",
      );
      if(onApproval)await onApproval(q,c);
      await q.query(
        "UPDATE creatives SET approved_at=$2,approved_by=$3 WHERE id=$1",
        [rid, iso(this.now()), a.id],
      );
      await q.query(
        "UPDATE campaigns SET approved_revision_id=$2,status='CREATIVE_APPROVED' WHERE id=$1",
        [cid, rid],
      );
      return { status: "CREATIVE_APPROVED" };
    });
  }
  private eligibleRules(c:Row,d:Row,r:Row,now:number,creative?:Parameters<typeof adPresentation>[0]){
    const at=time(c.scheduled_at),rules=r.rules as RuleSet,format=creative&&adPresentation(creative);
    return d.state==="ACTIVE"&&d.mode===c.mode&&!!d.verified_at&&!!d.authorized_at&&rules.categories.includes(c.category)&&
      (!format||!rules.formats||rules.formats.some(allowed=>allowed===format))&&
      geoMatches(c.geo,d.geo)&&localWindow(new Date(at),rules)&&at-now>=hours(rules.minNoticeHours);
  }
  private eligibleSlots(at:number,rules:RuleSet,reserved:Row[]){
    let daily=0,weekly=0;
    const day=localDay.format(at);
    for(const p of reserved){
      const t=time(p.slot_at),distance=Math.abs(t-at);
      if(distance<hours(rules.gapHours))return false;
      if(distance<hours(168)&&++weekly>=rules.weeklyLimit)return false;
      if(localDay.format(t)===day&&(rules.exclusive||++daily>=rules.dailyLimit))return false;
    }
    return true;
  }
  async eligible(q: Query, c: Row, d: Row, r: Row,excludeProposal?:string) {
    const now = this.now(),
      at = time(c.scheduled_at),
      rules = r.rules as RuleSet;
    if(!this.eligibleRules(c,d,r,now))return false;
    if (d.mode === "SIMULATED") {
      const conn = await one(
        q,
        "SELECT * FROM connections WHERE id=$1 AND admin_id=$2 AND state='SIMULATED'",
        [d.connection_id, d.admin_id],
      );
      if (!conn) return false;
    }
    const reserved = await all(
      q,
      "SELECT slot_at FROM proposals WHERE destination_id=$1 AND (status=ANY($2::text[]) OR (status='OFFERED' AND campaign_id=$5 AND expires_at>$7)) AND slot_at BETWEEN $3 AND $4 AND ($6::text IS NULL OR id<>$6)",
      [d.id, active, iso(at - hours(168)), iso(at + hours(168)),c.id??"",excludeProposal??null,iso(now)],
    );
    return this.eligibleSlots(at,rules,reserved);
  }
  private async candidateInventory(q:Query,c:Row,now:number,ids?:string[]){
    // Fetch the effective rule and valid connection with each destination;
    // no per-destination DB round trips.
    const [geo,geoAlternate]=geoInventoryKeys(c.geo);
    return all(q,"SELECT d.*,r.id AS rule_id,r.rules AS rule_json,r.share_bps AS rule_share FROM destinations d JOIN LATERAL (SELECT id,rules,share_bps FROM destination_rules WHERE destination_id=d.id AND effective_at<=$4 ORDER BY version DESC LIMIT 1) r ON true WHERE d.state='ACTIVE' AND d.mode=$1 AND d.verified_at IS NOT NULL AND d.authorized_at IS NOT NULL AND ($2::text IS NULL OR d.id=$2) AND (geo_match IS NULL OR geo_match @> $3::jsonb OR geo_match @> $7::jsonb) AND ($5::text[] IS NULL OR d.id=ANY($5::text[])) AND (d.mode<>'SIMULATED' OR EXISTS(SELECT 1 FROM connections k WHERE k.id=d.connection_id AND k.admin_id=d.admin_id AND k.state='SIMULATED')) AND (r.rules->'categories') @> $6::jsonb",[c.mode,c.target_destination_id??null,JSON.stringify(geo),iso(now),ids??null,JSON.stringify([c.category]),JSON.stringify(geoAlternate)]);
  }
  private async eligibleInventory(q:Query,c:Row,inventory:Row[],now:number,existing?:Set<string>,creative?:Parameters<typeof adPresentation>[0]){
    const at=time(c.scheduled_at);
    const candidates=inventory.filter(d=>!existing?.has(d.id+":"+at)).map(d=>({d,r:{id:d.rule_id,rules:d.rule_json,share_bps:d.rule_share}})).filter(({d,r})=>this.eligibleRules(c,d,r,now,creative));
    if(!candidates.length)return [];
    const reserved=await all(q,"SELECT destination_id,slot_at FROM proposals WHERE destination_id=ANY($1::text[]) AND status IN ('HELD','PAYMENT_LOCK','BOOKED','DISPATCHING','ASSISTED_PENDING','PUBLISHED','UNCERTAIN','SETTLED','DISPUTED') AND slot_at BETWEEN $2 AND $3 UNION ALL SELECT destination_id,slot_at FROM proposals WHERE destination_id=ANY($1::text[]) AND status='OFFERED' AND campaign_id=$4 AND expires_at>$5 AND slot_at BETWEEN $2 AND $3",[candidates.map(x=>x.d.id),iso(at-hours(168)),iso(at+hours(168)),c.id??"",iso(now)]);
    const byDest=new Map<string,Row[]>();
    for(const p of reserved){let list=byDest.get(p.destination_id);if(!list)byDest.set(p.destination_id,list=[]);list.push(p);}
    return candidates.filter(({d,r})=>this.eligibleSlots(at,r.rules,byDest.get(d.id)??[]));
  }
  async estimateInventory(input:{category:string;geo:Record<string,string>;scheduledAt:string;desiredAudience?:number;budgetCents?:number;targetId?:string|null;creative?:Parameters<typeof adPresentation>[0]}){
    const at=time(input.scheduledAt);
    if(!Number.isFinite(at)||at-this.now()<=hours(12))return {cost:0,coverage:0,count:0};
    const c={category:input.category,geo:input.geo,scheduled_at:input.scheduledAt,mode:"SIMULATED",target_destination_id:input.targetId??null};
    const config=await this.pricingConfig(this.db);
    const now=this.now(),candidates=await this.eligibleInventory(this.db,c,await this.candidateInventory(this.db,c,now),now,undefined,input.creative);
    const available=candidates.reduce((n,x)=>n+x.d.members,0);
    const demand=await observedDemand(this.db,c,available,input.desiredAudience??available,this.now());
    const scarcity=demand.scarcity;
    const factors=pricingFactors(c.geo,at,now,input.creative,scarcity,1);
    const priced=candidates.map(({d,r})=>({d,price:config.version===2?quoteV2(d.members,r.share_bps,r.rules.minPayoutCents,factors,config.parameters):quote(d.members,c.geo,r.share_bps,r.rules.minPayoutCents)})).filter(x=>x.price.viable);
    if(config.version===2){
      const chosen=await (this.inventoryMemo?this.inventoryMemo.select(priced,input.budgetCents??100000000,input.desiredAudience??1000000,!input.desiredAudience):selectInventory(priced,input.budgetCents??100000000,input.desiredAudience??1000000,!input.desiredAudience));
      return {cost:chosen.cost,coverage:chosen.coverage,count:chosen.selected.length,optimal:chosen.optimal};
    }
    priced.sort((x,y)=>Number(y.d.category===c.category)-Number(x.d.category===c.category)||x.price.gross/x.d.members-y.price.gross/y.d.members||x.d.id.localeCompare(y.d.id));
    let cost=0,coverage=0,count=0;
    for(const {d,price} of priced){
      if(cost+price.gross>(input.budgetCents??100000000)||coverage>=(input.desiredAudience??1000000)*1.5)continue;
      cost+=price.gross;coverage+=d.members;count++;
    }
    return {cost,coverage,count};
  }
  async match(a: Actor, cid: string) {
    return this.scoped("campaign:"+cid,async (q) => {
      const c = await this.campaign(q, a, cid);
      requireThat(c.status === "CREATIVE_APPROVED"||c.status==="NO_INVENTORY", "CREATIVE_NOT_APPROVED");
      const now = this.now(),
        at = time(c.scheduled_at);
      requireThat(at - now > hours(12), "BOOKING_CUTOFF");
      const rev = await one(
        q,
        "SELECT * FROM creatives WHERE id=$1 AND approved_at IS NOT NULL",
        [c.approved_revision_id],
      );
      requireThat(rev, "CREATIVE_NOT_APPROVED");
      const config=await this.pricingConfig(q,c.pricing_version);
      const window=await one(q,"SELECT min(starts_at) AS start_at FROM campaign_windows WHERE campaign_id=$1",[cid]);
      const cutoff=Math.min(at,window?.start_at?time(window.start_at):at)-hours(6);
      requireThat(now<cutoff,"BOOKING_CUTOFF");
      let cost=0,coverage=0;
      const ids:string[]=[];
      const slots=await occurrences(q,c as {id:string;scheduled_at:string;budget_cents:number});
      // Auto-approval reserves inventory. Lock eligible destinations in stable
      // order after the campaign lock, just as manual approval does.
      const prepaid=c.mode==="SIMULATED"&&!!await one(q,"SELECT id FROM payments WHERE campaign_id=$1 AND upfront AND status='PAID'",[cid]);
      let inventory=await this.candidateInventory(q,c,now);
      if(prepaid&&q.lockScopes&&inventory.length){
        const ids=inventory.map(d=>String(d.id));
        await q.lockScopes(ids.map(d=>"destination:"+d));
        inventory=await this.candidateInventory(q,c,now,ids);
      }
      const prior=await all(q,"SELECT destination_id,slot_at FROM proposals WHERE campaign_id=$1 AND revision_id=$2",[cid,rev.id]);
      const existing=new Set(prior.map(p=>p.destination_id+":"+time(p.slot_at)));
      for(const occurrence of slots){
      const slotAt=occurrence.slot_at,at=time(slotAt),slotCampaign={...c,scheduled_at:slotAt};
      const slotBudget=Number(occurrence.budget_cents);
      const candidates=await this.eligibleInventory(q,slotCampaign,inventory,now,existing,rev.content);
      if(!candidates.length)continue;
      const available=candidates.reduce((n,x)=>n+x.d.members,0);
      const demand=await observedDemand(q,slotCampaign,available,c.desired_audience,now);
      const scarcity=demand.scarcity;
      const factors=pricingFactors(c.geo,at,now,rev.content,scarcity,1);
      const priced=candidates.map(({d,r})=>({d,r,price:config.version===2?quoteV2(d.members,r.share_bps,r.rules.minPayoutCents,factors,config.parameters):quote(d.members,c.geo,r.share_bps,r.rules.minPayoutCents)})).filter(x=>x.price.viable&&x.price.gross<=slotBudget);
      priced.sort(
        (x, y) =>
          Number(y.d.category === c.category) -
            Number(x.d.category === c.category) ||
          x.price.gross / x.d.members - y.price.gross / y.d.members ||
          x.d.id.localeCompare(y.d.id),
      );
      let slotCost=0,slotCoverage=0;
      const selection=config.version===2?await (this.inventoryMemo?this.inventoryMemo.select(priced,slotBudget,c.desired_audience,!!c.maximize_budget):selectInventory(priced,slotBudget,c.desired_audience,!!c.maximize_budget)):null;
      for (const { d, r, price } of selection?.selected??priced) {
        if (
          slotCost + price.gross > slotBudget ||
          (!c.maximize_budget&&slotCoverage >= c.desired_audience * 1.5)
        )
          continue;
        const pid = id();
        await q.query(
          "WITH inserted AS (INSERT INTO proposals(id,campaign_id,destination_id,admin_id,revision_id,rules_id,consent_revision,connection_id,slot_at,members,gross_cents,share_bps,admin_cents,platform_cents,costs_cents,status,expires_at,pricing_version,pricing_snapshot,approval_deadline,occurrence_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'OFFERED',$16,$17,$18,$16,$19) RETURNING id,members), snapshot AS (INSERT INTO audience_snapshots(id,proposal_id,members,stage,captured_at) SELECT $20,id,members,'OFFER',$21 FROM inserted ON CONFLICT(proposal_id,stage) DO NOTHING) INSERT INTO proposal_events(id,proposal_id,actor_id,previous_status,next_status,reason,occurred_at,event_key) SELECT $22,id,$23,NULL,'OFFERED','MATCHED',$21,$24 FROM inserted ON CONFLICT(event_key) DO NOTHING",
          [
            pid,
            cid,
            d.id,
            d.admin_id,
            rev.id,
            r.id,
            d.consent_revision,
            d.connection_id,
            slotAt,
            d.members,
            price.gross,
            price.shareBps,
            price.admin,
            price.platform,
            price.cost,
            iso(min(now + hours(24), cutoff)),
            config.version,JSON.stringify({members:d.members,category:c.category,geo:c.geo,slotAt,minimumPayoutCents:r.rules.minPayoutCents,parameters:config.parameters,...price,demand}),occurrence.id,id(),iso(now),id(),a.id,pid+":MATCHED:OFFERED",
          ],
        );
        if(r.rules.autoApprove===true&&!r.rules.extraReview&&prepaid){
          await q.query("UPDATE proposals SET status='HELD',decision_at=$2,hold_until=$3 WHERE id=$1",[pid,iso(now),iso(at-hours(4))]);
          await this.proposalEvent(q,pid,"OFFERED","HELD",d.admin_id,"AUTO_APPROVAL");
          await this.event(q,d.admin_id,"AUTO_APPROVED_BY_GROUP_RULES",pid);
        }else await this.notify(
          q,
          d.admin_id,
          "Proposta " +
            pid +
            " | " +
            d.name +
            " | " +
            c.title +
            " | " +
            rev.content.text +
            " | " +
            localDateTime.format(at) +
            " | " +
            brl(price.admin) +
            " (" +
            price.shareBps / 100 +
            "%) | " +
            c.mode +
            " | responda APROVAR " +
            pid +
            " ou RECUSAR " +
            pid,
          "PROPOSAL",
          pid,
        );
        ids.push(pid);
        cost += price.gross;
        coverage += d.members;
        slotCost+=price.gross;
        slotCoverage+=d.members;
      }
      }
      await q.query("UPDATE campaigns SET status=$2 WHERE id=$1", [
        cid,
        ids.length ? "WAIT_ADMIN" : "NO_INVENTORY",
      ]);
      return {
        status: ids.length ? "WAIT_ADMIN" : "NO_INVENTORY",
        offers: ids.length,
        potentialAudience: coverage,
        estimatedCents: cost,
      };
    });
  }
  async proposals(a: Actor,destinationId?:string) {
    this.role(a, "ADMIN");
    return all(
      this.db,
      "SELECT p.*,d.name AS destination_name,c.title,c.mode,c.category,c.scheduled_at,c.schedule_preference,r.content AS preview FROM proposals p JOIN destinations d ON d.id=p.destination_id JOIN campaigns c ON c.id=p.campaign_id JOIN creatives r ON r.id=p.revision_id WHERE p.admin_id=$1 AND ($2::text IS NULL OR p.destination_id=$2) ORDER BY p.created_at DESC",
      [a.id,destinationId??null],
    );
  }
  async proposalSummaryRows(a:Actor){
    this.role(a,"ADMIN");
    return all(this.db,"SELECT destination_id,status,admin_cents,slot_at FROM proposals WHERE admin_id=$1",[a.id]);
  }
  async campaignOverviewRows(a:Actor){
    this.role(a,"ADVERTISER");
    const rows=await all(this.db,"SELECT c.id,c.title,c.status,c.mode,c.budget_cents,count(DISTINCT p.destination_id)::int AS groups_total,count(DISTINCT p.destination_id) FILTER(WHERE p.status IN ('PUBLISHED','SETTLED'))::int AS groups_published,count(DISTINCT p.destination_id) FILTER(WHERE p.status IN ('OFFERED','HELD','BOOKED','DISPATCHING','ASSISTED_PENDING'))::int AS groups_active,COALESCE(sum(p.members) FILTER(WHERE p.status IN ('BOOKED','PUBLISHED','SETTLED')),0)::bigint AS potential_reach FROM campaigns c LEFT JOIN proposals p ON p.campaign_id=c.id WHERE c.advertiser_id=$1 GROUP BY c.id",[a.id]);
    return rows.map(r=>({id:r.id,title:r.title,status:r.status,mode:r.mode,budget_cents:Number(r.budget_cents),groupsTotal:r.groups_total,groupsPublished:r.groups_published,groupsActive:r.groups_active,potentialReach:Number(r.potential_reach)}));
  }
  async notifications(a: Actor) {
    return all(
      this.db,
      "SELECT * FROM outbox WHERE user_id=$1 AND kind<>'WEB_CAMPAIGN_PREVIEW' ORDER BY created_at DESC LIMIT 100",
      [a.id],
    );
  }
  async ack(a: Actor, nid: string) {
    const scope=await one(this.db,"SELECT p.campaign_id FROM outbox o LEFT JOIN proposals p ON p.id=o.proposal_id WHERE o.id=$1 AND o.user_id=$2 AND o.kind<>'WEB_CAMPAIGN_PREVIEW'",[nid,a.id]);
    requireThat(scope,"NOT_FOUND",404);
    return this.scoped(scope.campaign_id?"campaign:"+scope.campaign_id:"notification:"+nid,async (q) => {
      const n = await one(
        q,
        "SELECT * FROM outbox WHERE id=$1 AND user_id=$2",
        [nid, a.id],
      );
      requireThat(n, "NOT_FOUND", 404);
      if (n.delivered_at) return { acknowledged: true };
      await q.query("UPDATE outbox SET delivered_at=$2 WHERE id=$1", [
        nid,
        iso(this.now()),
      ]);
      if (n.proposal_id) {
        const p = await one(q, "SELECT * FROM proposals WHERE id=$1", [
          n.proposal_id,
        ]);
        if (p && p.status === "OFFERED" && !p.notified_at) {
          const expiry = min(
            time(p.expires_at),
            this.now() + hours(3),
            time(p.slot_at) - hours(6),
          );
          await q.query(
            "UPDATE proposals SET notified_at=$2,expires_at=$3,approval_deadline=$3 WHERE id=$1",
            [p.id, iso(this.now()), iso(expiry)],
          );
        }
      }
      return { acknowledged: true };
    });
  }
  async decide(
    a: Actor,
    pid: string,
    decision: "APPROVE" | "REJECT" | "CHANGE",
  ) {
    this.role(a, "ADMIN");
    const scope=await one(this.db,"SELECT campaign_id,destination_id FROM proposals WHERE id=$1 AND admin_id=$2",[pid,a.id]);
    requireThat(scope,"NOT_FOUND",404);
    return this.scoped(["campaign:"+scope.campaign_id,"destination:"+scope.destination_id],async (q) => {
      const p = await one(
        q,
        "SELECT * FROM proposals WHERE id=$1 AND admin_id=$2",
        [pid, a.id],
      );
      requireThat(p, "NOT_FOUND", 404);
      requireThat(
        p.status === "OFFERED" &&
          p.notified_at &&
          time(p.expires_at) > this.now() && (!p.approval_deadline||time(p.approval_deadline)>this.now()) && time(p.slot_at)-hours(6)>this.now(),
        "OFFER_EXPIRED_OR_UNDELIVERED",
      );
      const c = await one(q, "SELECT * FROM campaigns WHERE id=$1", [
        p.campaign_id,
      ]);
      requireThat(
        c.status === "WAIT_ADMIN" && c.approved_revision_id === p.revision_id,
        "CAMPAIGN_CHANGED",
      );
      let status =
        decision === "REJECT"
          ? "REJECTED"
          : decision === "CHANGE"
            ? "CHANGE_REQUESTED"
            : "HELD";
      let hold: string | null = null;
      if (decision === "APPROVE") {
        const d = await one(q, "SELECT * FROM destinations WHERE id=$1", [
          p.destination_id,
        ]);
        const r = await one(q, "SELECT * FROM destination_rules WHERE id=$1", [
          p.rules_id,
        ]);
        const current=await this.rule(q,d.id);
        if(current?.rules.formats){
          const creative=await one(q,"SELECT content FROM creatives WHERE id=$1",[p.revision_id]);
          requireThat(creative&&current.rules.formats.includes(adPresentation(creative.content)),"DESTINATION_UNAVAILABLE");
        }
        requireThat(
          d.consent_revision === p.consent_revision &&
            (await this.eligible(q, {...c,scheduled_at:p.slot_at}, d, r,p.id)),
          "DESTINATION_UNAVAILABLE",
        );
        hold = iso(min(this.now() + hours(24), time(p.slot_at) - hours(4)));
        requireThat(time(hold) > this.now() + hours(0.75), "HOLD_TOO_SHORT");
        const totals = await one(
          q,
          "SELECT COALESCE(SUM(gross_cents),0)::int AS cost FROM proposals WHERE campaign_id=$1 AND status='HELD' AND hold_until>$2",
          [c.id, iso(this.now())],
        );
        requireThat(
          totals.cost + p.gross_cents <= c.budget_cents,
          "BUDGET_EXCEEDED",
        );
      }
      await q.query(
        "UPDATE proposals SET status=$2,decision_at=$3,hold_until=$4 WHERE id=$1",
        [pid, status, iso(this.now()), hold],
      );
      await this.event(q, a.id, status, pid);
      await this.proposalEvent(q,pid,"OFFERED",status,a.id,decision);
      await this.notify(
        q,
        c.advertiser_id,
        "Campanha " + c.title + ": atualização de distribuição. Consulte o resumo.",
        "DECISION",
      );
      if(status!=="HELD")await this.reconcileOffers(q,c.id);
      return { status, holdUntil: hold };
    });
  }
  async getQuote(a: Actor, cid: string) {
    return this.scoped("campaign:"+cid,async (q) => {
      const c = await this.campaign(q, a, cid);
      requireThat(!(await one(q,"SELECT id FROM payments WHERE campaign_id=$1 AND upfront",[cid])),"UPFRONT_ALREADY_AUTHORIZED");
      requireThat(c.status!=="NO_INVENTORY","NO_ACTIVE_HOLDS");
      requireThat(
        ["WAIT_ADMIN", "QUOTE_READY"].includes(c.status),
        "INVALID_STATE",
      );
      const held = await all(
        q,
        "SELECT p.id,p.gross_cents,p.members,p.hold_until,p.slot_at,d.name FROM proposals p JOIN destinations d ON d.id=p.destination_id WHERE p.campaign_id=$1 AND p.status='HELD' AND p.hold_until>$2 AND d.state='ACTIVE' AND d.consent_revision=p.consent_revision ORDER BY p.id",
        [cid, iso(this.now() + hours(0.75))],
      );
      requireThat(held.length, "NO_ACTIVE_HOLDS");
      const coverage = held.reduce((n, p) => n + p.members, 0);
      requireThat(
        coverage >= Math.ceil(c.desired_audience * 0.8),
        "COVERAGE_BELOW_MINIMUM",
      );
      requireThat(sufficientCoverage(await occurrences(q,c as {id:string;scheduled_at:string;budget_cents:number}),held,c.desired_audience),"RECURRENCE_COVERAGE_BELOW_MINIMUM");
      const price = held.reduce((n, p) => n + p.gross_cents, 0);
      requireThat(price <= c.budget_cents, "BUDGET_EXCEEDED");
      const until = iso(
        Math.min(...held.map((p) => time(p.hold_until))) - hours(0.75),
      );
      const digest = hash(
        JSON.stringify([held.map((p) => [p.id, p.gross_cents]), price, until]),
      );
      await q.query(
        "UPDATE campaigns SET status='QUOTE_READY',quote_hash=$2,quote_cents=$3,quote_expires_at=$4 WHERE id=$1",
        [cid, digest, price, until],
      );
      return {
        hash: digest,
        priceCents: price,
        potentialAudience: coverage,
        expiresAt: until,
        placements: held,
        mode: c.mode,
      };
    });
  }
  async checkoutUpfront(a:Actor,cid:string,amount:number,localDemo=false){
    this.dev();
    return this.scoped("campaign:"+cid,async q=>{
      const c=await this.campaign(q,a,cid);
      const existing=await one(q,"SELECT id,upfront,local_demo,amount_cents FROM payments WHERE campaign_id=$1",[cid]);
      if(existing){requireThat(c.mode==="SIMULATED"&&existing.upfront&&existing.local_demo===localDemo&&existing.amount_cents===amount,"UPFRONT_NOT_AVAILABLE");return {id:existing.id};}
      requireThat(c.mode==="SIMULATED"&&["CREATIVE_APPROVED","NO_INVENTORY"].includes(c.status)&&c.approved_revision_id&&time(c.scheduled_at)>this.now()+hours(12)&&amount===c.budget_cents,"UPFRONT_NOT_AVAILABLE");
      const pay=id(),expiry=iso(this.now()+hours(.5));
      await q.query("INSERT INTO payments(id,campaign_id,provider_ref,amount_cents,status,expires_at,upfront,local_demo) VALUES($1,$2,$3,$4,'PENDING',$5,true,$6)",[pay,cid,"sandbox:"+pay,amount,expiry,localDemo]);
      await q.query("UPDATE campaigns SET status='WAIT_PAYMENT' WHERE id=$1",[cid]);
      return {id:pay};
    });
  }
  async allocateUpfront(){
    this.dev();
    await this.db.tx(async q=>{
      const rows=await all(q,"SELECT p.*,c.status AS campaign_status,c.scheduled_at,c.desired_audience,c.budget_cents FROM payments p JOIN campaigns c ON c.id=p.campaign_id WHERE p.upfront AND p.status='PAID' AND p.unallocated_cents>0");
      for(const p of rows){
        const cutoff=time(p.scheduled_at)<=this.now()+hours(4);
        if(!cutoff&&p.campaign_status!=="WAIT_ADMIN")continue;
        const offered=await one(q,"SELECT count(*)::int AS n FROM proposals WHERE campaign_id=$1 AND status='OFFERED'",[p.campaign_id]);
        if(!cutoff&&offered.n)continue;
        const held=await all(q,"SELECT p.* FROM proposals p JOIN destinations d ON d.id=p.destination_id WHERE p.campaign_id=$1 AND p.status='HELD' AND p.hold_until>$2 AND d.state='ACTIVE' AND d.consent_revision=p.consent_revision",[p.campaign_id,iso(this.now())]);
        const cost=held.reduce((n,s)=>n+s.gross_cents,0),coverage=held.reduce((n,s)=>n+s.members,0);
        if(!held.length||coverage<Math.ceil(p.desired_audience*.8)||cost>p.unallocated_cents||!sufficientCoverage(await occurrences(q,{id:p.campaign_id,scheduled_at:p.scheduled_at,budget_cents:p.budget_cents}),held,p.desired_audience)){
          if(!cutoff)continue;
          await q.query("UPDATE payments SET status='LATE_PAYMENT_REFUND_REQUIRED',unallocated_cents=0,unused_refund_cents=amount_cents WHERE id=$1",[p.id]);
          await q.query("UPDATE campaigns SET status='REFUND_REVIEW' WHERE id=$1",[p.campaign_id]);
          await q.query("UPDATE proposals SET status='CANCELLED' WHERE campaign_id=$1 AND status IN ('HELD','OFFERED')",[p.campaign_id]);continue;
        }
        for(const s of held){
          await q.query("UPDATE proposals SET status='BOOKED' WHERE id=$1",[s.id]);
          await this.scheduleDelivery(q,s.id,s.slot_at);
          await this.ledger(q,s.id,"SANDBOX_CASH",s.gross_cents,"paid:cash");
          await this.ledger(q,s.id,"CAMPAIGN_LIABILITY",-s.gross_cents,"paid:liability");
        }
        await q.query("UPDATE payments SET unallocated_cents=0,unused_refund_cents=$2 WHERE id=$1",[p.id,p.unallocated_cents-cost]);
        await q.query("UPDATE campaigns SET status='SCHEDULED' WHERE id=$1",[p.campaign_id]);
        await q.query("UPDATE proposals SET status='CANCELLED' WHERE campaign_id=$1 AND status='OFFERED'",[p.campaign_id]);
      }
    });
  }
  async checkout(a: Actor, cid: string, digest: string) {
    this.dev();
    return this.scoped("campaign:"+cid,async (q) => {
      const c = await this.campaign(q, a, cid);
      requireThat(
        c.status === "QUOTE_READY" &&
          c.quote_hash === digest &&
          time(c.quote_expires_at) > this.now(),
        "QUOTE_EXPIRED",
      );
      const held = await all(
        q,
        "SELECT p.*,d.state,d.consent_revision AS current_revision FROM proposals p JOIN destinations d ON d.id=p.destination_id WHERE p.campaign_id=$1 AND p.status='HELD' AND p.hold_until>$2 ORDER BY p.id",
        [cid, iso(this.now() + hours(0.75))],
      );
      requireThat(
        held.length &&
          held.every(
            (p) =>
              p.state === "ACTIVE" && p.current_revision === p.consent_revision,
          ),
        "QUOTE_CHANGED",
      );
      const price = held.reduce((n, p) => n + p.gross_cents, 0);
      const until = iso(
        Math.min(...held.map((p) => time(p.hold_until))) - hours(0.75),
      );
      requireThat(
        hash(
          JSON.stringify([
            held.map((p) => [p.id, p.gross_cents]),
            price,
            until,
          ]),
        ) === digest,
        "QUOTE_CHANGED",
      );
      const pay = id(),
        ref = "sandbox:" + pay,
        expiry = iso(this.now() + hours(0.5));
      await q.query(
        "INSERT INTO payments(id,campaign_id,provider_ref,amount_cents,status,expires_at) VALUES($1,$2,$3,$4,'PENDING',$5)",
        [pay, cid, ref, price, expiry],
      );
      await q.query(
        "UPDATE proposals SET status='PAYMENT_LOCK' WHERE id=ANY($1::text[])",
        [held.map((p) => p.id)],
      );
      await q.query(
        "UPDATE proposals SET status='CANCELLED' WHERE campaign_id=$1 AND status='OFFERED'",
        [cid],
      );
      await q.query("UPDATE campaigns SET status='WAIT_PAYMENT' WHERE id=$1", [
        cid,
      ]);
      return {
        id: pay,
        providerRef: ref,
        amountCents: price,
        expiresAt: expiry,
        status: "PENDING",
        sandbox: true,
        notice: "Cobrança de teste; não é um QR Pix real",
      };
    });
  }
  async payment(
    a: Actor,
    ref: string,
    amount: number,
    eventId: string,
    source: "LOCAL" | "ABACATEPAY_DEV" = "LOCAL",
    demoOnly = false,
  ) {
    this.role(a, "OPERATOR");
    this.dev();
    const scope=await one(this.db,"SELECT campaign_id FROM payments WHERE provider_ref=$1",[ref]);
    requireThat(scope,"PAYMENT_NOT_FOUND",404);
    return this.scoped("campaign:"+scope.campaign_id,async (q) => {
      const p = await one(q, "SELECT * FROM payments WHERE provider_ref=$1", [
        ref,
      ]);
      requireThat(p, "PAYMENT_NOT_FOUND", 404);
      requireThat(p.amount_cents === amount, "PAYMENT_AMOUNT_MISMATCH");
      if(demoOnly){
        const c=await one(q,"SELECT mode,status,scheduled_at FROM campaigns WHERE id=$1",[p.campaign_id]);
        requireThat(source==="LOCAL"&&p.upfront&&p.local_demo&&c?.mode==="SIMULATED"&&(p.status==="PAID"||p.status==="PENDING"&&c.status==="WAIT_PAYMENT"&&time(p.expires_at)>this.now()&&time(c.scheduled_at)>this.now()+hours(12)),"PAYMENT_NOT_AVAILABLE");
      }
      const provider = await one(
        q,
        "SELECT * FROM payment_provider_charges WHERE payment_id=$1",
        [p.id],
      );
      requireThat(
        source === "LOCAL"
          ? !provider&&(!p.upfront||p.local_demo)
          : provider?.provider === "ABACATEPAY_DEV" &&
              ["CREATED", "CONFIRMED"].includes(provider.state),
        "PAYMENT_PROVIDER_MISMATCH",
      );
      const fingerprint=hash(canonicalJson({paymentId:p.id,amount,source}));
      const receipt=await one(q,"INSERT INTO inbox(source,event_id,resource_id,payload_hash) VALUES('PAYMENT_SANDBOX',$1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id",[eventId,p.id,fingerprint]);
      if(!receipt){
        const prior=await one(q,"SELECT resource_id,payload_hash FROM inbox WHERE source='PAYMENT_SANDBOX' AND event_id=$1",[eventId]);
        requireThat(prior?.resource_id===p.id&&prior.payload_hash===fingerprint,"PAYMENT_EVENT_CONFLICT",409);
        return {status:p.status,duplicate:true};
      }
      if (["PAID","LATE_PAYMENT_REFUND_REQUIRED","REFUNDED"].includes(p.status))
        return { status: p.status, duplicate: true };
      if(p.upfront){
        const c=await one(q,"SELECT * FROM campaigns WHERE id=$1",[p.campaign_id]);
        if(p.status!=="PENDING"||time(p.expires_at)<=this.now()||time(c.scheduled_at)<=this.now()+hours(12)||c.status!=="WAIT_PAYMENT"){
          await q.query("UPDATE payments SET status='LATE_PAYMENT_REFUND_REQUIRED',paid_at=$2,unallocated_cents=0,unused_refund_cents=amount_cents WHERE id=$1",[p.id,iso(this.now())]);
          await q.query("UPDATE campaigns SET status='REFUND_REVIEW' WHERE id=$1",[p.campaign_id]);
          return {status:"LATE_PAYMENT_REFUND_REQUIRED",sandbox:true};
        }
        await q.query("UPDATE payments SET status='PAID',paid_at=$2,unallocated_cents=amount_cents WHERE id=$1",[p.id,iso(this.now())]);
        await q.query("UPDATE campaigns SET status='CREATIVE_APPROVED' WHERE id=$1",[p.campaign_id]);
        await q.query("INSERT INTO job_outbox(id,queue,kind) VALUES($1,'market','tick') ON CONFLICT DO NOTHING",["payment-"+p.id]);
        return {status:"PAID",deliveries:0,sandbox:true};
      }
      const slots = await all(
        q,
        "SELECT p.*,d.state,d.consent_revision AS current_revision,r.content FROM proposals p JOIN destinations d ON d.id=p.destination_id JOIN creatives r ON r.id=p.revision_id WHERE p.campaign_id=$1 AND p.status='PAYMENT_LOCK'",
        [p.campaign_id],
      );
      if (
        time(p.expires_at) <= this.now() ||
        !slots.length ||
        slots.some(
          (s) =>
            s.state !== "ACTIVE" ||
            s.current_revision !== s.consent_revision ||
            time(s.hold_until) <= this.now(),
        )
      ) {
        await q.query(
          "UPDATE payments SET status='LATE_PAYMENT_REFUND_REQUIRED',paid_at=$2,unused_refund_cents=amount_cents WHERE id=$1",
          [p.id,iso(this.now())],
        );
        await q.query(
          "UPDATE proposals SET status='CANCELLED' WHERE campaign_id=$1 AND status='PAYMENT_LOCK'",
          [p.campaign_id],
        );
        await q.query(
          "UPDATE campaigns SET status='REFUND_REVIEW' WHERE id=$1",
          [p.campaign_id],
        );
        return { status: "LATE_PAYMENT_REFUND_REQUIRED", sandbox: true };
      }
      await q.query(
        "UPDATE payments SET status='PAID',paid_at=$2 WHERE id=$1",
        [p.id, iso(this.now())],
      );
      await q.query("UPDATE proposals SET status='BOOKED' WHERE id=ANY($1::text[])",[slots.map(s=>s.id)]);
      for(const s of slots)await this.scheduleDelivery(q,s.id,s.slot_at,s.content);
      await this.ledgerBatch(q,slots.flatMap(s=>[
        {pid:s.id,account:"SANDBOX_CASH",amount:s.gross_cents,key:"paid:cash"},
        {pid:s.id,account:"CAMPAIGN_LIABILITY",amount:-s.gross_cents,key:"paid:liability"}
      ]));
      await q.query("UPDATE campaigns SET status='SCHEDULED' WHERE id=$1", [
        p.campaign_id,
      ]);
      return { status: "PAID", deliveries: slots.length, sandbox: true };
    });
  }
  async ledger(
    q: Query,
    pid: string,
    account: string,
    amount: number,
    key: string,
  ) {
    await q.query(
      "INSERT INTO ledger(id,proposal_id,account,amount_cents,event_key) VALUES($1,$2,$3,$4,$5) ON CONFLICT(event_key) DO NOTHING",
      [id(), pid, account, amount, pid + ":" + key],
    );
  }
  private async ledgerBatch(q:Query,entries:{pid:string;account:string;amount:number;key:string}[]){
    if(!entries.length)return;
    await q.query("INSERT INTO ledger(id,proposal_id,account,amount_cents,event_key) SELECT id,pid,account,amount,event_key FROM jsonb_to_recordset($1::jsonb) AS x(id text,pid text,account text,amount integer,event_key text) ON CONFLICT(event_key) DO NOTHING",[JSON.stringify(entries.map(e=>({id:id(),pid:e.pid,account:e.account,amount:e.amount,event_key:e.pid+":"+e.key})))]);
  }
  async refund(q: Query, p: Row, did: string) {
    await q.query(
      "UPDATE deliveries SET status='REFUND_REQUIRED' WHERE id=$1",
      [did],
    );
    await q.query("UPDATE proposals SET status='REFUND_REQUIRED' WHERE id=$1", [
      p.id,
    ]);
    await this.ledger(
      q,
      p.id,
      "CAMPAIGN_LIABILITY",
      p.gross_cents,
      "refund:liability",
    );
    await this.ledger(
      q,
      p.id,
      "SANDBOX_REFUND_PAYABLE",
      -p.gross_cents,
      "refund:payable",
    );
  }
  async tick() {
    this.dev();
    const prepaid=await all(this.db,"SELECT c.id,c.advertiser_id FROM campaigns c JOIN payments p ON p.campaign_id=c.id WHERE p.upfront AND p.status='PAID' AND p.unallocated_cents>0 AND c.status IN ('CREATIVE_APPROVED','NO_INVENTORY') AND c.scheduled_at>$1",[iso(this.now()+hours(12))]);
    for(const c of prepaid)try{await this.match({id:c.advertiser_id,name:"Anunciante",role:"ADVERTISER"},c.id)}catch(e){if(!(e instanceof DomainError))throw e}
    await this.allocateUpfront();
    await this.db.tx(async (q) => {
      const now = iso(this.now());
      const expiring=await all(q,"SELECT id,status FROM proposals WHERE (status='OFFERED' AND (expires_at<=$1 OR approval_deadline<=$1 OR slot_at<=$2)) OR (status='HELD' AND hold_until<=$1)",[now,iso(this.now()+hours(6))]);
      for(const p of expiring){
        await q.query("UPDATE proposals SET status='EXPIRED',expired_at=$2 WHERE id=$1",[p.id,now]);
        await this.proposalEvent(q,p.id,p.status,"EXPIRED",null,"DEADLINE");
        await this.event(q,null,"PROPOSAL_EXPIRED",p.id);
      }
      await this.reconcileOffers(q);
      await q.query(
        "UPDATE payments SET status='EXPIRED' WHERE status='PENDING' AND expires_at<=$1",
        [now],
      );
      await q.query(
        "UPDATE proposals SET status='EXPIRED' WHERE status='PAYMENT_LOCK' AND campaign_id IN (SELECT campaign_id FROM payments WHERE status='EXPIRED')",
      );
      await q.query(
        "UPDATE campaigns SET status='EXPIRED' WHERE status='WAIT_PAYMENT' AND id IN (SELECT campaign_id FROM payments WHERE status='EXPIRED')",
      );
    });
    const now=iso(this.now());
    const pending=await all(this.db,"SELECT DISTINCT p.campaign_id FROM deliveries l JOIN proposals p ON p.id=l.proposal_id WHERE (l.status='SCHEDULED' AND l.publish_at<=$1) OR (l.status='PUBLISHED' AND l.dispute_until<=$1) ORDER BY p.campaign_id",[now]);
    const ids=pending.map(p=>String(p.campaign_id)),batches:string[][]=[];
    for(let i=0;i<ids.length;i+=32)batches.push(ids.slice(i,i+32));
    const parallel=Number(process.env.MARKBOT_WORKER_CONCURRENCY??4);
    requireThat(Number.isInteger(parallel)&&parallel>=1&&parallel<=16,"INVALID_WORKER_CONCURRENCY");
    let cursor=0,processed=0,settled=0;
    const workers=Array.from({length:Math.min(batches.length,this.db.scopedTx?parallel:1)},async()=>{
      while(cursor<batches.length){
        const result=await this.processDueBatch(batches[cursor++],now);
        processed+=result.processed;settled+=result.settled;
      }
    });
    const outcomes=await Promise.allSettled(workers);
    const failure=outcomes.find(x=>x.status==="rejected");
    if(failure?.status==="rejected")throw failure.reason;
    // Include assisted evidence completed by an operator since the last tick.
    await this.db.tx(q=>q.query("UPDATE campaigns c SET status='COMPLETED' WHERE c.status='SCHEDULED' AND EXISTS(SELECT 1 FROM deliveries l JOIN proposals p ON p.id=l.proposal_id WHERE p.campaign_id=c.id) AND NOT EXISTS(SELECT 1 FROM deliveries l JOIN proposals p ON p.id=l.proposal_id WHERE p.campaign_id=c.id AND l.status NOT IN ('PUBLISHED','SETTLED'))"));
    return {processed,settled,sandbox:true};
  }
  private async processDueBatch(campaignIds:string[],now:string){
    return this.scoped(campaignIds.map(id=>"campaign:"+id),async q=>{
      const targets=await all(q,"SELECT DISTINCT p.destination_id FROM proposals p JOIN deliveries l ON l.proposal_id=p.id WHERE p.campaign_id=ANY($1::text[]) AND ((l.status='SCHEDULED' AND l.publish_at<=$2) OR (l.status='PUBLISHED' AND l.dispute_until<=$2))",[campaignIds,now]);
      if(q.lockScopes)await q.lockScopes(targets.map(d=>"destination:"+d.destination_id));
      const due = await all(
        q,
        "SELECT l.id AS delivery_id,l.publish_at,p.*,d.state AS destination_state,d.consent_revision AS current_revision,d.mode,d.connection_id AS current_connection,c.approved_revision_id,r.content_hash,r.content,pay.status AS payment_status,pay.upfront,dr.rules AS effective_rules,EXISTS(SELECT 1 FROM connections k WHERE k.id=p.connection_id AND k.admin_id=p.admin_id AND k.state='SIMULATED') AS connection_valid,EXISTS(SELECT 1 FROM admin_pix_settings ap WHERE ap.admin_id=p.admin_id) AS has_pix FROM deliveries l JOIN proposals p ON p.id=l.proposal_id JOIN destinations d ON d.id=p.destination_id JOIN campaigns c ON c.id=p.campaign_id JOIN creatives r ON r.id=p.revision_id JOIN payments pay ON pay.campaign_id=c.id JOIN destination_rules dr ON dr.id=p.rules_id WHERE l.status='SCHEDULED' AND l.publish_at<=$1 AND p.campaign_id=ANY($2::text[])",
        [now,campaignIds],
      );
      let processed = 0;
      for (const p of due) {
        const valid =
          p.destination_state === "ACTIVE" &&
          p.current_revision === p.consent_revision &&
          p.approved_revision_id === p.revision_id &&
          p.payment_status === "PAID" &&
          p.status === "BOOKED" &&
          localWindow(new Date(p.publish_at), p.effective_rules) &&
          this.now() <= time(p.publish_at) + hours(1) &&
          (p.mode === "ASSISTED" || p.connection_valid);
        if (!valid) {
          await this.refund(q, p, p.delivery_id);
          processed++;
          continue;
        }
        if (hash(canonicalJson(p.content)) !== p.content_hash) {
          await this.refund(q, p, p.delivery_id);
          processed++;
          continue;
        }
        if (p.mode === "ASSISTED") {
          await q.query(
            "UPDATE deliveries SET status='ASSISTED_PENDING' WHERE id=$1",
            [p.delivery_id],
          );
          await q.query(
            "UPDATE proposals SET status='ASSISTED_PENDING' WHERE id=$1",
            [p.id],
          );
          await this.notify(
            q,
            p.admin_id,
            "Publicação assistida de teste: " +
              p.id +
              ". Envie evidência pelo painel.",
            "ASSISTED",
          );
        } else {
          const command = {
            deliveryId: p.delivery_id,
            placementId: p.id,
            connectionId: p.connection_id,
            adminId: p.admin_id,
            destinationId: p.destination_id,
            consentRevision: p.consent_revision,
            fencingToken: 1,
            contentHash: p.content_hash,
            content: canonicalJson(p.content),
            notBefore: iso(time(p.publish_at)),
            expiresAt: iso(time(p.publish_at) + hours(1)),
          };
          const journal = {
            async claim(did: string) {
              return (
                (
                  await q.query(
                    "INSERT INTO executor_journal(delivery_id,state) VALUES($1,'CLAIMED') ON CONFLICT DO NOTHING RETURNING delivery_id",
                    [did],
                  )
                ).rows.length === 1
              );
            },
            async complete(did: string, state: "SIMULATED" | "UNCERTAIN") {
              await q.query(
                "UPDATE executor_journal SET state=$2,updated_at=now() WHERE delivery_id=$1",
                [did, state],
              );
            },
          };
          const revalidate = async () =>
            !!(await one(
              q,
              "SELECT d.id FROM destinations d JOIN connections c ON c.id=d.connection_id WHERE d.id=$1 AND d.admin_id=$2 AND d.state='ACTIVE' AND d.consent_revision=$3 AND c.id=$4 AND c.state='SIMULATED'",
              [
                p.destination_id,
                p.admin_id,
                p.consent_revision,
                p.connection_id,
              ],
            ));
          const result = await this.connector.publish(
            command,
            {
              connectionId: p.connection_id,
              adminId: p.admin_id,
              consentRevision: p.consent_revision,
              fencingToken: 1,
              allowlist: new Set([p.destination_id]),
              active: true,
            },
            journal,
            revalidate,
            this.now,
          );
          if (result.state === "UNCERTAIN") {
            await q.query(
              "UPDATE deliveries SET status='UNCERTAIN' WHERE id=$1",
              [p.delivery_id],
            );
            await q.query(
              "UPDATE proposals SET status='UNCERTAIN' WHERE id=$1",
              [p.id],
            );
            processed++;
            continue;
          }
          await q.query(
            "UPDATE deliveries SET status='PUBLISHED',external_id=$2,evidence=$3,dispute_until=$4 WHERE id=$1",
            [
              p.delivery_id,
              result.externalId,
              JSON.stringify({ mode: "SIMULATED", realPublication: false }),
              iso(this.now() + (p.upfront&&p.has_pix?0:hours(72))),
            ],
          );
          await q.query("UPDATE proposals SET status='PUBLISHED' WHERE id=$1", [
            p.id,
          ]);
        }
        processed++;
      }
      const settle = await all(
        q,
        "SELECT p.*,l.id AS delivery_id,l.evidence,pay.upfront,EXISTS(SELECT 1 FROM admin_pix_settings ap WHERE ap.admin_id=p.admin_id) AS has_pix FROM deliveries l JOIN proposals p ON p.id=l.proposal_id JOIN payments pay ON pay.campaign_id=p.campaign_id WHERE l.status='PUBLISHED' AND l.dispute_until<=$1 AND p.campaign_id=ANY($2::text[])",
        [now,campaignIds],
      );
      // Bound statement payload while settling in the same atomic transaction.
      for(let start=0;start<settle.length;start+=500){
        const batch=settle.slice(start,start+500);
        await this.ledgerBatch(q,batch.flatMap(p=>[
          {pid:p.id,account:"CAMPAIGN_LIABILITY",amount:p.gross_cents,key:"settled:liability"},
          {pid:p.id,account:"ADMIN:"+p.admin_id,amount:-p.admin_cents,key:"settled:admin"},
          {pid:p.id,account:"PLATFORM_REVENUE",amount:-p.platform_cents,key:"settled:platform"}
        ]));
        await q.query("UPDATE deliveries SET status='SETTLED' WHERE id=ANY($1::text[])",[batch.map(p=>p.delivery_id)]);
        await q.query("UPDATE proposals SET status='SETTLED' WHERE id=ANY($1::text[])",[batch.map(p=>p.id)]);
      }
      for (const p of settle) {
        if(p.admin_cents>0&&p.upfront&&p.evidence?.mode==="SIMULATED"&&p.has_pix){
          await q.query("INSERT INTO payouts(id,admin_id,amount_cents,status,request_key) VALUES($1,$2,$3,'SANDBOX_PAID',$4) ON CONFLICT(request_key) DO NOTHING",[id(),p.admin_id,p.admin_cents,"publication:"+p.id]);
          await this.event(q,p.admin_id,"AUTOMATIC_SANDBOX_PAYOUT",p.id);
        }
      }
      return { processed, settled: settle.length, sandbox: true };
    });
  }
  async evidence(a: Actor, pid: string, ref: string) {
    this.role(a, "ADMIN");
    this.dev();
    requireThat(
      ref.trim().length >= 8 && ref.length <= 500,
      "INVALID_EVIDENCE",
      400,
    );
    return this.db.tx(async (q) => {
      const p = await one(
        q,
        "SELECT p.id,l.id AS delivery_id FROM proposals p JOIN deliveries l ON l.proposal_id=p.id WHERE p.id=$1 AND p.admin_id=$2 AND l.status='ASSISTED_PENDING'",
        [pid, a.id],
      );
      requireThat(p, "NOT_FOUND", 404);
      await q.query(
        "UPDATE deliveries SET status='EVIDENCE_REVIEW',evidence=$2 WHERE id=$1",
        [
          p.delivery_id,
          JSON.stringify({ mode: "ASSISTED_SANDBOX", reference: ref }),
        ],
      );
      return { status: "EVIDENCE_REVIEW" };
    });
  }
  async reviewEvidence(a: Actor, did: string, approved: boolean) {
    this.role(a, "OPERATOR");
    this.dev();
    return this.db.tx(async (q) => {
      const p = await one(
        q,
        "SELECT p.*,d.id AS delivery_id FROM deliveries d JOIN proposals p ON p.id=d.proposal_id WHERE d.id=$1 AND d.status='EVIDENCE_REVIEW'",
        [did],
      );
      requireThat(p, "NOT_FOUND", 404);
      if (!approved) {
        await this.refund(q, p, did);
        return { status: "REFUND_REQUIRED" };
      }
      await q.query(
        "UPDATE deliveries SET status='PUBLISHED',dispute_until=$2 WHERE id=$1",
        [did, iso(this.now() + hours(72))],
      );
      await q.query("UPDATE proposals SET status='PUBLISHED' WHERE id=$1", [
        p.id,
      ]);
      return { status: "PUBLISHED", sandbox: true };
    });
  }
  async dispute(a: Actor, cid: string, pid: string) {
    return this.db.tx(async (q) => {
      await this.campaign(q, a, cid);
      const d = await one(
        q,
        "SELECT l.id FROM deliveries l JOIN proposals p ON p.id=l.proposal_id WHERE p.id=$1 AND p.campaign_id=$2 AND l.status='PUBLISHED' AND l.dispute_until>$3",
        [pid, cid, iso(this.now())],
      );
      requireThat(d, "DISPUTE_NOT_AVAILABLE");
      await q.query("UPDATE deliveries SET status='DISPUTED' WHERE id=$1", [
        d.id,
      ]);
      await q.query("UPDATE proposals SET status='DISPUTED' WHERE id=$1", [
        pid,
      ]);
      return { status: "DISPUTED" };
    });
  }
  async report(a: Actor, cid: string) {
    const c = await this.campaign(this.db, a, cid);
    return (await this.reportRows([c]))[0];
  }
  async reports(a:Actor){return this.reportRows(await this.listCampaigns(a))}
  private async reportRows(campaigns:Row[]){
    if(!campaigns.length)return [];
    const ids=campaigns.map(c=>String(c.id));
    const creatives=await all(this.db,"SELECT DISTINCT ON (r.campaign_id) r.campaign_id,r.content FROM creatives r JOIN campaigns c ON c.id=r.campaign_id WHERE r.campaign_id=ANY($1::text[]) ORDER BY r.campaign_id,(r.id=c.approved_revision_id) DESC NULLS LAST,r.revision DESC",[ids]);
    const placements=await all(this.db,"SELECT p.campaign_id,p.id,p.destination_id,p.status,p.members,p.gross_cents,p.slot_at,l.status AS delivery_status,l.evidence FROM proposals p LEFT JOIN deliveries l ON l.proposal_id=p.id WHERE p.campaign_id=ANY($1::text[])",[ids]);
    const payments=await all(this.db,"SELECT campaign_id,provider_ref,amount_cents,status,expires_at,local_demo,unused_refund_cents FROM payments WHERE campaign_id=ANY($1::text[])",[ids]);
    const slots=await all(this.db,"SELECT campaign_id,slot_at,budget_cents FROM campaign_occurrences WHERE campaign_id=ANY($1::text[]) ORDER BY slot_at",[ids]);
    const metrics=await campaignMetricsMany(this.db,ids);
    const group=(rows:Row[])=>{const map=new Map<string,Row[]>();for(const row of rows){const key=String(row.campaign_id);let list=map.get(key);if(!list)map.set(key,list=[]);list.push(row);}return map};
    const byCreative=new Map(creatives.map(r=>[r.campaign_id,r])),byPayment=new Map(payments.map(r=>[r.campaign_id,r])),byPlacement=group(placements),bySlot=group(slots);
    return campaigns.map(c=>{
      const placed=byPlacement.get(c.id)??[],counts=new Map<number,number>();
      for(const p of placed)if(["PUBLISHED","SETTLED"].includes(p.status)){const t=time(p.slot_at);counts.set(t,(counts.get(t)??0)+1);}
      return {campaign:c,creative:byCreative.get(c.id)?.content??null,occurrences:(bySlot.get(c.id)??[{slot_at:c.scheduled_at,budget_cents:c.budget_cents}]).map(s=>({scheduledAt:s.slot_at,budgetCents:s.budget_cents,publications:counts.get(time(s.slot_at))??0})),placements:placed,payment:byPayment.get(c.id)??null,potentialAudience:placed.filter(p=>["BOOKED","PUBLISHED","SETTLED"].includes(p.status)).reduce((n,p)=>n+p.members,0),...metrics.get(c.id)!,simulatedPublications:placed.filter(p=>p.evidence?.mode==="SIMULATED").length};
    });
  }
  async listCampaigns(a: Actor) {
    this.role(a, "ADVERTISER");
    return all(
      this.db,
      "SELECT * FROM campaigns WHERE advertiser_id=$1 ORDER BY created_at DESC",
      [a.id],
    );
  }
  async earnings(a: Actor) {
    this.role(a, "ADMIN");
    const r = await one(
      this.db,
      "SELECT (SELECT COALESCE(-SUM(amount_cents),0)::bigint FROM admin_ledger_totals WHERE account=$1) AS earned,(SELECT COALESCE(SUM(amount_cents),0)::bigint FROM payouts WHERE admin_id=$2 AND status!='CANCELLED') AS paid",
      ["ADMIN:" + a.id,a.id],
    );
    return {
      earnedCents: Number(r.earned),
      availableCents: Number(r.earned)-Number(r.paid),
      sandbox: true,
    };
  }
  async payout(a: Actor, amount: number, key: string) {
    this.role(a, "ADMIN");
    this.dev();
    requireThat(
      Number.isSafeInteger(amount) && amount > 0,
      "INVALID_AMOUNT",
      400,
    );
    return this.db.tx(async (q) => {
      const old = await one(
        q,
        "SELECT * FROM payouts WHERE request_key=$1",
        [key],
      );
      if (old) {
        requireThat(old.admin_id===a.id&&old.amount_cents===amount,"PAYOUT_REQUEST_CONFLICT",409);
        return {id:old.id,status:old.status,amountCents:old.amount_cents};
      }
      const e = await one(
        q,
        "SELECT COALESCE(-SUM(amount_cents),0)::int AS cents FROM ledger WHERE account=$1",
        ["ADMIN:" + a.id],
      );
      const p = await one(
        q,
        "SELECT COALESCE(SUM(amount_cents),0)::int AS cents FROM payouts WHERE admin_id=$1 AND status!='CANCELLED'",
        [a.id],
      );
      requireThat(amount <= e.cents - p.cents, "INSUFFICIENT_BALANCE");
      const pid = id();
      await q.query(
        "INSERT INTO payouts(id,admin_id,amount_cents,status,request_key) VALUES($1,$2,$3,'SANDBOX_REQUESTED',$4)",
        [pid, a.id, amount, key],
      );
      return { id: pid, status: "SANDBOX_REQUESTED", amountCents: amount };
    });
  }
  async resolveDispute(a: Actor, pid: string, refund: boolean) {
    this.role(a, "OPERATOR");
    this.dev();
    return this.db.tx(async (q) => {
      const p = await one(
        q,
        "SELECT p.*,l.id AS delivery_id FROM proposals p JOIN deliveries l ON l.proposal_id=p.id WHERE p.id=$1 AND l.status='DISPUTED'",
        [pid],
      );
      requireThat(p, "NOT_FOUND", 404);
      if (refund) {
        await this.refund(q, p, p.delivery_id);
        return { status: "REFUND_REQUIRED" };
      }
      await q.query(
        "UPDATE deliveries SET status='PUBLISHED',dispute_until=$2 WHERE id=$1",
        [p.delivery_id, iso(this.now())],
      );
      await q.query("UPDATE proposals SET status='PUBLISHED' WHERE id=$1", [
        pid,
      ]);
      await this.event(q, a.id, "DISPUTE_RESOLVED", pid);
      return { status: "PUBLISHED" };
    });
  }
  async confirmRefund(a: Actor, pid: string) {
    this.role(a, "OPERATOR");
    this.dev();
    return this.db.tx(async (q) => {
      const p = await one(
        q,
        "SELECT p.*,l.id AS delivery_id,l.status AS delivery_status FROM proposals p JOIN deliveries l ON l.proposal_id=p.id WHERE p.id=$1",
        [pid],
      );
      requireThat(p, "NOT_FOUND", 404);
      if (p.delivery_status === "REFUNDED")
        return { status: "REFUNDED", duplicate: true, sandbox: true };
      requireThat(
        p.delivery_status === "REFUND_REQUIRED",
        "REFUND_NOT_AVAILABLE",
      );
      await this.ledger(
        q,
        p.id,
        "SANDBOX_REFUND_PAYABLE",
        p.gross_cents,
        "refunded:payable",
      );
      await this.ledger(
        q,
        p.id,
        "SANDBOX_CASH",
        -p.gross_cents,
        "refunded:cash",
      );
      await q.query("UPDATE deliveries SET status='REFUNDED' WHERE id=$1", [
        p.delivery_id,
      ]);
      await q.query("UPDATE proposals SET status='REFUNDED' WHERE id=$1", [
        p.id,
      ]);
      await this.event(q, a.id, "SANDBOX_REFUND_CONFIRMED", pid);
      return { status: "REFUNDED", sandbox: true };
    });
  }
  async confirmLateRefund(a: Actor, pid: string) {
    this.role(a, "OPERATOR");
    this.dev();
    return this.db.tx(async (q) => {
      const p = await one(q, "SELECT * FROM payments WHERE id=$1", [pid]);
      requireThat(p, "NOT_FOUND", 404);
      requireThat(
        !(await one(
          q,
          "SELECT payment_id FROM payment_provider_charges WHERE payment_id=$1",
          [pid],
        )),
        "EXTERNAL_PROVIDER_REFUND_REQUIRED",
      );
      if (p.status === "REFUNDED")
        return { status: "REFUNDED", duplicate: true, sandbox: true };
      requireThat(
        p.status === "LATE_PAYMENT_REFUND_REQUIRED",
        "REFUND_NOT_AVAILABLE",
      );
      await q.query("UPDATE payments SET status='REFUNDED' WHERE id=$1", [pid]);
      await q.query("UPDATE campaigns SET status='REFUNDED' WHERE id=$1", [
        p.campaign_id,
      ]);
      await this.event(q, a.id, "SANDBOX_LATE_REFUND_CONFIRMED", pid);
      return { status: "REFUNDED", sandbox: true };
    });
  }
  async decidePayout(a: Actor, pid: string, approve: boolean) {
    this.role(a, "OPERATOR");
    this.dev();
    return this.db.tx(async (q) => {
      const p = await one(q, "SELECT * FROM payouts WHERE id=$1", [pid]);
      requireThat(p, "NOT_FOUND", 404);
      requireThat(p.status === "SANDBOX_REQUESTED", "PAYOUT_ALREADY_DECIDED");
      const status = approve ? "SANDBOX_PAID" : "CANCELLED";
      await q.query("UPDATE payouts SET status=$2 WHERE id=$1", [pid, status]);
      await this.event(q, a.id, status, pid);
      return { status, sandbox: true, realTransfer: false };
    });
  }
}
