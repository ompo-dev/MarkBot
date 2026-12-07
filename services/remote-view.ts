// This is a separate read-only view, not a login to the administrator account.
export function canViewRemote(headers:Headers,config:{host?:string;login?:string;adminId?:string}):boolean{
 if(!config.host||!config.login||!config.adminId)return false;
 if(headers.get('host')!==config.host||headers.get('x-markbot-local-proxy')!=='1')return false;
 if(headers.get('tailscale-user-login')!==config.login)return false;
 const origin=headers.get('origin');
 return (!origin||origin===`https://${config.host}`)&&headers.get('sec-fetch-site')!=='cross-site';
}
