import { createHmac } from "node:crypto";
import {secureEqual,checkJsonShape} from "../request-security";
import { z } from "zod";
import { requireThat } from "../../packages/domain";
import { one } from "../../packages/db";
import type { Market, Actor } from "../../packages/campaigns/market";
import { Chat } from "../../packages/conversations/chat";
import {upload,readOwnedMedia} from "../../packages/campaigns/media";
import {formatReply,urlAction} from "./formats";
const mediaFields=z.object({id:z.string().regex(/^\d{1,40}$/),mime_type:z.string(),caption:z.string().max(3000).optional()});
const payload = z.object({
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            metadata: z.object({ phone_number_id: z.string() }).optional(),
            messages: z
              .array(
                z.object({
                  id: z.string(),
                  from: z.string().regex(/^\d{8,15}$/),
                  timestamp: z.string(),
                  type: z.string(),
                  text: z.object({ body: z.string().max(4000) }).optional(),
                  image:mediaFields.optional(),
                  video:mediaFields.optional(),
                  interactive:z.object({type:z.string(),button_reply:z.object({id:z.string().max(200)}).optional(),list_reply:z.object({id:z.string().max(200)}).optional()}).optional(),
                }),
              )
              .optional(),
          }),
        }),
      ),
    }),
  ),
});
export type MetaConfig = {
  appSecret: string;
  phoneNumberId: string;
  graphVersion: string;
  token: string;
  enabled: boolean;
  testNumbers: string[];
};
export class MetaDM {
  constructor(
    public m: Market,
    public config: MetaConfig,
    private http: typeof fetch = fetch,
  ) {}
  verify(bytes: Uint8Array, signature: string) {
    const expected =
      "sha256=" +
      createHmac("sha256", this.config.appSecret).update(bytes).digest("hex");
    return (
      !!this.config.appSecret &&
      secureEqual(signature,expected)
    );
  }
  private async mediaFile(media:z.infer<typeof mediaFields>){
    const headers={Authorization:"Bearer "+this.config.token};
    const r=await this.http("https://graph.facebook.com/"+this.config.graphVersion+"/"+media.id+"?phone_number_id="+this.config.phoneNumberId,{headers,redirect:"error",signal:AbortSignal.timeout(15000)});
    requireThat(r.ok,"META_MEDIA_LOOKUP_FAILED",502);
    const meta=z.object({id:z.string(),url:z.url(),mime_type:z.string(),file_size:z.number().int().positive().max(16*1024*1024)}).parse(await r.json());
    requireThat(meta.id===media.id&&meta.mime_type===media.mime_type,"META_MEDIA_MISMATCH");
    const url=new URL(meta.url);
    requireThat(url.protocol==="https:"&&!url.username&&!url.password&&(!url.port||url.port==="443")&&["lookaside.fbsbx.com","graph.facebook.com"].includes(url.hostname),"META_MEDIA_HOST_INVALID");
    const response=await this.http(url.href,{headers,redirect:"error",signal:AbortSignal.timeout(30000)});
    requireThat(response.ok&&response.body,"META_MEDIA_DOWNLOAD_FAILED",502);
    const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;requireThat(size<=meta.file_size&&size<=16*1024*1024,"MEDIA_SIZE",400);chunks.push(value)}}finally{await reader.cancel().catch(()=>{})}
    requireThat(size===meta.file_size,"META_MEDIA_SIZE_MISMATCH");
    return new File([Buffer.concat(chunks)],"creative",{type:meta.mime_type});
  }
  private async uploadPreview(actor:Actor,media:{ref:string;kind:"IMAGE"|"VIDEO"}){
    const f=await readOwnedMedia(this.m,actor.id,media.ref,media.kind);
    const body=new FormData();body.set("messaging_product","whatsapp");body.set("type",f.mime);body.set("file",new File([new Uint8Array(f.bytes)],"preview",{type:f.mime}));
    const r=await this.http("https://graph.facebook.com/"+this.config.graphVersion+"/"+this.config.phoneNumberId+"/media",{method:"POST",headers:{Authorization:"Bearer "+this.config.token},body,redirect:"error",signal:AbortSignal.timeout(30000)});
    requireThat(r.ok,"META_MEDIA_UPLOAD_FAILED",502);return z.object({id:z.string().regex(/^\d{1,40}$/)}).parse(await r.json()).id;
  }
  async accept(bytes: Uint8Array, signature: string) {
    requireThat(this.verify(bytes, signature), "INVALID_SIGNATURE", 403);
    requireThat(
      this.config.enabled &&
        this.config.token &&
        /^\d+$/.test(this.config.phoneNumberId) &&
        /^v\d+\.\d+$/.test(this.config.graphVersion),
      "LIVE_DM_DISABLED_PENDING_G0",
      503,
    );
    let raw:unknown;try{raw=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{requireThat(false,"INVALID_INPUT",400);}
    checkJsonShape(raw);const data = payload.parse(raw);
    let processed = 0;
    for (const entry of data.entry)
      for (const change of entry.changes) {
        if (
          change.value.metadata?.phone_number_id !== this.config.phoneNumberId
        )
          continue;
        for (const msg of change.value.messages ?? []) {
          if(!this.config.testNumbers.includes(msg.from))continue;
          const command=msg.type==="text"?msg.text?.body:msg.type==="interactive"?msg.interactive?.button_reply?.id??msg.interactive?.list_reply?.id:undefined;
          const media=msg.type==="image"?msg.image:msg.type==="video"?msg.video:undefined;
          if(!command&&!media)continue;
          if(msg.type==="interactive"&&command&&!/^(?:[1-4]|MENU|APROVAR [0-9a-f-]{36})$/i.test(command))continue;
          const age = this.m.now() - Number(msg.timestamp) * 1000;
          if (!Number.isFinite(age) || age < -300000 || age >= 23 * 3600000)
            continue;
          const a = await one(
            this.m.db,
            "SELECT id,name,role FROM users WHERE phone=$1 AND active=true AND dm_opt_in=true AND verified_at IS NOT NULL AND role!='OPERATOR'",
            [msg.from],
          );
          if (!a) continue;
          const claim = await this.m.db.query(
            "INSERT INTO dm_receipts(message_id,user_id,state) VALUES($1,$2,'PROCESSING') ON CONFLICT DO NOTHING RETURNING message_id",
            [msg.id, a.id],
          );
          if (!claim.rows.length) continue;
          try {
            const actor=a as Actor,chat=new Chat(this.m);
            let reply:string,previewId:string|undefined,previewKind:"image"|"video"|undefined;
            let actionPayload:ReturnType<typeof urlAction>|undefined;
            if(media){
              this.m.role(actor,"ADVERTISER");
              const st=await one(this.m.db,"SELECT state FROM conversations WHERE user_id=$1",[actor.id]);
              requireThat(st&&["ADV_TEXT","PREVIEW"].includes(st.state),"INICIE_UMA_CAMPANHA_ANTES");
              const uploaded=await upload(this.m,actor,await this.mediaFile(media));
              reply=await chat.receiveMedia(actor,{ref:uploaded.ref,kind:uploaded.kind as "IMAGE"|"VIDEO"},media.caption);
              previewId=media.id;previewKind=msg.type==="image"?"image":"video";
            }else if(actor.role==="ADVERTISER"&&/^VERLINK [0-9a-f-]{36}$/i.test(command!)){
              const p=await this.m.preview(actor,command!.split(/\s+/)[1]);requireThat(p.preview.link,"CREATIVE_HAS_NO_LINK");
              reply="Prévia do botão do anúncio";actionPayload=urlAction(reply,p.preview.link);
            }else{
              reply=await chat.receive(actor,command!);
              if(actor.role==="ADVERTISER"&&/^PR[EÉ]VIA [0-9a-f-]{36}$/i.test(command!)){
                const p=await this.m.preview(actor,command!.split(/\s+/)[1]),asset=p.preview.media?.[0];
                if(asset){previewId=await this.uploadPreview(actor,asset);previewKind=asset.kind==="IMAGE"?"image":"video";}
              }
            }
            let outgoing:any=actionPayload??formatReply(actor,command??"",reply);
            if(previewId&&previewKind){
              if(outgoing.type==="interactive"&&outgoing.interactive.type==="button")outgoing.interactive.header={type:previewKind,[previewKind]:{id:previewId}};
              else if(reply.length<=1024)outgoing={type:previewKind,[previewKind]:{id:previewId,caption:reply}};
            }
            const r = await this.http(
              "https://graph.facebook.com/" +
                this.config.graphVersion +
                "/" +
                this.config.phoneNumberId +
                "/messages",
              {
                method: "POST",
                headers: {
                  Authorization: "Bearer " + this.config.token,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  messaging_product: "whatsapp",
                  recipient_type: "individual",
                  to: msg.from,
                  ...outgoing,
                }),
                signal: AbortSignal.timeout(15000),
              },
            );
            requireThat(r.ok, "META_REPLY_FAILED", 502);
            await this.m.db.query(
              "UPDATE dm_receipts SET state='REPLIED' WHERE message_id=$1",
              [msg.id],
            );
            processed++;
          } catch (e) {
            await this.m.db.query(
              "UPDATE dm_receipts SET state='UNCERTAIN' WHERE message_id=$1",
              [msg.id],
            ); /* No blind retry: a reply may have been delivered. */
          }
        }
      }
    return { received: true, processed };
  }
}
export function metaConfig(): MetaConfig {
  return {
    appSecret: process.env.META_APP_SECRET ?? "",
    phoneNumberId: process.env.META_PHONE_NUMBER_ID ?? "",
    graphVersion: process.env.META_GRAPH_VERSION ?? "",
    token: process.env.META_ACCESS_TOKEN ?? "",
    enabled:
      process.env.META_TEST_DM_ENABLED === "true" &&
      process.env.MARKBOT_MODE === "development",
    testNumbers: (process.env.META_TEST_NUMBERS ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  };
}
