import { z } from "zod";
import { requireThat, time } from "../domain";
import { one } from "../db";
import type { Actor, Market } from "../campaigns/market";
import { createHmac } from "node:crypto";
import {secureEqual,checkJsonShape} from "../../services/request-security";
const response = z.object({
  data: z.object({
    id: z.string(),
    amount: z.number().int(),
    status: z.string(),
    devMode: z.literal(true),
    brCode: z.string().optional(),
    brCodeBase64: z.string().optional(),
    expiresAt: z.string().optional(),
  }),
});
const checkResponse = z.object({
  data: z.object({
    id: z.string(),
    status: z.string(),
    expiresAt: z.string().optional(),
  }),
});
const webhook = z.object({
  id: z.string(),
  event: z.literal("transparent.completed"),
  apiVersion: z.literal(2),
  devMode: z.literal(true),
  data: z.object({
    transparent: z.object({
      id: z.string(),
      amount: z.number().int(),
      status: z.literal("PAID"),
      devMode: z.literal(true),
    }),
    payerInformation: z.object({ method: z.literal("PIX") }),
  }),
});
const same = secureEqual;
export class AbacateSandbox {
  constructor(
    public m: Market,
    private key = process.env.ABACATE_DEV_KEY,
    private http: typeof fetch = fetch,
  ) {}
  private async request(path: string, body?: object) {
    requireThat(
      this.key?.startsWith("abc_dev_"),
      "ABACATE_DEV_KEY_REQUIRED",
      503,
    );
    const r = await this.http(
      "https://api.abacatepay.com/v2/transparents/" + path,
      {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: "Bearer " + this.key,
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      },
    );
    requireThat(r.ok, "ABACATE_REQUEST_FAILED", 502);
    return r.json();
  }
  async create(a: Actor, pid: string) {
    this.m.role(a, "OPERATOR");
    return this.createScoped(pid);
  }
  configured(){return !!this.key?.startsWith("abc_dev_")}
  async createForAdvertiser(a:Actor,pid:string){
    this.m.role(a,"ADVERTISER");
    const owned=await one(this.m.db,"SELECT p.id FROM payments p JOIN campaigns c ON c.id=p.campaign_id WHERE p.id=$1 AND c.advertiser_id=$2 AND c.mode='SIMULATED'",[pid,a.id]);
    requireThat(owned,"PAYMENT_NOT_AVAILABLE",404);
    return this.createScoped(pid);
  }
  private async createScoped(pid:string){
    this.m.dev();
    const p = await this.m.db.tx(async (q) => {
      const p = await one(q, "SELECT * FROM payments WHERE id=$1", [pid]);
      requireThat(
        p &&
          p.status === "PENDING" &&
          time(p.expires_at) > this.m.now() + 60000,
        "PAYMENT_NOT_AVAILABLE",
      );
      requireThat(
        this.key?.startsWith("abc_dev_"),
        "ABACATE_DEV_KEY_REQUIRED",
        503,
      );
      const old = await one(
        q,
        "SELECT * FROM payment_provider_charges WHERE payment_id=$1",
        [pid],
      );
      if (old) {
        requireThat(
          old.state === "CREATED",
          "PROVIDER_RECONCILIATION_REQUIRED",
        );
        return { ...p, existing: old.payload };
      }
      await q.query(
        "INSERT INTO payment_provider_charges(payment_id,provider,state) VALUES($1,'ABACATEPAY_DEV','CREATING')",
        [pid],
      );
      return p;
    });
    if (p.existing) return p.existing;
    try {
      const d = response.parse(
        await this.request("create", {
          method: "PIX",
          data: {
            amount: p.amount_cents,
            description: "MarkBot sandbox",
            externalId: p.id,
            expiresIn: Math.floor((time(p.expires_at) - this.m.now()) / 1000),
          },
        }),
      ).data;
      requireThat(
        d.amount === p.amount_cents &&
          d.status === "PENDING" &&
          d.brCode &&
          d.expiresAt,
        "PROVIDER_MISMATCH",
        502,
      );
      requireThat(
        time(d.expiresAt) <= time(p.expires_at) + 1000,
        "PROVIDER_EXPIRY_MISMATCH",
        502,
      );
      await this.m.db.query(
        "UPDATE payment_provider_charges SET external_id=$2,state='CREATED',payload=$3 WHERE payment_id=$1",
        [pid, d.id, JSON.stringify(d)],
      );
      return d;
    } catch (e) {
      await this.m.db.query(
        "UPDATE payment_provider_charges SET state='UNCERTAIN' WHERE payment_id=$1",
        [pid],
      );
      throw e;
    }
  }
  async reconcile(a: Actor, pid: string) {
    this.m.role(a, "OPERATOR");
    this.m.dev();
    const p = await one(
      this.m.db,
      "SELECT p.*,c.external_id,c.payload FROM payments p JOIN payment_provider_charges c ON c.payment_id=p.id WHERE p.id=$1 AND c.state IN ('CREATED','CONFIRMED')",
      [pid],
    );
    requireThat(
      p?.external_id &&
        p.payload?.devMode === true &&
        p.payload.amount === p.amount_cents,
      "PROVIDER_CHARGE_NOT_FOUND",
      404,
    );
    const d = checkResponse.parse(
      await this.request("check?id=" + encodeURIComponent(p.external_id)),
    ).data;
    requireThat(d.id === p.external_id, "PROVIDER_MISMATCH", 502);
    if (d.status !== "PAID") return { status: d.status, devMode: true };
    const r = await this.m.payment(
      a,
      p.provider_ref,
      p.amount_cents,
      "abacate:" + d.id,
      "ABACATEPAY_DEV",
    );
    await this.m.db.query(
      "UPDATE payment_provider_charges SET state='CONFIRMED' WHERE payment_id=$1",
      [pid],
    );
    return r;
  }
  async acceptWebhook(
    bytes: Uint8Array,
    receivedSecret: string,
    signature: string,
    secret = process.env.ABACATE_WEBHOOK_SECRET ?? "",
    publicKey = process.env.ABACATE_WEBHOOK_PUBLIC_KEY ?? "",
  ) {
    this.m.dev();
    requireThat(
      secret.length >= 32 &&
        publicKey.length >= 32 &&
        this.key?.startsWith("abc_dev_"),
      "ABACATE_WEBHOOK_NOT_CONFIGURED",
      503,
    );
    requireThat(
      same(receivedSecret, secret) &&
        same(
          signature,
          createHmac("sha256", publicKey).update(bytes).digest("base64"),
        ),
      "INVALID_WEBHOOK_SIGNATURE",
      401,
    );
    let raw:any;try{raw=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{requireThat(false,"INVALID_INPUT",400);}
    checkJsonShape(raw);requireThat(raw&&typeof raw==="object"&&!Array.isArray(raw),"INVALID_INPUT",400);
    if (raw.event !== "transparent.completed") return { ignored: true };
    const e = webhook.parse(raw),
      d = e.data.transparent;
    const p = await one(
      this.m.db,
      "SELECT p.id,p.amount_cents FROM payments p JOIN payment_provider_charges c ON c.payment_id=p.id WHERE c.external_id=$1",
      [d.id],
    );
    requireThat(
      p && p.amount_cents === d.amount,
      "PAYMENT_AMOUNT_MISMATCH",
      409,
    );
    return this.reconcile(
      { id: "system:abacate", name: "AbacatePay Dev", role: "OPERATOR" },
      p.id,
    );
  }
}
