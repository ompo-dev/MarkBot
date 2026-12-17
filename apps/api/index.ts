import { Elysia } from "elysia";
import {legalResponse} from "../web/seo/legal";
import {BrazilianLocations} from "../../services/brazilian-locations";
import { z } from "zod";
import {BrazilPhone} from "../../packages/domain/brazil-phone";
import { openDb, one, all } from "../../packages/db";
import { Market, type Actor } from "../../packages/campaigns/market";
import { DomainError, requireThat, hash, Category, Geo, Rules, GroupSettingsInput } from "../../packages/domain";
import { Chat } from "../../packages/conversations/chat";
import { upload, download, readOwnedMedia } from "../../packages/campaigns/media";
import { MetaDM, metaConfig } from "../../services/whatsapp-dm/meta";
import { AbacateSandbox } from "../../packages/billing/abacate";
import { ConnectionService } from "../../services/whatsapp-connector/connection-service";
import { SelfChat } from "../../services/whatsapp-connector/self-chat";
import { DestinationStore } from "../../services/whatsapp-connector/destinations";
import { PublicationLab } from "../../services/whatsapp-connector/publication-lab";
import { WorkerLease } from "../../packages/db/redis";
import {ReadSide} from "../../packages/db/read-side";
import {Jobs} from "../../packages/jobs";
import { randomUUID } from "node:crypto";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import {canViewRemote} from "../../services/remote-view";
import {CommandBus} from "../../packages/domain/command-bus";
import {isOwner} from "../../services/owner-access";
import {advertiserSeries} from "../../services/advertiser-series";
import {completeLedgerDays} from "../../services/financial-series";
import {campaignPublic,reportPublic,quotePublic,distributionPublic} from "../../services/advertiser-privacy";
import {clickRedirect,recordConversion} from "../../services/campaign-metrics";
const sid = z.string().uuid();
const text = z.string().min(1).max(500);
import {InventoryMemo} from "../../packages/pricing/cache";
import {adminDashboardPage,advertiserDashboardPage} from "../../services/dashboard-page";
import {RequestSecurity,readBoundedBody,checkJsonShape,secureEqual} from "../../services/request-security";
import {DistributedAdmission} from "../../services/distributed-admission";
import {SecurityAlerts} from "../../services/security-alerts";
import {assertProductionSecurity} from "../../services/deployment-security";
const remoteReadRoutes=new Set(["/v1/dashboard/capabilities","/v1/owner/overview","/v1/owner/campaigns/:id/trace","/v1/dashboard/creative-media/:scope/:id/:ref","/v1/admin/overview","/v1/admin/destinations/:id/dashboard","/v1/advertiser/overview"]);
export function buildApp(m: Market, connector = new ConnectionService(undefined,undefined,undefined,new DestinationStore(m.db)), lease?: WorkerLease, selfChat = new SelfChat(m,connector), reads?:ReadSide,jobs?:Jobs,security=new RequestSecurity(process.env.MARKBOT_MODE!=="test"),distributed?:DistributedAdmission) {
  const query=<T>(f:(model:Market)=>Promise<T>)=>reads?reads.run(db=>f(new Market(db,m.now,m.connector,m.inventoryMemo))):f(m);
  const workload={queries:0,commands:0};
  const alerts=new SecurityAlerts();
  const securitySnapshot=()=>({...security.metrics,distributed:distributed?.metrics??null});
  const chat = new Chat(m);
  const abacate = new AbacateSandbox(m);
  const publicationLab = new PublicationLab(m,connector);
  const commands=new CommandBus(m.db);
  const locations=new BrazilianLocations();
  const localHost = (request: Request) => {
    const host = request.headers.get("host") ?? "";
    const origin = request.headers.get("origin");
    return process.env.MARKBOT_LOCAL_QR === "true" &&
      process.env.MARKBOT_MODE === "development" &&
      request.headers.get("x-markbot-local-proxy") === "1" &&
      /^(127\.0\.0\.1|localhost):\d+$/.test(host) &&
      (!origin || origin === "http://" + host) &&
      !["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")&&
      !request.headers.has("tailscale-user-login")&&!request.headers.has("x-markbot-remote-proof");
  };
  const cookieToken = (request: Request) => request.headers.get("cookie")?.match(/(?:^|;\s*)markbot_local=([a-f0-9]{64})(?:;|$)/)?.[1];
  const requestActors=new WeakMap<Request,Actor>();
  const peer=(request:Request):string=>app.server?.requestIP(request)?.address??"in-process";
  const auth = async (request: Request): Promise<Actor> => {
    const already=requestActors.get(request);if(already)return already;
    const bearer=request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const token=bearer??(localHost(request)?cookieToken(request):undefined);
    const source=peer(request);
    if(!token){security.authFailure(source);throw new DomainError("UNAUTHORIZED",401);}
    const write=!["GET","HEAD"].includes(request.method),path=new URL(request.url).pathname;
    const charged=security.beforeAuth(source,token,write,path);
    if(!charged)await distributed?.take("unknown-auth",300,600);
    else await distributed?.account(charged,write,path);
    let actor:Actor;
    try{actor=await m.actor(token,!bearer);}catch(e){if(e instanceof DomainError&&e.status===401)security.authFailure(source,token);throw e;}
    security.authSuccess(token,actor.id);
    if(charged!==actor.id)security.account(actor.id,write,path);
    if(charged!==actor.id)await distributed?.account(actor.id,write,path);
    requestActors.set(request,actor);
    return actor;
  };
  // Only the two dashboard queries may use the private, read-only preview identity.
  const remoteActor=async(request:Request):Promise<Actor>=>{
    const existing=requestActors.get(request);if(existing)return existing;
    const config={host:process.env.MARKBOT_REMOTE_HOST,login:process.env.MARKBOT_REMOTE_VIEWER,adminId:process.env.MARKBOT_REMOTE_ADMIN_ID,proxySecret:process.env.MARKBOT_REMOTE_PROXY_SECRET};
    const target=new URL(request.url);
    requireThat(request.method==='GET'&&canViewRemote(request.headers,config,Date.now(),request.method,target.pathname+target.search),'REMOTE_VIEW_FORBIDDEN',403);
    const actor=await one(m.db,"SELECT id,name,role FROM users WHERE id=$1 AND active=true AND role='ADMIN'",[config.adminId]);
    requireThat(actor,'REMOTE_VIEW_UNAVAILABLE',403);security.account(actor.id,false,new URL(request.url).pathname);await distributed?.account(actor.id,false,new URL(request.url).pathname);requestActors.set(request,actor as Actor);return actor as Actor;
  };
  const overviewActor=(request:Request)=>process.env.MARKBOT_REMOTE_HOST&&request.headers.get('host')===process.env.MARKBOT_REMOTE_HOST?remoteActor(request):auth(request);
  // Authenticate before taking a read snapshot. Nested primary-pool acquisition
  // inside a fallback transaction could otherwise exhaust every connection.
  const authorizedRead=async<T>(request:Request,f:(model:Market,a:Actor)=>Promise<T>)=>{
    const a=await auth(request);return query(model=>f(model,a));
  };
  const owner=async(a:Actor)=>process.env.MARKBOT_OWNER_PHONE?await connector?.hasVerifiedOwnerPhone(a,process.env.MARKBOT_OWNER_PHONE)===true:isOwner(a,process.env.MARKBOT_OWNER_ID);
  const command=async<T>(request:Request,payload:unknown,execute:(actor:Actor)=>Promise<T>):Promise<T>=>{
    const actor=await auth(request);
    const key=request.headers.get('idempotency-key');
    if(key===null)return execute(actor); // compatibility for existing API clients
    return commands.dispatch(actor.id,key,{name:`${request.method} ${new URL(request.url).pathname}`,payload,execute:()=>execute(actor)});
  };
  const app = new Elysia({serve:{maxRequestBodySize:17*1024*1024,idleTimeout:15}})
    .onRequest(async({request,set})=>{
      set.headers["x-content-type-options"]="nosniff";
      set.headers["x-frame-options"]="DENY";
      set.headers["referrer-policy"]="no-referrer";
      set.headers["permissions-policy"]="camera=(), microphone=(), geolocation=()";
      set.headers["cross-origin-resource-policy"]="same-origin";
      const path=new URL(request.url).pathname;
      if(path.startsWith("/v1/")||path.startsWith("/webhooks/")||path.startsWith("/r/"))set.headers["cache-control"]="private, no-store";
      security.admit(request,peer(request));
      alerts.sample(securitySnapshot());
      if(path.startsWith("/v1/")||path.startsWith("/webhooks/")||path.startsWith("/r/")){
        await distributed?.take("global",4000,5000);
        if(path.startsWith("/v1/local/"))await distributed?.take("onboarding",2,20);
        if(path.startsWith("/webhooks/"))await distributed?.take("webhooks",50,100);
        if(path.startsWith("/r/"))await distributed?.take("redirects",100,200);
      }
      if(path.startsWith("/v1/")){if(["GET","HEAD"].includes(request.method))workload.queries++;else workload.commands++;}
      // Authenticate mutations before the framework allocates/parses a body.
      if(path.startsWith("/v1/")&&!path.startsWith("/v1/local/")&&!["GET","HEAD","OPTIONS"].includes(request.method))await auth(request);
    })
    .onParse(async({request},contentType)=>{
      if(contentType==="application/json"||contentType.endsWith("+json")){
        const bytes=await readBoundedBody(request,256*1024);
        if(!bytes.length)return null;
        let body:unknown;try{body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{throw new DomainError("INVALID_INPUT",400);}
        checkJsonShape(body);return body;
      }
      if(contentType==="multipart/form-data"&&new URL(request.url).pathname==="/v1/media")return undefined;
      if(request.body)throw new DomainError("UNSUPPORTED_CONTENT_TYPE",415);
    })
    // Default-deny for matched private read routes, including new routes.
    // Remote preview has a deliberately narrow, read-only allowlist.
    .onBeforeHandle(async({request,route})=>{
      if(!route.startsWith("/v1/")||!["GET","HEAD"].includes(request.method))return;
      if(route==="/v1/remote/preview"){await remoteActor(request);return;}
      if(remoteReadRoutes.has(route)&&process.env.MARKBOT_REMOTE_HOST&&request.headers.get("host")===process.env.MARKBOT_REMOTE_HOST){await remoteActor(request);return;}
      await auth(request);
    })
    .onError(({ error, set, code }) => {
      const domain=error instanceof DomainError?error:code==="PARSE"&&error.cause instanceof DomainError?error.cause:null;
      if (domain) {
        set.status = domain.status;
        if(domain.status===429)set.headers["retry-after"]="1";
        return { error: domain.code };
      }
      if (error instanceof z.ZodError) {
        set.status = 400;
        return { error: "INVALID_INPUT" };
      }
      if(code==="NOT_FOUND"){set.status=404;return {error:"NOT_FOUND"};}
      if(code==="PARSE"||code==="VALIDATION"){set.status=400;return {error:"INVALID_INPUT"};}
      if ("code" in error && error.code === "23505") {
        set.status = 409;
        return { error: "CONFLICT" };
      }
      console.error(
        "request failed",
        error instanceof Error ? error.name : "unknown",
      );
      set.status = 500;
      return { error: "INTERNAL_ERROR" };
    })
    .get(
      "/",
      async () =>
        new Response(await readFile(resolve("apps/web/index.html")), {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Content-Security-Policy":
              "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
            "X-Content-Type-Options": "nosniff",
          },
        }),
    )
    .get("/termos-de-servico",()=>legalResponse("terms"))
    .get("/politica-de-privacidade",()=>legalResponse("privacy"))
    .get("/markbot-guides.css",async()=>new Response(await readFile(resolve("apps/web/seo/markbot-guides.css")),{headers:{"Content-Type":"text/css; charset=utf-8"}}))
    .get(
      "/app.js",
      async () =>
        new Response(await readFile(resolve("apps/web/app.js")), {
          headers: { "Content-Type": "text/javascript; charset=utf-8" },
        }),
    )
    .get("/ui.js",async()=>new Response(await readFile(resolve("apps/web/dist/ui.js")),{headers:{"Content-Type":"text/javascript; charset=utf-8"}}))
    .get("/markbot-icon.svg",async()=>new Response(await readFile(resolve("apps/web/dist/markbot-icon.svg")),{headers:{"Content-Type":"image/svg+xml","Cache-Control":"public, max-age=3600"}}))
    .get("/markbot-logo.svg",async()=>new Response(await readFile(resolve("apps/web/dist/markbot-logo.svg")),{headers:{"Content-Type":"image/svg+xml","Cache-Control":"public, max-age=3600"}}))
    .get("/chunks/:file",async({params})=>{requireThat(/^[a-zA-Z0-9_-]+\.js$/.test(params.file),"NOT_FOUND",404);return new Response(await readFile(resolve("apps/web/dist/chunks/"+params.file)),{headers:{"Content-Type":"text/javascript; charset=utf-8"}})})
    .get(
      "/style.css",
      async () =>
        new Response(await readFile(resolve("apps/web/dist/style.css")), {
          headers: { "Content-Type": "text/css; charset=utf-8" },
        }),
    )
    .get("/health", async () => {
      try{await m.db.query("SELECT 1");}catch{throw new DomainError("DATABASE_UNAVAILABLE",503);}
      if (lease) {try{requireThat(await lease.ping() === "PONG", "REDIS_UNAVAILABLE", 503);}catch{throw new DomainError("REDIS_UNAVAILABLE",503);}}
      return {
        status: "ok",
        mode: "SANDBOX",
        postgres: process.env.DATABASE_URL ? "external" : "embedded",
        redis: lease ? "connected" : "disabled",
        realWhatsApp: false,
        realPayments: false,
      };
    })
    .get("/v1/me", ({ request }) => auth(request))
    .get('/v1/dashboard/capabilities',async({request})=>({owner:await owner(await overviewActor(request))}))
    .get('/v1/owner/overview',async({request})=>{
      const a=await overviewActor(request);requireThat(await owner(a),'OWNER_REQUIRED',403);
      const [accounts,campaigns,proposals,destinations,finance,series,pricing,versions,revocations,recentCampaigns]=await Promise.all([
        all(m.db,"SELECT role,COUNT(*)::int AS count FROM users WHERE active=true GROUP BY role"),
        all(m.db,"SELECT status,COUNT(*)::int AS count FROM campaigns GROUP BY status"),
        all(m.db,"SELECT status,COUNT(*)::int AS count FROM proposals GROUP BY status"),
        one(m.db,"SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE state='ACTIVE')::int AS active FROM destinations"),
        one(m.db,"SELECT COALESCE(SUM(p.gross_cents),0)::bigint AS gross,COALESCE(SUM(p.platform_cents),0)::bigint AS revenue,COALESCE(SUM(p.admin_cents),0)::bigint AS repasses,COALESCE(SUM(p.costs_cents),0)::bigint AS costs FROM proposals p WHERE p.status='SETTLED'"),
        all(m.db,"SELECT to_char(created_at AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD') AS day,(-SUM(amount_cents))::bigint AS cents FROM ledger WHERE account='PLATFORM_REVENUE' AND created_at>=now()-interval '30 days' GROUP BY 1 ORDER BY 1"),
        m.pricingConfig(m.db),
        all(m.db,"SELECT pricing_version AS version,count(*)::int AS count,COALESCE(sum(gross_cents),0)::bigint AS gross,COALESCE(sum(platform_cents-costs_cents),0)::bigint AS contribution FROM proposals WHERE status IN ('BOOKED','PUBLISHED','SETTLED') GROUP BY pricing_version ORDER BY pricing_version"),
        all(m.db,"SELECT revoke_state AS state,count(*)::int AS count FROM approval_message_refs GROUP BY revoke_state"),
        all(m.db,"SELECT id,title,status,pricing_version,budget_cents,created_at FROM campaigns ORDER BY created_at DESC LIMIT 30")
      ]);
      return {accounts,campaigns,proposals,destinations,finance,series:completeLedgerDays(series.map(r=>({day:r.day,cents:Number(r.cents)}))),economics:{pricing,versions,revocations},recentCampaigns,sandbox:true};
    })
    .get("/v1/owner/campaigns/:id/trace",async({request,params})=>{
      const a=await overviewActor(request);requireThat(await owner(a),"OWNER_REQUIRED",403);
      const cid=sid.parse(params.id);
      const c=await one(m.db,"SELECT id,advertiser_id,title,status,pricing_version,budget_cents,scheduled_at,created_at FROM campaigns WHERE id=$1",[cid]);requireThat(c,"NOT_FOUND",404);
      const [placements,events,messages,deliveries,ledger,windows]=await Promise.all([
        all(m.db,"SELECT p.id,p.destination_id,d.name AS destination_name,p.admin_id,p.revision_id,p.rules_id,p.connection_id,p.slot_at,p.members,p.status,p.expires_at,p.approval_deadline,p.expired_at,p.decision_at,p.gross_cents,p.admin_cents,p.platform_cents,p.costs_cents,p.pricing_version,p.pricing_snapshot FROM proposals p JOIN destinations d ON d.id=p.destination_id WHERE p.campaign_id=$1 ORDER BY p.created_at DESC LIMIT 500",[cid]),
        all(m.db,"SELECT e.id,e.proposal_id,e.actor_id,e.previous_status,e.next_status,e.reason,e.occurred_at FROM proposal_events e JOIN proposals p ON p.id=e.proposal_id WHERE p.campaign_id=$1 ORDER BY e.occurred_at DESC LIMIT 1000",[cid]),
        all(m.db,"SELECT m.id,m.proposal_id,m.kind,m.sent_at,m.revoke_state,m.revoke_attempt_at,m.revoke_submitted_at FROM approval_message_refs m JOIN proposals p ON p.id=m.proposal_id WHERE p.campaign_id=$1 ORDER BY m.sent_at DESC LIMIT 500",[cid]),
        all(m.db,"SELECT l.id,l.proposal_id,l.status,l.publish_at,e.kind,e.occurred_at FROM deliveries l JOIN proposals p ON p.id=l.proposal_id LEFT JOIN delivery_events e ON e.delivery_id=l.id WHERE p.campaign_id=$1 ORDER BY e.occurred_at DESC NULLS LAST LIMIT 1000",[cid]),
        all(m.db,"SELECT l.account,SUM(l.amount_cents)::bigint AS cents,count(*)::int AS count FROM ledger l JOIN proposals p ON p.id=l.proposal_id WHERE p.campaign_id=$1 GROUP BY l.account",[cid]),
        all(m.db,"SELECT id,starts_at,ends_at,timezone FROM campaign_windows WHERE campaign_id=$1 ORDER BY starts_at",[cid])
      ]);
      return {campaign:c,placements,events,messages,deliveries,ledger,windows,limits:{placements:500,events:1000,messages:500,deliveries:1000},sandbox:true};
    })
    .get("/v1/remote/preview",async({request})=>{
      const a=await remoteActor(request);
      const safe=(s:ReturnType<ConnectionService['status']>)=>({id:s.id,status:s.status,enabled:s.enabled,saved:s.saved,accountName:s.accountName,maskedNumber:s.maskedNumber,qrAvailable:false,code:null,error:s.error});
      return {...safe(connector.status(a)),connections:(await connector.list(a)).map(safe),readOnly:true};
    })
    .post("/v1/local/session", async ({request}) => {
      requireThat(localHost(request) && request.headers.get("x-markbot-onboarding") === "1", "LOCAL_QR_DISABLED", 403);
      let token=cookieToken(request);
      if(token){try{await m.actor(token,true);}catch{token=undefined;}}
      if(!token){const u=await m.createUser("Administrador WhatsApp local","ADMIN",undefined,new Date(Date.now()+604800000).toISOString());token=u.token;}
      else await m.db.query("UPDATE users SET session_expires_at=now()+interval '7 days' WHERE token_hash=$1 AND session_expires_at>now()",[hash(token)]);
      return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json","Cache-Control":"no-store","Set-Cookie":"markbot_local="+token+"; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800"}});
    })
    .post("/v1/local/qr", async ({request}) => {
      requireThat(localHost(request) && request.headers.get("x-markbot-onboarding") === "1", "LOCAL_QR_DISABLED", 403);
      let token = cookieToken(request);
      let actor: Actor | undefined;
      if(token) { try { actor = await m.actor(token,true); } catch { token = undefined; } }
      if(!actor){
        const u = await m.createUser("Administrador WhatsApp local", "ADMIN",undefined,new Date(Date.now()+604800000).toISOString());
        token = u.token;
        actor = {id:u.id,name:u.name,role:u.role};
      }
      let state = connector.status(actor);
      if(!["WAITING","CONNECTED","RECONNECTING"].includes(state.status)){
        const resume = await connector.hasSaved(actor);
        await connector.start(actor,{consent:true,resume});
        state = connector.status(actor);
      }
      return new Response(JSON.stringify(state),{headers:{"Content-Type":"application/json","Cache-Control":"no-store","Set-Cookie":"markbot_local="+token+"; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800"}});
    })
    .post("/v1/local/logout", async ({request}) => {
      requireThat(localHost(request) && request.headers.get("x-markbot-onboarding") === "1", "FORBIDDEN",403);
      const token = cookieToken(request);
      if(token){const actor = await m.actor(token,true);try{await connector.disconnect(actor);}finally{await m.db.query("UPDATE users SET session_expires_at=now(),token_hash=$2 WHERE id=$1 AND token_hash=$3",[actor.id,hash(randomUUID()+randomUUID()),hash(token)]);}}
      return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json","Set-Cookie":"markbot_local=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"}});
    })
    .get("/v1/connector/whatsapp", async ({request}) => {const actor=await auth(request);return {...connector.status(actor),saved:await connector.hasSaved(actor),connections:await connector.list(actor)};})
    .get("/v1/connector/whatsapp/self", async ({request}) => selfChat.status(await auth(request)))
    .get("/v1/connector/whatsapp/self/contact",async ({request,query})=>{
      const a=await auth(request);
      const phone=await connector.ownContactPhone(a,z.string().min(1).max(64).optional().parse(query.connectionId));
      return new Response(null,{status:302,headers:{Location:"https://wa.me/"+phone+"?text=markbot","Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
    })
    .get("/v1/connector/whatsapp/self/metrics", async ({request}) => selfChat.metrics(await auth(request)))
    .post("/v1/connector/whatsapp/self/consent", async ({request,body}) => {const b=z.object({enabled:z.boolean(),connectionId:z.string().min(1).max(64).optional()}).strict().parse(body);return command(request,b,a=>selfChat.consent(a,b.enabled,b.connectionId));})
    .post("/v1/connector/whatsapp/self/test", async ({request}) => command(request,null,a=>selfChat.test(a)))
    .post("/v1/connector/whatsapp/self/rich-test", async ({request,body}) => {const b=z.object({format:z.enum(["BUTTONS","LIST","CTA","CAROUSEL"]),variant:z.enum(["NATIVE","CARD","TEXT"]).default("NATIVE")}).strict().parse(body);return command(request,b,a=>selfChat.richTest(a,b.format,b.variant))})
    .post("/v1/connector/whatsapp/self/native-consent", async ({request,body}) => command(request,body,a=>selfChat.nativeConsent(a,z.object({enabled:z.boolean()}).strict().parse(body).enabled)))
    .post("/v1/connector/whatsapp/link", async ({request,body}) => command(request,body,async a=>{const result=await connector.start(a,z.object({consent:z.literal(true),resume:z.boolean().optional(),phone:BrazilPhone.optional(),connectionId:z.string().min(1).max(64).optional()}).strict().parse(body));return {...result,code:null};}))
    .get("/v1/connector/whatsapp/qr", async ({request,query}) => connector.qrImage(await auth(request),typeof query.connectionId==="string"?query.connectionId:undefined))
    .get("/v1/connector/whatsapp/groups", async ({request,query}) => connector.groups(await auth(request),typeof query.connectionId==="string"?query.connectionId:undefined))
    .get("/v1/connector/whatsapp/groups/:id/avatar", async ({request,params,query}) => connector.groupAvatar(await auth(request),sid.parse(params.id),typeof query.connectionId==="string"?query.connectionId:undefined))
    .get("/v1/connector/whatsapp/lab-deliveries", async ({request}) => publicationLab.list(await auth(request)))
    .post("/v1/connector/whatsapp/groups/:id/test", async ({request,params,body}) => {const b=z.object({requestId:sid,consent:z.literal(true)}).strict().parse(body);return command(request,b,a=>publicationLab.send(a,sid.parse(params.id),b.requestId,b.consent))})
    .post("/v1/connector/whatsapp/channels/discover", async ({request,body}) => command(request,body,a=>connector.discoverChannel(a,z.object({invite:z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/)}).strict().parse(body).invite)))
    .post("/v1/connector/whatsapp/groups/:id", async ({request,params}) => command(request,null,a=>connector.select(a,sid.parse(params.id))))
    .put("/v1/connector/whatsapp/groups/:id/settings", async ({request,params,body}) => {
      const key=sid.parse(params.id),settings=GroupSettingsInput.parse(body);
      return command(request,settings,async a=>m.saveConnectorGroup(a,key,await connector.selectVerified(a,key),settings));
    })
    .post("/v1/connector/whatsapp/groups/:id/inventory", async ({request,params,body}) => command(request,body,async a=>{
      const g=await connector.selectedDestination(a,sid.parse(params.id));
      const b=z.object({category:Category,geo:Geo,rules:Rules}).strict().parse(body);
      requireThat(g.members>0&&g.members<=100000&&g.kind!=="COMMUNITY","DESTINATION_UNAVAILABLE");
      const externalId="wa-sandbox:"+hash(g.id);
      const existing=await one(m.db,"SELECT id,admin_id,state FROM destinations WHERE external_id=$1",[externalId]);
      if(existing){requireThat(existing.admin_id===a.id,"DUPLICATE_DESTINATION");return {id:existing.id,state:existing.state,mode:"SIMULATED",existing:true};}
      const c=await m.createConnection(a);
      return {...await m.createDestination(a,{name:g.name.slice(0,120),externalId,kind:g.kind,members:g.members,mode:"SIMULATED",connectionId:c.id,...b}),mode:"SIMULATED"};
    }))
    .delete("/v1/connector/whatsapp/groups/:id", async ({request,params}) => command(request,null,a=>connector.deselect(a,sid.parse(params.id))))
    .post("/v1/connector/whatsapp/pause", async ({request,body}) => command(request,body,a=>connector.pause(a,z.object({connectionId:z.string().min(1).max(64).optional()}).strict().optional().parse(body)?.connectionId)))
    .post("/v1/connector/whatsapp/disconnect", async ({request,body}) => command(request,body,a=>connector.disconnect(a,z.object({connectionId:z.string().min(1).max(64).optional()}).strict().optional().parse(body)?.connectionId)))
    .post("/v1/connector/whatsapp/cancel", async ({request,body}) => command(request,body,a=>connector.cancel(a,z.object({connectionId:z.string().min(1).max(64).optional()}).strict().optional().parse(body)?.connectionId)))
    .post("/v1/chat", async ({ request, body }) => command(request,body,async a=>({
      reply: await chat.receive(
        a,
        z.object({ message: z.string().min(1).max(4000) }).parse(body).message,
      ),
      simulated: true,
    })))
    .post("/v1/chat/media", async ({ request, body }) => command(request,body,async a=>{
      const b = z
        .object({
          ref: z.string().regex(/^[a-f0-9]{64}$/),
          kind: z.enum(["IMAGE", "VIDEO"]),
          caption: z.string().max(3000).optional(),
        })
        .parse(body);
      return {
        reply: await chat.receiveMedia(
          a,
          { ref: b.ref, kind: b.kind },
          b.caption,
        ),
        simulated: true,
      };
    }))
    .get("/v1/notifications", async ({ request }) =>
      authorizedRead(request,(model,a)=>model.notifications(a)),
    )
    .post("/v1/notifications/:id/ack", async ({ request, params }) =>
      command(request,null,a=>m.ack(a,sid.parse(params.id))),
    )
    .post("/v1/media", async ({ request, body }) =>
      {
        const a=await auth(request),file=z.object({file:z.instanceof(File)}).parse(body).file;
        return a.role==="ADMIN"?selfChat.webCampaigns.upload(a,file):upload(m,a,file);
      },
    )
    .get("/v1/media/:ref", async ({ request, params }) =>
      download(m, await auth(request), params.ref),
    )
    .get("/v1/dashboard/creative-media/:scope/:id/:ref",async({request,params})=>{
      const a=await overviewActor(request), key=sid.parse(params.id);
      let row:any;
      if(params.scope==="proposal"){
        m.role(a,"ADMIN");
        row=await one(m.db,"SELECT c.advertiser_id,r.content FROM proposals p JOIN campaigns c ON c.id=p.campaign_id JOIN creatives r ON r.id=p.revision_id WHERE p.id=$1 AND p.admin_id=$2",[key,a.id]);
      }else if(params.scope==="campaign"){
        let aid=a.id;
        if(a.role==="ADMIN"){const p=await one(m.db,"SELECT advertiser_id FROM ai_advertiser_profiles WHERE admin_id=$1",[a.id]);requireThat(p,"NOT_FOUND",404);aid=p.advertiser_id;}else m.role(a,"ADVERTISER");
        row=await one(m.db,"SELECT c.advertiser_id,r.content FROM campaigns c JOIN LATERAL (SELECT content FROM creatives WHERE campaign_id=c.id ORDER BY (id=c.approved_revision_id) DESC NULLS LAST,revision DESC LIMIT 1) r ON true WHERE c.id=$1 AND c.advertiser_id=$2",[key,aid]);
      }else requireThat(false,"NOT_FOUND",404);
      const attachment=row?.content?.media?.find((x:any)=>x.ref===params.ref);
      requireThat(attachment,"NOT_FOUND",404);
      const media=await readOwnedMedia(m,row.advertiser_id,params.ref,attachment.kind);
      return new Response(new Uint8Array(media.bytes),{headers:{"Content-Type":media.mime,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
    })
    .get("/v1/campaigns", async ({ request }) =>
      authorizedRead(request,async(model,a)=>(await model.listCampaigns(a)).map(campaignPublic)),
    )
    .post("/v1/campaigns", async ({ request, body }) =>
      command(request,body,a=>m.createCampaign(a,body)),
    )
    .post("/v1/advertiser/web-campaigns/estimate",async({request,body})=>selfChat.webCampaigns.price(await auth(request),body))
    .get("/v1/advertiser/locations/cities/:uf",async({request,params})=>{
      m.role(await auth(request),"ADMIN");
      return locations.cities(params.uf);
    })
    .post("/v1/advertiser/locations/cep",async({request,body})=>{
      m.role(await auth(request),"ADMIN");
      const {cep}=z.object({cep:z.string()}).strict().parse(body);
      return locations.postalCode(cep);
    })
    .post("/v1/advertiser/web-campaigns",async({request,body})=>command(request,body,a=>selfChat.webCampaigns.create(a,body)))
    .get("/v1/advertiser/web-campaigns/:id",async({request,params})=>selfChat.webCampaigns.status(await auth(request),sid.parse(params.id)))
    .post("/v1/advertiser/web-campaigns/:id/checkout",async({request,params,body})=>{
      z.object({}).strict().parse(body);
      return command(request,body,a=>selfChat.webCampaigns.checkout(a,sid.parse(params.id)));
    })
    .post("/v1/advertiser/web-campaigns/:id/pay-demo",async({request,params,body})=>{
      z.object({}).strict().parse(body);
      return command(request,body,a=>selfChat.webCampaigns.payDemo(a,sid.parse(params.id)));
    })
    .post("/v1/advertiser/web-campaigns/:id/approve",async({request,params,body})=>{
      const b=z.object({revisionId:sid,hash:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(body);
      return command(request,b,a=>selfChat.webCampaigns.approve(a,sid.parse(params.id),b.revisionId,b.hash));
    })
    .post(
      "/v1/campaigns/:id/creative-revisions",
      async ({ request, body, params }) =>
        command(request,body,a=>m.addCreative(a,sid.parse(params.id),body)),
    )
    .post("/v1/campaigns/:id/preview", async ({ request, params }) =>
      command(request,null,a=>m.preview(a,sid.parse(params.id))),
    )
    .post(
      "/v1/campaigns/:id/approve-creative",
      async ({ request, body, params }) => {
        const b = z
          .object({ revisionId: sid, hash: z.string().length(64) })
          .parse(body);
        return command(request,b,a=>m.approveCreative(
          a,
          sid.parse(params.id),
          b.revisionId,
          b.hash,
        ));
      },
    )
    .post("/v1/campaigns/:id/match", async ({ request, params }) =>
      command(request,null,a=>m.match(a,sid.parse(params.id))),
    )
    .post("/v1/campaigns/:id/cancel", async ({ request, params }) =>
      command(request,null,a=>m.cancelCampaign(a,sid.parse(params.id))),
    )
    .get("/v1/campaigns/:id/quote", async ({ request, params }) =>
      quotePublic(await m.getQuote(await auth(request), sid.parse(params.id))),
    )
    .post("/v1/campaigns/:id/accept-quote", async ({ request, params, body }) =>
      command(request,body,a=>m.checkout(
        a,
        sid.parse(params.id),
        z.object({ hash: z.string().length(64) }).parse(body).hash,
      )),
    )
    .post("/v1/campaigns/:id/checkout", async ({ request, params, body }) =>
      command(request,body,a=>m.checkout(
        a,
        sid.parse(params.id),
        z.object({ hash: z.string().length(64) }).parse(body).hash,
      )),
    )
    .get("/v1/campaigns/:id/report", async ({ request, params }) =>
      authorizedRead(request,async(model,a)=>reportPublic(await model.report(a,sid.parse(params.id)))),
    )
    .post("/v1/campaigns/:id/disputes", async ({ request, params, body }) =>
      command(request,body,a=>m.dispute(
        a,
        sid.parse(params.id),
        z.object({ proposalId: sid }).parse(body).proposalId,
      )),
    )
    .get("/v1/admin/destinations", async ({ request }) =>
      authorizedRead(request,(model,a)=>model.listDestinations(a)),
    )
    .post("/v1/admin/destinations", async ({ request, body }) =>
      command(request,body,a=>m.createDestination(a,body)),
    )
    .put(
      "/v1/admin/destinations/:id/rules",
      async ({ request, params, body }) =>
        command(request,body,a=>m.updateRules(a,sid.parse(params.id),body)),
    )
    .post("/v1/admin/destinations/:id/pause", async ({ request, params }) =>
      command(request,null,a=>m.pauseDestination(a,sid.parse(params.id))),
    )
    .post("/v1/admin/destinations/:id/revoke", async ({ request, params }) =>
      command(request,null,a=>m.pauseDestination(a,sid.parse(params.id),true)),
    )
    .get("/v1/admin/connections", async ({ request }) =>
      authorizedRead(request,(model,a)=>model.connections(a)),
    )
    .post("/v1/admin/connections/pairing-intents", async ({ request }) =>
      command(request,null,a=>m.createConnection(a)),
    )
    .post("/v1/admin/connections/:id/disconnect", async ({ request, params }) =>
      command(request,null,a=>m.revokeConnection(a,sid.parse(params.id))),
    )
    .get("/v1/proposals", async ({ request }) =>
      authorizedRead(request,(model,a)=>model.proposals(a)),
    )
    .post("/v1/proposals/:id/approve", async ({ request, params }) =>
      command(request,null,a=>m.decide(a,sid.parse(params.id),"APPROVE")),
    )
    .post("/v1/proposals/:id/reject", async ({ request, params }) =>
      command(request,null,a=>m.decide(a,sid.parse(params.id),"REJECT")),
    )
    .post("/v1/proposals/:id/request-changes", async ({ request, params }) =>
      command(request,null,a=>m.decide(a,sid.parse(params.id),"CHANGE")),
    )
    .post("/v1/proposals/:id/evidence", async ({ request, params, body }) =>
      command(request,body,a=>m.evidence(
        a,
        sid.parse(params.id),
        z.object({ reference: text }).parse(body).reference,
      )),
    )
    .get("/v1/admin/earnings", async ({ request }) =>
      authorizedRead(request,(model,a)=>model.earnings(a)),
    )
    .get("/v1/admin/overview", async ({ request, query: q }) => {
      const a = await overviewActor(request);
      m.role(a, "ADMIN");
      const cid = typeof q.connectionId === "string" && q.connectionId ? q.connectionId : undefined;
      const compact=q.view==="summary";
      const [earnings, destinations, proposals, connections] = await Promise.all([
        m.earnings(a),
        m.listDestinations(a),
        compact?m.proposalSummaryRows(a):m.proposals(a),
        connector.list(a),
      ]);
      const idHash = cid ? connector.identityHash(a, cid) : null;
      if(cid)requireThat(connections.some(c=>c.id===cid),'CONNECTION_NOT_FOUND',404);
      const connRows = cid&&!idHash?[]:idHash
        ? await all(m.db, "SELECT destination_key, external_id, name, members, kind FROM connector_destinations WHERE admin_id=$1 AND identity_hash=$2 ORDER BY selected_at DESC", [a.id, idHash])
        : await all(m.db, "SELECT destination_key, external_id, name, members, kind, identity_hash FROM connector_destinations WHERE admin_id=$1 ORDER BY selected_at DESC", [a.id]);
      let liveGroups: { key: string; name: string; members: number; kind: string; selected: boolean; publishable: boolean }[] = [];
      let groupReadError:string|null=null;
      if (cid) {
        const target = connections.find((c) => c.id === cid);
        if (target?.status === "CONNECTED") {
          try { liveGroups = await connector.groups(a, cid); } catch (error) {
            const e=error as {name?:string;code?:string;output?:{statusCode?:number};data?:unknown;message?:string};
            console.warn('WhatsApp group query failed',JSON.stringify({connectionId:cid,name:e?.name,code:e?.code,status:e?.output?.statusCode,serverCode:typeof e?.data==='number'?e.data:undefined,kind:e?.message?.includes('missing group id')?'MISSING_GROUP_ID':e?.message?.includes('missing <group>')?'MISSING_GROUP_NODE':e?.message?.includes('Cannot read properties')?'INVALID_METADATA':undefined}));
            liveGroups=connector.cachedGroups(a,cid);
            groupReadError=liveGroups.length?'Sincronização temporariamente indisponível. Exibindo a última lista de grupos recebida.':connRows.length?'Sincronização temporariamente indisponível. Exibindo os grupos já cadastrados.':'Não foi possível consultar os grupos agora. A lista será atualizada automaticamente.';
          }
        }
      }
      const byExtId = new Map<string, any>();
      for (const d of destinations) byExtId.set(d.external_id, d);
      const proposalsByDest = new Map<string, any[]>();
      for (const p of proposals) {
        const list = proposalsByDest.get(p.destination_id) ?? [];
        list.push(p);
        proposalsByDest.set(p.destination_id, list);
      }
      const seenDestIds = new Set<string>(),seenGroupKeys=new Set<string>();
      const groups: any[] = [];
      const pushGroup = (d: any, extra?: { key?: string; live?: boolean }) => {
        if (d.id) seenDestIds.add(d.id);
        if(extra?.key)seenGroupKeys.add(extra.key);
        const list = d.id ? (proposalsByDest.get(d.id) ?? []) : [];
        const pendingProposals = list.filter((p) => p.status === "OFFERED");
        const pastProposals = list.filter((p) => p.status !== "OFFERED");
        const earnedCents = list.filter((p) => p.status==='SETTLED').reduce((n, p) => n + Number(p.admin_cents ?? 0), 0);
        const scheduledCents=list.filter(p=>['BOOKED','DISPATCHING','ASSISTED_PENDING','PUBLISHED'].includes(p.status)).reduce((n,p)=>n+Number(p.admin_cents??0),0);
        const pendingCents = pendingProposals.reduce((n, p) => n + Number(p.admin_cents ?? 0), 0);
        groups.push({
          id: d.id ?? extra?.key ?? d.external_id,
          destinationId: d.id ?? null,
          key: extra?.key ?? null,
          name: d.name,
          members: Number(d.members ?? 0),
          kind: d.kind ?? "GROUP",
          state: d.state ?? (extra?.live ? "CONNECTED" : "SELECTED"),
          earnedCents,
          scheduledCents,
          pendingCents,
          pendingProposals,
          pastProposals,
        });
      };
      for (const cr of connRows) {
        const ext = "wa-sandbox:" + hash(cr.external_id);
        const dest = byExtId.get(ext);
        if (dest) pushGroup(dest, { key: cr.destination_key });
        else pushGroup({ external_id: ext, name: cr.name, members: cr.members, kind: cr.kind, state: "SELECTED" }, { key: cr.destination_key });
      }
      for (const lg of liveGroups) {
        if (!seenGroupKeys.has(lg.key)) {
          pushGroup({ external_id: lg.key, name: lg.name, members: lg.members, kind: lg.kind, state: lg.selected ? "SELECTED" : "AVAILABLE" }, { key: lg.key, live: true });
        }
      }
      if (!cid) {
        for (const d of destinations) {
          if (!seenDestIds.has(d.id)) pushGroup(d);
        }
      }
      const pendingCents = groups.reduce((n,g)=>n+g.pendingCents,0);
      const ids=groups.map(g=>g.destinationId).filter(Boolean);
      const earningsSeries=ids.length?await all(m.db,"SELECT to_char(l.created_at AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD') AS day,(-SUM(l.amount_cents))::bigint AS cents FROM ledger l JOIN proposals p ON p.id=l.proposal_id WHERE l.account=$1 AND p.destination_id=ANY($2::text[]) AND l.created_at>=now()-interval '30 days' GROUP BY 1 ORDER BY 1",['ADMIN:'+a.id,ids]):[];
      const overview={
        earnings: { ...earnings, pendingCents },
        earningsSeries:completeLedgerDays(earningsSeries.map(r=>({day:r.day,cents:Number(r.cents)}))),
        connections:connections.map(c=>({id:c.id,status:c.status,accountName:c.accountName,maskedNumber:c.maskedNumber,saved:c.saved})),
        groupReadError,
        groups,
      };
      return compact?adminDashboardPage(overview,q):overview;
    })
    .get("/v1/admin/destinations/:id/settings",({request,params})=>
      authorizedRead(request,(model,a)=>model.groupSettings(a,sid.parse(params.id))))
    .get("/v1/admin/destinations/:id/dashboard",async({request,params})=>{
      const a=await overviewActor(request),did=sid.parse(params.id);
      return query(async model=>{await model.destination(model.db,a,did);const rows=await model.proposals(a,did);return {pendingProposals:rows.filter(p=>p.status==="OFFERED"),pastProposals:rows.filter(p=>p.status!=="OFFERED")};});
    })
    .get("/v1/advertiser/overview", async ({ request,query:q }) => {
      const a = await overviewActor(request);
      let advId = a.id;
      if (a.role === "ADMIN") {
        const prof = await one(m.db, "SELECT advertiser_id FROM ai_advertiser_profiles WHERE admin_id=$1", [a.id]);
        if (!prof) {const empty={ campaigns: [], series:advertiserSeries([],[]),summary: { totalCampaigns: 0, totalGroups: 0, publishedGroups: 0, potentialReach: 0, totalBudgetCents: 0 } };return q.view==="summary"?advertiserDashboardPage(empty,q):empty;}
        advId = prof.advertiser_id;
      } else {
        m.role(a, "ADVERTISER");
      }
      const advActor: Actor = { id: advId, role: "ADVERTISER", name: a.name };
      if(q.view==="summary"){
        const {campaigns,series}=await query(async model=>{
          const campaigns=await model.campaignOverviewRows(advActor);
          const created=await all(model.db,"SELECT to_char(created_at AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD') AS day,count(*)::int AS value FROM campaigns WHERE advertiser_id=$1 AND created_at>=now()-interval '30 days' GROUP BY 1 ORDER BY 1",[advId]);
          const published=await all(model.db,`
            SELECT to_char(published_at AT TIME ZONE 'America/Sao_Paulo','YYYY-MM-DD') AS day,
                   count(*)::int AS count,coalesce(sum(members),0)::bigint AS reach
            FROM (
              SELECT p.members,min(e.occurred_at) AS published_at
              FROM proposals p
              JOIN campaigns c ON c.id=p.campaign_id
              JOIN proposal_events e ON e.proposal_id=p.id
              WHERE c.advertiser_id=$1 AND e.next_status IN ('PUBLISHED','SETTLED')
              GROUP BY p.id,p.members
            ) AS first_publication
            WHERE published_at>=now()-interval '30 days'
            GROUP BY 1 ORDER BY 1`,[advId]);
          return {campaigns,series:advertiserSeries(created.map(r=>({day:r.day,value:Number(r.value)})),published.map(r=>({day:r.day,count:Number(r.count),reach:Number(r.reach)})))};
        });
        const summary={totalCampaigns:campaigns.length,totalGroups:campaigns.reduce((n,c)=>n+c.groupsTotal,0),publishedGroups:campaigns.reduce((n,c)=>n+c.groupsPublished,0),potentialReach:campaigns.reduce((n,c)=>n+c.potentialReach,0),totalBudgetCents:campaigns.reduce((n,c)=>n+c.budget_cents,0)};
        return advertiserDashboardPage({campaigns,summary,series},q);
      }
      const reports=await query(async model=>q.campaignId?[await model.report(advActor,sid.parse(q.campaignId))]:model.reports(advActor));
      const out = reports.map(rep => {
          const c=rep.campaign;
          return {
            ...campaignPublic(c),
            preview:rep.creative,
            occurrences:rep.occurrences,
            paymentStatus: rep.payment?.status ?? null,
            amountCents: rep.payment?.amount_cents ?? c.budget_cents,
            unusedRefundCents: rep.payment?.unused_refund_cents ?? 0,
            potentialReach: rep.potentialAudience,
            simulatedPublications: rep.simulatedPublications,
            verifiedRealPublications: rep.verifiedRealPublications,
            ...distributionPublic(rep.placements),
            actualViews:rep.actualViews,clicks:rep.clicks,conversions:rep.conversions,conversionValueCents:rep.conversionValueCents,spentCents:rep.spentCents,clickScope:rep.clickScope,conversionScope:rep.conversionScope,
          };
        });
      return {
        campaigns: out,
        summary: {
          totalCampaigns: out.length,
          totalGroups: out.reduce((n, c) => n + c.groupsTotal, 0),
          publishedGroups: out.reduce((n, c) => n + c.groupsPublished, 0),
          potentialReach: out.reduce((n, c) => n + c.potentialReach, 0),
          totalBudgetCents: out.reduce((n, c) => n + Number(c.budget_cents ?? 0), 0),
        },
      };
    })
    .get("/r/:id",async({params})=>{
      const r=await clickRedirect(m.db,sid.parse(params.id));
      return new Response(null,{status:302,headers:{Location:r.url,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
    })
    .get("/v1/admin/proposals/:id/publication-creative",async({request,params})=>m.publicationPreview(await auth(request),sid.parse(params.id)))
    .post("/v1/advertiser/conversions",async({request,body})=>{
      const actor=await auth(request);
      const event=z.object({clickId:sid,externalId:z.string().min(1).max(128),valueCents:z.number().int().min(0).max(100000000).optional()}).strict().parse(body);
      return recordConversion(m.db,actor,event);
    })
    .post("/v1/admin/payouts", async ({ request, body }) => {
      const b = z
        .object({ amountCents: z.number().int().positive(), requestKey: text })
        .parse(body);
      return command(request,b,a=>m.payout(a,b.amountCents,b.requestKey));
    })
    .get("/v1/operator/overview", async ({ request }) => {
      m.role(await auth(request), "OPERATOR");
      return query(async model=>{const results = await Promise.all(
        ["destinations", "campaigns", "payments", "deliveries", "payouts"].map(
          async (table) => [
            table,
            (
              await model.db.query(
                "SELECT * FROM " +
                  table +
                  " ORDER BY created_at DESC LIMIT 100",
              )
            ).rows,
          ],
        ),
      );
      return Object.fromEntries(results);});
    })
    .get("/v1/operator/infrastructure",async({request})=>{m.role(await auth(request),"OPERATOR");return {workload,security:{...securitySnapshot(),alerts:alerts.sample(securitySnapshot())},primarySql:m.db.metrics??null,readSide:await reads?.status()??{configured:false},queues:await jobs?.status()??null,deadLetter:await jobs?.failed()??[],failures:await all(m.db,"SELECT id,queue,kind,attempts,error_class,created_at,retried_at FROM job_failures ORDER BY created_at DESC LIMIT 50")}})
    .post("/v1/operator/jobs/retry",async({request,body})=>command(request,body,async a=>{m.role(a,"OPERATOR");requireThat(jobs,"QUEUES_DISABLED",503);const b=z.object({queue:z.enum(["market","whatsapp"]),jobId:z.string().min(1).max(200)}).parse(body);return jobs.retry(b.queue,b.jobId)}))
    .post("/v1/operator/destinations/:id/verify", async ({ request, params }) =>
      command(request,null,a=>m.verifyDestination(a,sid.parse(params.id))),
    )
    .post("/v1/operator/payments/confirm", async ({ request, body }) => {
      const b = z
        .object({
          providerRef: text,
          amountCents: z.number().int().positive(),
          eventId: text,
        })
        .parse(body);
      return command(request,b,a=>m.payment(
        a,
        b.providerRef,
        b.amountCents,
        b.eventId,
      ));
    })
    .post(
      "/v1/operator/payments/:id/abacate-dev",
      async ({ request, params }) =>
        command(request,null,a=>abacate.create(a,sid.parse(params.id))),
    )
    .post(
      "/v1/operator/payments/:id/abacate-dev/reconcile",
      async ({ request, params }) =>
        command(request,null,a=>abacate.reconcile(a,sid.parse(params.id))),
    )
    .post(
      "/v1/operator/deliveries/:id/review",
      async ({ request, params, body }) =>
        command(request,body,a=>m.reviewEvidence(
          a,
          sid.parse(params.id),
          z.object({ approved: z.boolean() }).parse(body).approved,
        )),
    )
    .post(
      "/v1/operator/proposals/:id/dispute",
      async ({ request, params, body }) =>
        command(request,body,a=>m.resolveDispute(
          a,
          sid.parse(params.id),
          z.object({ refund: z.boolean() }).parse(body).refund,
        )),
    )
    .post("/v1/operator/proposals/:id/refund", async ({ request, params }) =>
      command(request,null,a=>m.confirmRefund(a,sid.parse(params.id))),
    )
    .post("/v1/operator/payments/:id/refund", async ({ request, params }) =>
      command(request,null,a=>m.confirmLateRefund(a,sid.parse(params.id))),
    )
    .post(
      "/v1/operator/payouts/:id/decide",
      async ({ request, params, body }) =>
        command(request,body,a=>m.decidePayout(
          a,
          sid.parse(params.id),
          z.object({ approved: z.boolean() }).parse(body).approved,
        )),
    )
    .post("/v1/operator/tick", async ({ request }) => command(request,null,async a=>{
      m.role(a, "OPERATOR");
      return jobs?jobs.trigger("market"):m.tick();
    }))
    .post(
      "/webhooks/payments",
      async ({ request }) => {
        const bytes = await readBoundedBody(request,1000000);
        const secret =
          request.headers.get("x-webhook-secret") ??
          (process.env.MARKBOT_ALLOW_QUERY_WEBHOOK_SECRET==="true"?new URL(request.url).searchParams.get("webhookSecret"):null) ??
          "";
        return abacate.acceptWebhook(
          bytes,
          secret,
          request.headers.get("x-webhook-signature") ?? "",
        );
      },
      { parse: "none" },
    )
    // Meta verification endpoint, enabled only with configured secret. No network send from sandbox.
    .get("/webhooks/whatsapp-dm", ({ query, set }) => {
      const secret = process.env.META_VERIFY_TOKEN;
      if (
        secret &&
        query["hub.mode"] === "subscribe" &&
        typeof query["hub.verify_token"]==="string"&&secureEqual(query["hub.verify_token"],secret)
      )
        return new Response(query["hub.challenge"] ?? "");
      set.status = 403;
      return { error: "WEBHOOK_NOT_CONFIGURED_OR_FORBIDDEN" };
    })
    .post(
      "/webhooks/whatsapp-dm",
      async ({ request, set }) => {
        if (!process.env.META_APP_SECRET) {
          set.status = 503;
          return { error: "WEBHOOK_NOT_CONFIGURED" };
        }
        const bytes = await readBoundedBody(request,1000000);
        return new MetaDM(m, metaConfig()).accept(
          bytes,
          request.headers.get("x-hub-signature-256") ?? "",
        );
      },
      { parse: "none" },
    );
  return app;
}
if (import.meta.main) {
  assertProductionSecurity(process.env);
  const db = await openDb();
  const memo=new InventoryMemo(process.env.REDIS_URL);
  const m = new Market(db,undefined,undefined,memo);
  const connector = new ConnectionService(undefined,undefined,undefined,new DestinationStore(db));
  const lease = process.env.REDIS_URL ? new WorkerLease(process.env.REDIS_URL) : undefined;
  if (lease) requireThat(await lease.ping() === "PONG", "REDIS_UNAVAILABLE");
  const selfChat = new SelfChat(m,connector);
  const reads=new ReadSide(db);
  const jobs=process.env.REDIS_URL?new Jobs(db,process.env.REDIS_URL):undefined;
  const distributed=process.env.REDIS_URL?new DistributedAdmission(process.env.REDIS_URL):undefined;
  if(distributed)await distributed.connect();
  const app = buildApp(m,connector,lease,selfChat,reads,jobs,new RequestSecurity(process.env.MARKBOT_MODE!=="test"),distributed);
  app.listen({
    hostname: process.env.HOST ?? "127.0.0.1",
    port: Number(process.env.PORT ?? 3000),
  });
  console.log(
    "MarkBot sandbox: http://" + app.server?.hostname + ":" + app.server?.port,
  );
  if(process.env.MARKBOT_CONNECTOR_LAB==="true"){
    console.log("MarkBot: fluxo determinístico");
    const owners=await all(db,"SELECT DISTINCT u.id,u.name,u.role FROM users u JOIN self_chat_consent c ON c.admin_id=u.id WHERE c.enabled=true AND u.active=true AND u.role='ADMIN' LIMIT 32");
    for(const owner of owners){try{if(await connector.hasSaved(owner as Actor))await connector.start(owner as Actor,{consent:true,resume:true})}catch{console.warn("Saved connector could not be resumed")}}
  }
  if(jobs)await jobs.start("whatsapp",()=>selfChat.flush());
  let running = false;
  const timer = jobs?undefined:setInterval(async () => {
    if (running) return;
    running = true;
    const token = randomUUID();
    let held = false;
    try {
      if (lease) { held = await lease.acquire(token); if (!held) return; }
      await m.tick();
      await selfChat.flush();
      await db.query("DELETE FROM ai_self_sessions WHERE expires_at<=now()");
      await db.query("DELETE FROM ai_self_menus WHERE expires_at<=now()");
      await db.query("DELETE FROM ai_self_events WHERE created_at<now()-interval '7 days'");
    } catch (e) {
      console.error("worker failed", e instanceof Error ? e.name : "unknown");
    } finally {
      if (held) await lease?.release(token).catch(()=>{});
      running = false;
    }
  }, 15000);
  const shutdown = async () => {
    clearInterval(timer);
    await jobs?.close();
    await reads.close();
    await app.stop();
    await connector.close();
    memo.close();
    distributed?.close();
    lease?.close();
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
