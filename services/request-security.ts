import {createHash,timingSafeEqual} from "node:crypto";
import {DomainError,requireThat} from "../packages/domain";
export function secureEqual(a:string,b:string){
 const x=Buffer.from(a),y=Buffer.from(b);
 return x.length===y.length&&timingSafeEqual(x,y);
}
type Bucket={tokens:number;at:number};
// Bounded per-process admission control. Proxy limits provide the per-IP
// boundary; client-supplied forwarding headers are never consulted here.
export class RequestSecurity {
 private buckets=new Map<string,Bucket>();
 private verified=new Map<string,{expires:number;actorId:string}>();
 private cooldown=new Map<string,number>();
 private lastSweep=0;
 readonly metrics={rateLimited:0,rejectedAuth:0,bodyRejected:0,crossOrigin:0,cooldownActivated:0};
 constructor(public enabled=true,private now=()=>Date.now()){}
 private take(key:string,rate:number,burst:number){
  if(!this.enabled)return true;
  const now=this.now();
  if(now-this.lastSweep>60000){for(const [k,v] of this.buckets)if(now-v.at>120000)this.buckets.delete(k);for(const [k,v] of this.verified)if(v.expires<=now)this.verified.delete(k);for(const [k,v] of this.cooldown)if(v<=now)this.cooldown.delete(k);this.lastSweep=now;}
  let b=this.buckets.get(key);
  if(!b){if(this.buckets.size>=20000)return false;b={tokens:burst,at:now};this.buckets.set(key,b);}
  b.tokens=Math.min(burst,b.tokens+Math.max(0,now-b.at)*rate/1000);b.at=now;
  if(b.tokens<1)return false;b.tokens--;return true;
 }
 private limited(){this.metrics.rateLimited++;throw new DomainError("RATE_LIMITED",429);}
 admit(request:Request,peer:string){
  const path=new URL(request.url).pathname,write=!["GET","HEAD","OPTIONS"].includes(request.method);
  if(!this.take("global",4000,5000))this.limited();
  if(!this.take("peer:"+peer,3000,4000))this.limited();
  if(path.startsWith("/v1/local/")&&!this.take("local:"+peer,0.2,8))this.limited();
  if(path.startsWith("/webhooks/")&&!this.take("webhook:"+peer,10,30))this.limited();
  if(path.startsWith("/r/")&&!this.take("redirect:"+peer,20,40))this.limited();
  if(write&&path.startsWith("/v1/")){
   const origin=request.headers.get("origin"),host=request.headers.get("host")??new URL(request.url).host;
   // Browser cookie commands are local-only; cross-origin bearer commands are
   // also refused. Non-browser clients normally omit Origin.
   if(["cross-site","same-site"].includes(request.headers.get("sec-fetch-site")??"")||origin&&origin!=="http://"+host&&origin!=="https://"+host){
    this.metrics.crossOrigin++;throw new DomainError("CROSS_ORIGIN_FORBIDDEN",403);
   }
  }
  const length=request.headers.get("content-length");
  const limit=path==="/v1/media"?17*1024*1024:path.startsWith("/webhooks/")?1000000:256*1024;
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>limit)){this.metrics.bodyRejected++;throw new DomainError("PAYLOAD_TOO_LARGE",413);}
  const encoding=request.headers.get("content-encoding");
  if(encoding&&encoding.toLowerCase()!=="identity")throw new DomainError("UNSUPPORTED_CONTENT_ENCODING",415);
  if(request.url.length>8192)throw new DomainError("URI_TOO_LONG",414);
 }
 beforeAuth(peer:string,token:string,write:boolean,path:string){
  if(!this.enabled)return;
  // Known credentials still undergo DB authorization on every request.
  // This admission hint only avoids throttling established clients when
  // unknown credentials are repeatedly presented through a shared proxy.
  const known=this.verified.get(credentialFingerprint(token));
  if(known&&known.expires>this.now()){this.account(known.actorId,write,path);return known.actorId;}
  if((this.cooldown.get(peer)??0)>this.now()||!this.take("auth:"+peer,30,60)||!this.take("auth-global",300,600))this.limited();
 }
 authSuccess(token:string,actorId:string){
  if(!this.enabled)return;
  const key=credentialFingerprint(token);
  if(this.verified.size>=10000&&!this.verified.has(key))this.verified.delete(this.verified.keys().next().value!);
  this.verified.set(key,{expires:this.now()+60000,actorId});
 }
 authFailure(peer:string,token?:string){
  this.metrics.rejectedAuth++;if(token)this.verified.delete(credentialFingerprint(token));
  // Missing credentials are rejected without querying PostgreSQL. Do not
  // let those cheap requests lock out newly authenticated users behind
  // the same reverse proxy. Only actual failed credential verification
  // activates the peer cooldown.
  if(!this.take("failed:"+peer,2,12)){if(token&&(this.cooldown.size<20000||this.cooldown.has(peer))){this.cooldown.set(peer,this.now()+5000);this.metrics.cooldownActivated++;}this.limited();}
 }
 account(actorId:string,write:boolean,path:string){
  if(!this.take("account:"+actorId+":"+write,write?20:60,write?40:120))this.limited();
  if((path.endsWith("/match")||write&&(path.startsWith("/v1/connector/whatsapp/")||["/v1/advertiser/web-campaigns/estimate","/v1/advertiser/locations/cep"].includes(path)))&&!this.take("costly:"+actorId,2,8))this.limited();
 }
}
export async function readBoundedBody(request:Request,limit:number){
 const reader=request.body?.getReader();if(!reader)return new Uint8Array();
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel().catch(()=>{});throw new DomainError("PAYLOAD_TOO_LARGE",413);}chunks.push(value);}}
 finally{reader.releaseLock();}
 const result=new Uint8Array(size);let offset=0;for(const chunk of chunks){result.set(chunk,offset);offset+=chunk.byteLength;}return result;
}
export function checkJsonShape(value:unknown){
 const stack:[unknown,number][]=[[value,0]];let nodes=0;
 while(stack.length){
  const [v,depth]=stack.pop()!;
  requireThat(++nodes<=10000&&depth<=24,"PAYLOAD_TOO_COMPLEX",413);
  if(v&&typeof v==="object"){
   const keys=Object.keys(v);
   requireThat(keys.length<=1000,"PAYLOAD_TOO_COMPLEX",413);
   for(const k of keys){requireThat(!["__proto__","constructor","prototype"].includes(k),"INVALID_INPUT",400);stack.push([(v as Record<string,unknown>)[k],depth+1]);}
  }
 }
}
export const credentialFingerprint=(token:string)=>createHash("sha256").update(token).digest("hex");
