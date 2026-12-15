import {test,expect} from "bun:test";
import {generateKeyPair,exportJWK,createLocalJWKSet,SignJWT} from "jose";
import {RemoteGateway} from "../services/remote-gateway";
import {canViewRemote} from "../services/remote-view";
const config={issuer:"https://idp.example.invalid",jwksUrl:"https://idp.example.invalid/jwks",audience:"markbot-gateway",subject:"owner-subject",host:"markbot.example.invalid",login:"owner@example.invalid",adminId:"11111111-1111-4111-8111-111111111111",proxySecret:"a".repeat(64)};
test("OIDC gateway validates signed MFA, pins subject and audience, binds proof to exact read target",async()=>{
 const now=Date.now(),sec=Math.floor(now/1000),pair=await generateKeyPair("RS256",{extractable:true});
 const key=await exportJWK(pair.publicKey);key.kid="fixture";key.alg="RS256";
 let calls=0;
 const transport=(async(input:any,init:any)=>{
  calls++;const h=new Headers(init.headers),u=new URL(input);
  expect(h.has("authorization")).toBe(false);expect(h.has("cookie")).toBe(false);
  expect(h.get("tailscale-user-login")).toBe(config.login);
  expect(canViewRemote(h,config,now,"GET",u.pathname+u.search)).toBe(true);
  expect(canViewRemote(h,config,now,"GET",u.pathname+"?changed=1")).toBe(false);
  return Response.json({ok:true},{headers:{"Set-Cookie":"should-not-forward"}});
 }) as typeof fetch;
 const gateway=new RemoteGateway(config,createLocalJWKSet({keys:[key]}),transport,()=>now);
 const token=async(overrides:Record<string,unknown>={},signer=pair.privateKey)=>new SignJWT({auth_time:sec,amr:["pwd","mfa"],iss:config.issuer,aud:config.audience,sub:config.subject,iat:sec,exp:sec+120,...overrides}).setProtectedHeader({alg:"RS256",kid:"fixture",typ:"at+jwt"}).sign(signer);
 const request=(jwt:string,path="/v1/admin/overview?limit=10",method="GET",headers:Record<string,string>={})=>new Request("https://"+config.host+path,{method,headers:{host:config.host,authorization:"Bearer "+jwt,"x-markbot-remote-proof":"forged","tailscale-user-login":"forged",cookie:"fake",...headers}});
 const good=await token(),res=await gateway.handle(request(good));
 expect(res.status).toBe(200);expect(res.headers.has("set-cookie")).toBe(false);
 for(const bad of [{amr:["pwd"]},{auth_time:sec-301},{sub:"other"},{aud:"other"},{iss:"https://other.invalid"},{exp:sec-30},{auth_time:sec+60}]){
  expect((await gateway.handle(request(await token(bad)))).status).toBe(403);
 }
 const attacker=await generateKeyPair("RS256");
 expect((await gateway.handle(request(await token({},attacker.privateKey)))).status).toBe(403);
 expect((await gateway.handle(request(good,"/v1/local/bootstrap"))).status).toBe(403);
 expect((await gateway.handle(request(good,"/v1/admin/overview","POST"))).status).toBe(403);
 expect((await gateway.handle(request(good,undefined,"GET",{"sec-fetch-site":"cross-site"}))).status).toBe(403);
 expect((await gateway.handle(request(good,undefined,"GET",{host:"evil.invalid"}))).status).toBe(403);
 expect(calls).toBe(1);
});
