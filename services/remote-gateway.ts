import {createRemoteJWKSet,jwtVerify,type JWTVerifyGetKey} from "jose";
import {remoteProof} from "./remote-view";
type Configuration={issuer:string;audience:string;subject:string;host:string;login:string;adminId:string;proxySecret:string;jwksUrl:string};
const allowed=/^\/v1\/(?:remote\/preview|dashboard\/capabilities|owner\/overview|owner\/campaigns\/[a-f0-9-]{36}\/trace|dashboard\/creative-media\/(?:campaign|proposal)\/[a-f0-9-]{36}\/[a-f0-9]{64}|admin\/overview|admin\/destinations\/[a-f0-9-]{36}\/dashboard|advertiser\/overview)$/;
// Only a trusted OIDC issuer and a pinned subject can mint this short-lived
// proof. No client identity, proxy or proof headers are ever forwarded.
export class RemoteGateway {
 private readonly keys:JWTVerifyGetKey;
 constructor(private readonly config:Configuration,keys?:JWTVerifyGetKey,private readonly transport:typeof fetch=fetch,private readonly now=()=>Date.now()){
  for(const value of [config.issuer,config.jwksUrl]){
   const u=new URL(value);
   if(u.protocol!=="https:"||u.username||u.password||u.hash||u.search)throw Error("OIDC_HTTPS_REQUIRED");
  }
  if(!config.audience||!config.subject||!config.login||!/^[a-f0-9-]{36}$/.test(config.adminId)||!/^[a-f0-9]{64}$/.test(config.proxySecret)||!/^[a-z0-9.-]+(?::\d{1,5})?$/.test(config.host))throw Error("GATEWAY_CONFIGURATION_INVALID");
  this.keys=keys??createRemoteJWKSet(new URL(config.jwksUrl),{timeoutDuration:5000,cooldownDuration:30000,cacheMaxAge:300000});
 }
 async handle(request:Request){
  const deny=(status:number)=>Response.json({error:status===403?"REMOTE_VIEW_FORBIDDEN":"GATEWAY_UPSTREAM_UNAVAILABLE"},{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
  const url=new URL(request.url),target=url.pathname+url.search;
  if(request.method!=="GET"||target.length>4096||!allowed.test(url.pathname)||request.headers.get("host")!==this.config.host||request.headers.get("sec-fetch-site")==="cross-site"||request.headers.get("origin")&&request.headers.get("origin")!=="https://"+this.config.host)return deny(403);
  const token=request.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9._-]{20,8192})$/)?.[1];
  if(!token)return deny(403);
  let at:string;
  try{
   const now=this.now();
   const {payload}=await jwtVerify(token,this.keys,{issuer:this.config.issuer,audience:this.config.audience,subject:this.config.subject,algorithms:["RS256"],typ:"at+jwt",requiredClaims:["sub","exp","iat","auth_time","amr"],maxTokenAge:"5 minutes",clockTolerance:5,currentDate:new Date(now)});
   const auth=payload.auth_time;
   if(typeof auth!=="number"||!Number.isSafeInteger(auth)||auth*1000>now+5000||now-auth*1000>300000||!Array.isArray(payload.amr)||!payload.amr.includes("mfa"))return deny(403);
   at=String(auth*1000);
  }catch{return deny(403);}
  try{
   const c=this.config;
   const headers=new Headers({host:c.host,"x-markbot-local-proxy":"1","tailscale-user-login":c.login,"x-markbot-remote-mfa-at":at,"x-markbot-remote-proof":remoteProof(c.proxySecret,c.host,c.login,c.adminId,at,"GET",target)});
   const res=await this.transport("http://127.0.0.1:3000"+target,{method:"GET",headers,redirect:"manual",signal:AbortSignal.timeout(10000)});
   if(res.status>=300&&res.status<400)return deny(502);
   return new Response(res.body,{status:res.status,headers:{"Content-Type":res.headers.get("content-type")??"application/octet-stream","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"}});
  }catch{return deny(502);}
 }
}
