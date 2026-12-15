import {RemoteGateway} from "../services/remote-gateway";
const e=process.env;
const gateway=new RemoteGateway({issuer:e.MARKBOT_OIDC_ISSUER??"",audience:e.MARKBOT_OIDC_AUDIENCE??"",subject:e.MARKBOT_OIDC_SUBJECT??"",jwksUrl:e.MARKBOT_OIDC_JWKS_URL??"",host:e.MARKBOT_REMOTE_HOST??"",login:e.MARKBOT_REMOTE_VIEWER??"",adminId:e.MARKBOT_REMOTE_ADMIN_ID??"",proxySecret:e.MARKBOT_REMOTE_PROXY_SECRET??""});
const port=Number(e.MARKBOT_GATEWAY_PORT??38080);
if(!Number.isInteger(port)||port<1024||port>65535||port===3000)throw Error("INVALID_GATEWAY_PORT");
Bun.serve({hostname:"127.0.0.1",port,maxRequestBodySize:1024,idleTimeout:15,fetch:r=>gateway.handle(r)});
console.log("OIDC read-only gateway listening on loopback; external IdP/border integration required.");
