import { Elysia } from "elysia";
import { swagger } from "@elysiajs/swagger";
import { z } from "zod";
import { openDb, one, all } from "../../packages/db";
import { Market, type Actor } from "../../packages/campaigns/market";
import { DomainError, requireThat, hash, Category, Geo, Rules } from "../../packages/domain";
import { Chat } from "../../packages/conversations/chat";
import { upload, download } from "../../packages/campaigns/media";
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
const sid = z.string().uuid();
const text = z.string().min(1).max(500);
export function buildApp(m: Market, connector = new ConnectionService(undefined,undefined,undefined,new DestinationStore(m.db)), lease?: WorkerLease, selfChat = new SelfChat(m,connector), reads?:ReadSide,jobs?:Jobs) {
  const query=<T>(f:(model:Market)=>Promise<T>)=>reads?reads.run(db=>f(new Market(db,m.now,m.connector))):f(m);
  const workload={queries:0,commands:0};
  const chat = new Chat(m);
  const abacate = new AbacateSandbox(m);
  const publicationLab = new PublicationLab(m,connector);
  const localHost = (request: Request) => {
    const host = request.headers.get("host") ?? "";
    const origin = request.headers.get("origin");
    return process.env.MARKBOT_LOCAL_QR === "true" &&
      process.env.MARKBOT_MODE === "development" &&
      request.headers.get("x-markbot-local-proxy") === "1" &&
      /^(127\.0\.0\.1|localhost):\d+$/.test(host) &&
      (!origin || origin === "http://" + host) &&
      !["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "");
  };
  const cookieToken = (request: Request) => request.headers.get("cookie")?.match(/(?:^|;\s*)markbot_local=([a-f0-9]{64})(?:;|$)/)?.[1];
  const auth = async (request: Request): Promise<Actor> => {
    const token = request.headers
      .get("authorization")
      ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] ?? (localHost(request) ? cookieToken(request) : undefined);
    requireThat(token, "UNAUTHORIZED", 401);
    return m.actor(token);
  };
  const app = new Elysia()
    .onRequest(({request})=>{if(new URL(request.url).pathname.startsWith("/v1/")){if(["GET","HEAD"].includes(request.method))workload.queries++;else workload.commands++;}})
    .use(
      swagger({
        path: "/docs",
        documentation: {
          info: { title: "MarkBot v6.0 – Sandbox", version: "0.1.0" },
          components: {
            securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } },
          },
          security: [{ bearerAuth: [] }],
        },
      }),
    )
    .onError(({ error, set }) => {
      if (error instanceof DomainError) {
        set.status = error.status;
        return { error: error.code };
      }
      if (error instanceof z.ZodError) {
        set.status = 400;
        return { error: "INVALID_INPUT", issues: error.issues };
      }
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
      () =>
        new Response(Bun.file(new URL("../web/index.html", import.meta.url)), {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "Content-Security-Policy":
              "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; frame-ancestors 'none'",
            "X-Content-Type-Options": "nosniff",
          },
        }),
    )
    .get(
      "/app.js",
      () =>
        new Response(Bun.file(new URL("../web/app.js", import.meta.url)), {
          headers: { "Content-Type": "text/javascript; charset=utf-8" },
        }),
    )
    .get("/ui.js",()=>new Response(Bun.file(new URL("../web/dist/ui.js",import.meta.url)),{headers:{"Content-Type":"text/javascript; charset=utf-8"}}))
    .get("/chunks/:file",({params})=>{requireThat(/^[a-zA-Z0-9_-]+\.js$/.test(params.file),"NOT_FOUND",404);return new Response(Bun.file(new URL("../web/dist/chunks/"+params.file,import.meta.url)),{headers:{"Content-Type":"text/javascript; charset=utf-8"}})})
    .get(
      "/style.css",
      () =>
        new Response(Bun.file(new URL("../web/dist/style.css", import.meta.url)), {
          headers: { "Content-Type": "text/css; charset=utf-8" },
        }),
    )
    .get("/health", async () => {
      await m.db.query("SELECT 1");
      if (lease) requireThat(await lease.ping() === "PONG", "REDIS_UNAVAILABLE", 503);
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
    .post("/v1/local/qr", async ({request}) => {
      requireThat(localHost(request) && request.headers.get("x-markbot-onboarding") === "1", "LOCAL_QR_DISABLED", 403);
      let token = cookieToken(request);
      let actor: Actor | undefined;
      if(token) { try { actor = await m.actor(token); } catch { token = undefined; } }
      if(!actor){
        const u = await m.createUser("Administrador WhatsApp local", "ADMIN");
        token = u.token;
        actor = {id:u.id,name:u.name,role:u.role};
      }
      let state = connector.status(actor);
      if(!["WAITING","CONNECTED","RECONNECTING"].includes(state.status)){
        const resume = await connector.hasSaved(actor);
        state = {...await connector.start(actor,{consent:true,resume}),enabled:true};
      }
      return new Response(JSON.stringify(state),{headers:{"Content-Type":"application/json","Cache-Control":"no-store","Set-Cookie":"markbot_local="+token+"; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800"}});
    })
    .post("/v1/local/logout", async ({request}) => {
      requireThat(localHost(request) && request.headers.get("x-markbot-onboarding") === "1", "FORBIDDEN",403);
      const token = cookieToken(request);
      if(token){const actor = await m.actor(token);await connector.disconnect(actor);}
      return new Response(JSON.stringify({ok:true}),{headers:{"Content-Type":"application/json","Set-Cookie":"markbot_local=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0"}});
    })
    .get("/v1/connector/whatsapp", async ({request}) => connector.status(await auth(request)))
    .get("/v1/connector/whatsapp/self", async ({request}) => selfChat.status(await auth(request)))
    .get("/v1/connector/whatsapp/self/metrics", async ({request}) => selfChat.metrics(await auth(request)))
    .post("/v1/connector/whatsapp/self/consent", async ({request,body}) => selfChat.consent(await auth(request),z.object({enabled:z.boolean()}).strict().parse(body).enabled))
    .post("/v1/connector/whatsapp/self/test", async ({request}) => selfChat.test(await auth(request)))
    .post("/v1/connector/whatsapp/self/rich-test", async ({request,body}) => {const b=z.object({format:z.enum(["BUTTONS","LIST","CTA","CAROUSEL"]),variant:z.enum(["NATIVE","CARD","TEXT"]).default("NATIVE")}).strict().parse(body);return selfChat.richTest(await auth(request),b.format,b.variant)})
    .post("/v1/connector/whatsapp/self/native-consent", async ({request,body}) => selfChat.nativeConsent(await auth(request),z.object({enabled:z.boolean()}).strict().parse(body).enabled))
    .post("/v1/connector/whatsapp/link", async ({request,body}) => connector.start(await auth(request),z.object({consent:z.literal(true),resume:z.boolean().optional(),phone:z.string().regex(/^\d{8,15}$/).optional()}).strict().parse(body)))
    .get("/v1/connector/whatsapp/qr", async ({request}) => connector.qrImage(await auth(request)))
    .get("/v1/connector/whatsapp/groups", async ({request}) => connector.groups(await auth(request)))
    .get("/v1/connector/whatsapp/lab-deliveries", async ({request}) => publicationLab.list(await auth(request)))
    .post("/v1/connector/whatsapp/groups/:id/test", async ({request,params,body}) => {const b=z.object({requestId:sid,consent:z.literal(true)}).strict().parse(body);return publicationLab.send(await auth(request),sid.parse(params.id),b.requestId,b.consent)})
    .post("/v1/connector/whatsapp/channels/discover", async ({request,body}) => connector.discoverChannel(await auth(request),z.object({invite:z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/)}).strict().parse(body).invite))
    .post("/v1/connector/whatsapp/groups/:id", async ({request,params}) => connector.select(await auth(request),sid.parse(params.id)))
    .post("/v1/connector/whatsapp/groups/:id/inventory", async ({request,params,body}) => {
      const a=await auth(request),g=await connector.selectedDestination(a,sid.parse(params.id));
      const b=z.object({category:Category,geo:Geo,rules:Rules}).strict().parse(body);
      requireThat(g.members>0&&g.members<=100000&&g.kind!=="COMMUNITY","DESTINATION_UNAVAILABLE");
      const externalId="wa-sandbox:"+hash(g.id);
      const existing=await one(m.db,"SELECT id,admin_id,state FROM destinations WHERE external_id=$1",[externalId]);
      if(existing){requireThat(existing.admin_id===a.id,"DUPLICATE_DESTINATION");return {id:existing.id,state:existing.state,mode:"SIMULATED",existing:true};}
      const c=await m.createConnection(a);
      return {...await m.createDestination(a,{name:g.name.slice(0,120),externalId,kind:g.kind,members:g.members,mode:"SIMULATED",connectionId:c.id,...b}),mode:"SIMULATED"};
    })
    .delete("/v1/connector/whatsapp/groups/:id", async ({request,params}) => connector.deselect(await auth(request),sid.parse(params.id)))
    .post("/v1/connector/whatsapp/pause", async ({request}) => connector.pause(await auth(request)))
    .post("/v1/connector/whatsapp/disconnect", async ({request}) => connector.disconnect(await auth(request)))
    .post("/v1/connector/whatsapp/cancel", async ({request}) => connector.cancel(await auth(request)))
    .post("/v1/chat", async ({ request, body }) => ({
      reply: await chat.receive(
        await auth(request),
        z.object({ message: z.string().min(1).max(4000) }).parse(body).message,
      ),
      simulated: true,
    }))
    .post("/v1/chat/media", async ({ request, body }) => {
      const b = z
        .object({
          ref: z.string().regex(/^[a-f0-9]{64}$/),
          kind: z.enum(["IMAGE", "VIDEO"]),
          caption: z.string().max(3000).optional(),
        })
        .parse(body);
      return {
        reply: await chat.receiveMedia(
          await auth(request),
          { ref: b.ref, kind: b.kind },
          b.caption,
        ),
        simulated: true,
      };
    })
    .get("/v1/notifications", async ({ request }) =>
      query(async model=>model.notifications(await auth(request))),
    )
    .post("/v1/notifications/:id/ack", async ({ request, params }) =>
      m.ack(await auth(request), sid.parse(params.id)),
    )
    .post("/v1/media", async ({ request, body }) =>
      upload(
        m,
        await auth(request),
        z.object({ file: z.instanceof(File) }).parse(body).file,
      ),
    )
    .get("/v1/media/:ref", async ({ request, params }) =>
      download(m, await auth(request), params.ref),
    )
    .get("/v1/campaigns", async ({ request }) =>
      query(async model=>model.listCampaigns(await auth(request))),
    )
    .post("/v1/campaigns", async ({ request, body }) =>
      m.createCampaign(await auth(request), body),
    )
    .post(
      "/v1/campaigns/:id/creative-revisions",
      async ({ request, body, params }) =>
        m.addCreative(await auth(request), sid.parse(params.id), body),
    )
    .post("/v1/campaigns/:id/preview", async ({ request, params }) =>
      m.preview(await auth(request), sid.parse(params.id)),
    )
    .post(
      "/v1/campaigns/:id/approve-creative",
      async ({ request, body, params }) => {
        const b = z
          .object({ revisionId: sid, hash: z.string().length(64) })
          .parse(body);
        return m.approveCreative(
          await auth(request),
          sid.parse(params.id),
          b.revisionId,
          b.hash,
        );
      },
    )
    .post("/v1/campaigns/:id/match", async ({ request, params }) =>
      m.match(await auth(request), sid.parse(params.id)),
    )
    .get("/v1/campaigns/:id/quote", async ({ request, params }) =>
      m.getQuote(await auth(request), sid.parse(params.id)),
    )
    .post("/v1/campaigns/:id/accept-quote", async ({ request, params, body }) =>
      m.checkout(
        await auth(request),
        sid.parse(params.id),
        z.object({ hash: z.string().length(64) }).parse(body).hash,
      ),
    )
    .post("/v1/campaigns/:id/checkout", async ({ request, params, body }) =>
      m.checkout(
        await auth(request),
        sid.parse(params.id),
        z.object({ hash: z.string().length(64) }).parse(body).hash,
      ),
    )
    .get("/v1/campaigns/:id/report", async ({ request, params }) =>
      query(async model=>model.report(await auth(request), sid.parse(params.id))),
    )
    .post("/v1/campaigns/:id/disputes", async ({ request, params, body }) =>
      m.dispute(
        await auth(request),
        sid.parse(params.id),
        z.object({ proposalId: sid }).parse(body).proposalId,
      ),
    )
    .get("/v1/admin/destinations", async ({ request }) =>
      query(async model=>model.listDestinations(await auth(request))),
    )
    .post("/v1/admin/destinations", async ({ request, body }) =>
      m.createDestination(await auth(request), body),
    )
    .put(
      "/v1/admin/destinations/:id/rules",
      async ({ request, params, body }) =>
        m.updateRules(await auth(request), sid.parse(params.id), body),
    )
    .post("/v1/admin/destinations/:id/pause", async ({ request, params }) =>
      m.pauseDestination(await auth(request), sid.parse(params.id)),
    )
    .post("/v1/admin/destinations/:id/revoke", async ({ request, params }) =>
      m.pauseDestination(await auth(request), sid.parse(params.id), true),
    )
    .get("/v1/admin/connections", async ({ request }) =>
      query(async model=>model.connections(await auth(request))),
    )
    .post("/v1/admin/connections/pairing-intents", async ({ request }) =>
      m.createConnection(await auth(request)),
    )
    .post("/v1/admin/connections/:id/disconnect", async ({ request, params }) =>
      m.revokeConnection(await auth(request), sid.parse(params.id)),
    )
    .get("/v1/proposals", async ({ request }) =>
      query(async model=>model.proposals(await auth(request))),
    )
    .post("/v1/proposals/:id/approve", async ({ request, params }) =>
      m.decide(await auth(request), sid.parse(params.id), "APPROVE"),
    )
    .post("/v1/proposals/:id/reject", async ({ request, params }) =>
      m.decide(await auth(request), sid.parse(params.id), "REJECT"),
    )
    .post("/v1/proposals/:id/request-changes", async ({ request, params }) =>
      m.decide(await auth(request), sid.parse(params.id), "CHANGE"),
    )
    .post("/v1/proposals/:id/evidence", async ({ request, params, body }) =>
      m.evidence(
        await auth(request),
        sid.parse(params.id),
        z.object({ reference: text }).parse(body).reference,
      ),
    )
    .get("/v1/admin/earnings", async ({ request }) =>
      query(async model=>model.earnings(await auth(request))),
    )
    .post("/v1/admin/payouts", async ({ request, body }) => {
      const b = z
        .object({ amountCents: z.number().int().positive(), requestKey: text })
        .parse(body);
      return m.payout(await auth(request), b.amountCents, b.requestKey);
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
    .get("/v1/operator/infrastructure",async({request})=>{m.role(await auth(request),"OPERATOR");return {workload,primarySql:m.db.metrics??null,readSide:await reads?.status()??{configured:false},queues:await jobs?.status()??null,deadLetter:await jobs?.failed()??[],failures:await all(m.db,"SELECT id,queue,kind,attempts,error_class,created_at,retried_at FROM job_failures ORDER BY created_at DESC LIMIT 50")}})
    .post("/v1/operator/jobs/retry",async({request,body})=>{m.role(await auth(request),"OPERATOR");requireThat(jobs,"QUEUES_DISABLED",503);const b=z.object({queue:z.enum(["market","whatsapp"]),jobId:z.string().min(1).max(200)}).parse(body);return jobs.retry(b.queue,b.jobId)})
    .post("/v1/operator/destinations/:id/verify", async ({ request, params }) =>
      m.verifyDestination(await auth(request), sid.parse(params.id)),
    )
    .post("/v1/operator/payments/confirm", async ({ request, body }) => {
      const b = z
        .object({
          providerRef: text,
          amountCents: z.number().int().positive(),
          eventId: text,
        })
        .parse(body);
      return m.payment(
        await auth(request),
        b.providerRef,
        b.amountCents,
        b.eventId,
      );
    })
    .post(
      "/v1/operator/payments/:id/abacate-dev",
      async ({ request, params }) =>
        abacate.create(await auth(request), sid.parse(params.id)),
    )
    .post(
      "/v1/operator/payments/:id/abacate-dev/reconcile",
      async ({ request, params }) =>
        abacate.reconcile(await auth(request), sid.parse(params.id)),
    )
    .post(
      "/v1/operator/deliveries/:id/review",
      async ({ request, params, body }) =>
        m.reviewEvidence(
          await auth(request),
          sid.parse(params.id),
          z.object({ approved: z.boolean() }).parse(body).approved,
        ),
    )
    .post(
      "/v1/operator/proposals/:id/dispute",
      async ({ request, params, body }) =>
        m.resolveDispute(
          await auth(request),
          sid.parse(params.id),
          z.object({ refund: z.boolean() }).parse(body).refund,
        ),
    )
    .post("/v1/operator/proposals/:id/refund", async ({ request, params }) =>
      m.confirmRefund(await auth(request), sid.parse(params.id)),
    )
    .post("/v1/operator/payments/:id/refund", async ({ request, params }) =>
      m.confirmLateRefund(await auth(request), sid.parse(params.id)),
    )
    .post(
      "/v1/operator/payouts/:id/decide",
      async ({ request, params, body }) =>
        m.decidePayout(
          await auth(request),
          sid.parse(params.id),
          z.object({ approved: z.boolean() }).parse(body).approved,
        ),
    )
    .post("/v1/operator/tick", async ({ request }) => {
      m.role(await auth(request), "OPERATOR");
      return jobs?jobs.trigger("market"):m.tick();
    })
    .post(
      "/webhooks/payments",
      async ({ request }) => {
        const bytes = new Uint8Array(await request.arrayBuffer());
        requireThat(bytes.length <= 1000000, "PAYLOAD_TOO_LARGE", 413);
        const secret =
          request.headers.get("x-webhook-secret") ??
          new URL(request.url).searchParams.get("webhookSecret") ??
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
        query["hub.verify_token"] === secret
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
        const bytes = new Uint8Array(await request.arrayBuffer());
        requireThat(bytes.length <= 1000000, "PAYLOAD_TOO_LARGE", 413);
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
  const db = await openDb();
  const m = new Market(db);
  const connector = new ConnectionService(undefined,undefined,undefined,new DestinationStore(db));
  const lease = process.env.REDIS_URL ? new WorkerLease(process.env.REDIS_URL) : undefined;
  if (lease) requireThat(await lease.ping() === "PONG", "REDIS_UNAVAILABLE");
  const selfChat = new SelfChat(m,connector);
  const reads=new ReadSide(db);
  const jobs=process.env.REDIS_URL?new Jobs(db,process.env.REDIS_URL):undefined;
  const app = buildApp(m,connector,lease,selfChat,reads,jobs);
  app.listen({
    hostname: process.env.HOST ?? "127.0.0.1",
    port: Number(process.env.PORT ?? 3000),
  });
  console.log(
    "MarkBot sandbox: http://" + app.server?.hostname + ":" + app.server?.port,
  );
  if(process.env.MARKBOT_CONNECTOR_LAB==="true"){
    console.log("MarkBot: fluxo determinístico");
    const owners=await all(db,"SELECT u.id,u.name,u.role FROM users u JOIN self_chat_consent c ON c.admin_id=u.id WHERE c.enabled=true AND u.active=true AND u.role='ADMIN' LIMIT 32");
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
    lease?.close();
    await db.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
