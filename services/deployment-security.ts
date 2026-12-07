type Env=Record<string,string|undefined>;
// A production profile is deliberately opt-in. Configuration checks cannot
// attest to an external WAF, identity provider, or completed security audit.
export function productionSecurityErrors(env:Env){
 if(env.MARKBOT_MODE!=="production")return [];
 const errors:string[]=[];
 if(env.MARKBOT_LOCAL_QR==="true")errors.push("LOCAL_ONBOARDING_ENABLED");
 if(env.MARKBOT_DB_MANAGED_SCHEMA!=="true")errors.push("UNMANAGED_SCHEMA");
 if(!env.DATABASE_URL||!env.READ_DATABASE_URL)errors.push("DATABASE_ENDPOINTS_REQUIRED");
 if(!env.REDIS_URL)errors.push("REDIS_REQUIRED");
 else try{const redis=new URL(env.REDIS_URL);if(!redis.password||!["redis:","rediss:"].includes(redis.protocol))errors.push("REDIS_AUTH_REQUIRED");}catch{errors.push("REDIS_ENDPOINT_INVALID");}
 if(env.MARKBOT_MEDIA_STRICT!=="true")errors.push("MEDIA_SCREENING_REQUIRED");
 if(env.MARKBOT_ANTIVIRUS_REQUIRED!=="true"||!env.MARKBOT_CLAMD_SOCKET?.startsWith("/"))errors.push("MEDIA_ANTIVIRUS_REQUIRED");
 if(env.MARKBOT_ALLOW_QUERY_WEBHOOK_SECRET==="true")errors.push("QUERY_SECRETS_ENABLED");
 if(env.MARKBOT_CONNECTOR_LAB==="true")errors.push("CONNECTOR_LAB_ENABLED");
 const remote=[env.MARKBOT_REMOTE_HOST,env.MARKBOT_REMOTE_VIEWER,env.MARKBOT_REMOTE_ADMIN_ID,env.MARKBOT_REMOTE_PROXY_SECRET];
 if(remote.some(Boolean)&&(!remote.every(Boolean)||!(/^[a-f0-9]{64}$/.test(env.MARKBOT_REMOTE_PROXY_SECRET??""))))errors.push("REMOTE_GATEWAY_CONFIGURATION_INVALID");
 return errors;
}
export function assertProductionSecurity(env:Env){
 const errors=productionSecurityErrors(env);
 if(errors.length)throw Error("PRODUCTION_SECURITY_CONFIGURATION:"+errors.join(","));
}
