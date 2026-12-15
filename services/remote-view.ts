// This is a separate read-only view, not a login to the administrator account.
import {secureEqual} from "./request-security";
import {createHmac} from "node:crypto";
export function remoteProof(secret:string,host:string,login:string,adminId:string,at:string,method="GET",target="/v1/remote/preview"){
 return createHmac("sha256",secret).update(JSON.stringify(["markbot-remote-v3",host,login,adminId,at,"mfa",method,target])).digest("hex");
}
export function canViewRemote(headers:Headers,config:{host?:string;login?:string;adminId?:string;proxySecret?:string},now=Date.now(),method="GET",target="/v1/remote/preview"):boolean{
 if(!config.host||!config.login||!config.adminId||!config.proxySecret||config.proxySecret.length<32)return false;
 const at=headers.get("x-markbot-remote-mfa-at")??"";
 if(!/^\d{13}$/.test(at)||Number(at)>now+5000||now-Number(at)>300000)return false;
 if(method!=="GET"||!secureEqual(headers.get("x-markbot-remote-proof")??"",remoteProof(config.proxySecret,config.host,config.login,config.adminId,at,method,target)))return false;
 if(headers.get('host')!==config.host||headers.get('x-markbot-local-proxy')!=='1')return false;
 if(headers.get('tailscale-user-login')!==config.login)return false;
 const origin=headers.get('origin');
 return (!origin||origin===`https://${config.host}`)&&headers.get('sec-fetch-site')!=='cross-site';
}
