import {expect,test} from "bun:test";
import {productionSecurityErrors,assertProductionSecurity} from "../services/deployment-security";
const valid={MARKBOT_MODE:"production",MARKBOT_LOCAL_QR:"false",MARKBOT_DB_MANAGED_SCHEMA:"true",DATABASE_URL:"postgresql://runtime:fixture@postgres/db",READ_DATABASE_URL:"postgresql://readonly:fixture@replica/db",REDIS_URL:"redis://:fixture@redis:6379",MARKBOT_MEDIA_STRICT:"true",MARKBOT_ANTIVIRUS_REQUIRED:"true",MARKBOT_CLAMD_SOCKET:"/run/scanner/clamd.sock"};
test("production configuration fails closed when mandatory controls are absent",()=>{
 expect(productionSecurityErrors({MARKBOT_MODE:"development"})).toEqual([]);
 expect(productionSecurityErrors(valid)).toEqual([]);
 expect(()=>assertProductionSecurity({MARKBOT_MODE:"production"})).toThrow("PRODUCTION_SECURITY_CONFIGURATION");
 const invalid=[
  [{MARKBOT_LOCAL_QR:"true"},"LOCAL_ONBOARDING_ENABLED"],
  [{MARKBOT_DB_MANAGED_SCHEMA:"false"},"UNMANAGED_SCHEMA"],
  [{DATABASE_URL:""},"DATABASE_ENDPOINTS_REQUIRED"],
  [{REDIS_URL:""},"REDIS_REQUIRED"],
  [{REDIS_URL:"redis://redis:6379"},"REDIS_AUTH_REQUIRED"],
  [{REDIS_URL:"invalid"},"REDIS_ENDPOINT_INVALID"],
  [{MARKBOT_MEDIA_STRICT:"false"},"MEDIA_SCREENING_REQUIRED"],
  [{MARKBOT_ANTIVIRUS_REQUIRED:"false"},"MEDIA_ANTIVIRUS_REQUIRED"],
  [{MARKBOT_CLAMD_SOCKET:""},"MEDIA_ANTIVIRUS_REQUIRED"],
  [{MARKBOT_ALLOW_QUERY_WEBHOOK_SECRET:"true"},"QUERY_SECRETS_ENABLED"],
  [{MARKBOT_CONNECTOR_LAB:"true"},"CONNECTOR_LAB_ENABLED"],
  [{MARKBOT_REMOTE_HOST:"fixture.invalid"},"REMOTE_GATEWAY_CONFIGURATION_INVALID"]
 ] as const;
 for(const [override,error] of invalid)expect(productionSecurityErrors({...valid,...override})).toContain(error);
});
