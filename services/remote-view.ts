// This is a separate read-only view, not a login to the administrator account.
import {secureEqual} from "./request-security";
export function canViewRemote(headers:Headers,config:{host?:string;login?:string;adminId?:string;proxySecret?:string}):boolean{
 if(!config.host||!config.login||!config.adminId||!config.proxySecret||config.proxySecret.length<32)return false;
 if(!secureEqual(headers.get("x-markbot-remote-proof")??"",config.proxySecret))return false;
 if(headers.get('host')!==config.host||headers.get('x-markbot-local-proxy')!=='1')return false;
 if(headers.get('tailscale-user-login')!==config.login)return false;
 const origin=headers.get('origin');
 return (!origin||origin===`https://${config.host}`)&&headers.get('sec-fetch-site')!=='cross-site';
}
