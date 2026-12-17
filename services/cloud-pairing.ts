import {randomBytes} from "node:crypto";
import {z} from "zod";
import {BrazilPhone} from "../packages/domain/brazil-phone";
import {id,hash,DomainError} from "../packages/domain";
import {one,type Database} from "../packages/db";
import type {Actor} from "../packages/campaigns/market";
import type {ConnectionService} from "./whatsapp-connector/connection-service";
import {checkJsonShape,readBoundedBody,RequestSecurity} from "./request-security";
import {anonymousConnector,cloudUnavailable} from "./cloud-rpc";

const root="/v1/connector/whatsapp",cookieName="__Host-markbot_cloud";
const pairBody=z.object({consent:z.literal(true),phone:BrazilPhone.optional(),resume:z.literal(false).optional()}).strict();
const pendingRoutes=new Set(["GET "+root,"GET "+root+"/qr","POST "+root+"/link","POST "+root+"/cancel"]);
const cookie=(token:string,maxAge=604800)=>cookieName+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age="+maxAge;
const readCookie=(request:Request)=>request.headers.get("cookie")?.match(/(?:^|;\s*)__Host-markbot_cloud=([a-f0-9]{64})(?:;|$)/)?.[1];
const attachCookie=(response:Response,value:string)=>{const headers=new Headers(response.headers);headers.set("Set-Cookie",value);return new Response(response.body,{status:response.status,headers});};
const json=async(request:Request)=>{const bytes=await readBoundedBody(request,65536);try{const body=JSON.parse(new TextDecoder().decode(bytes));checkJsonShape(body);return body;}catch{throw new DomainError("INVALID_INPUT",400);}};
type BrowserActor=Actor&{active:boolean};
export class CloudPairing{
 private security=new RequestSecurity(true);
 constructor(private db:Database,private connector:ConnectionService,private api:(request:Request)=>Promise<Response>,private admission:(scope:string,rate:number,burst:number)=>Promise<void>,private onVerifiedPaired?:(actor:Actor,phone:string)=>Promise<void>){
  connector.onPaired=async(a,identity,verifiedPhone)=>{
   // Persist the consent from the pairing form after the verified handshake,
   // independently of whether the browser stays open to poll the status.
   await this.db.tx(async q=>{
    await q.query("UPDATE users SET active=true,verified_at=now(),session_expires_at=now()+interval '7 days' WHERE id=$1 AND active=false AND verified_at IS NULL AND name='Administrador WhatsApp' AND role='ADMIN' AND session_expires_at>now()",[a.id]);
    if(!await one(q,"SELECT id FROM users WHERE id=$1 AND active=true AND role='ADMIN'",[a.id]))return;
    await q.query("INSERT INTO self_chat_consent(admin_id,identity_hash,enabled) VALUES($1,$2,true) ON CONFLICT(admin_id,identity_hash) DO NOTHING",[a.id,identity]);
   });
   if(this.onVerifiedPaired&&verifiedPhone)await this.onVerifiedPaired(a,verifiedPhone);
  };
 }
 async handle(request:Request):Promise<Response>{
  const target=new URL(request.url),path=target.pathname,method=request.method,route=method+" "+path;
  this.security.admit(request,"cloud-pairing");
  if(!path.startsWith("/v1/")||path.startsWith("/v1/local/")||path.startsWith("/v1/media")||path.includes("/creative-media/")||path.includes("/pix-settings"))return cloudUnavailable("CLOUD_FEATURE_DISABLED",403);
  const token=readCookie(request);
  // Existing authenticated API clients retain their normal authorization path.
  if(!token&&/^Bearer [a-f0-9]{64}$/.test(request.headers.get("authorization")??""))return this.api(request);
  if(!["GET","HEAD","OPTIONS"].includes(method)&&request.headers.get("origin")!==target.origin)return cloudUnavailable("CROSS_ORIGIN_FORBIDDEN",403);
  let actor:BrowserActor|undefined=token?await one(this.db,"SELECT id,name,role,active FROM users WHERE token_hash=$1 AND role='ADMIN' AND session_expires_at>now() AND (active=true OR (verified_at IS NULL AND name='Administrador WhatsApp'))",[hash(token)]) as BrowserActor|undefined:undefined;
  if(!actor){
   if(route==="GET "+root)return anonymousConnector(true);
   if(route!=="POST "+root+"/link")return cloudUnavailable("UNAUTHORIZED",401);
   const parsed=pairBody.safeParse(await json(request));if(!parsed.success)return cloudUnavailable("INVALID_INPUT",400);
   await this.admission("cloud-onboarding",0.1,4);
   const pending=await one(this.db,"SELECT COUNT(*)::int AS count FROM users WHERE active=false AND verified_at IS NULL AND role='ADMIN' AND name='Administrador WhatsApp' AND session_expires_at>now()");
   if(Number(pending?.count)>=32)return cloudUnavailable("CONNECTOR_BUSY",429);
   const newToken=randomBytes(32).toString("hex"),owner=id();
   await this.db.query("INSERT INTO users(id,name,role,token_hash,active,dm_opt_in,session_expires_at) VALUES($1,$2,'ADMIN',$3,false,false,now()+interval '10 minutes')",[owner,"Administrador WhatsApp",hash(newToken)]);
   actor={id:owner,name:"Administrador WhatsApp",role:"ADMIN",active:false};
   const link=await this.connector.start(actor,parsed.data);
   return attachCookie(Response.json(link,{headers:{"Cache-Control":"no-store"}}),cookie(newToken));
  }
  // An inactive user is not accepted by the normal Market.actor guard.
  // Only the socket's successful identity handshake can activate this account.
  if(!actor.active&&this.connector.status(actor).status==="CONNECTED"){
   const verified=await one(this.db,"UPDATE users SET active=true,verified_at=now(),session_expires_at=now()+interval '7 days' WHERE id=$1 AND active=false AND session_expires_at>now() RETURNING id",[actor.id]);
   if(!verified&&!await one(this.db,"SELECT id FROM users WHERE id=$1 AND active=true AND role='ADMIN' AND session_expires_at>now()",[actor.id]))return cloudUnavailable("UNAUTHORIZED",401);
   actor={...actor,active:true};
  }
  if(!actor.active){
   if(!pendingRoutes.has(route))return cloudUnavailable("UNAUTHORIZED",401);
   await this.admission("cloud-pending:"+actor.id,5,10);
   if(route==="GET "+root)return Response.json({...this.connector.status(actor),connections:await this.connector.list(actor),saved:false},{headers:{"Cache-Control":"no-store"}});
   if(route==="GET "+root+"/qr")return this.connector.qrImage(actor,target.searchParams.get("connectionId")??undefined);
   if(route==="POST "+root+"/cancel"){const parsed=z.object({connectionId:z.string().max(64).optional()}).strict().safeParse(await json(request));if(!parsed.success)return cloudUnavailable("INVALID_INPUT",400);return Response.json(await this.connector.cancel(actor,parsed.data.connectionId));}
   const parsed=pairBody.safeParse(await json(request));if(!parsed.success)return cloudUnavailable("INVALID_INPUT",400);
   const state=this.connector.status(actor);if(["WAITING","RECONNECTING"].includes(state.status))return Response.json(state,{headers:{"Cache-Control":"no-store"}});
   return Response.json(await this.connector.start(actor,parsed.data),{headers:{"Cache-Control":"no-store"}});
  }
  const headers=new Headers(request.headers);headers.delete("cookie");headers.set("authorization","Bearer "+token);
  return this.api(new Request(request,{headers}));
 }
}
