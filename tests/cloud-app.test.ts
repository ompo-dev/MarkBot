import {test,expect} from "bun:test";
import {cloudConfiguration,cloudHandle} from "../services/cloud-app";
test("cloud adapter refuses incomplete and unsafe configuration",()=>{
 const safe={MARKBOT_MODE:"cloud-sandbox",MARKBOT_DB_MANAGED_SCHEMA:"true",DATABASE_URL:"postgresql://fixture.invalid/db",MARKBOT_DB_CA_PEM:"fixture-ca",REDIS_URL:"rediss://fixture.invalid"};
 expect(cloudConfiguration(safe)).toBe(true);
 for(const key of ["DATABASE_URL","MARKBOT_DB_CA_PEM","REDIS_URL","MARKBOT_DB_MANAGED_SCHEMA","MARKBOT_MODE"])expect(cloudConfiguration({...safe,[key]:undefined})).toBe(false);
 expect(cloudConfiguration({...safe,MARKBOT_CONNECTOR_LAB:"true"})).toBe(false);
 expect(cloudConfiguration({...safe,MARKBOT_LOCAL_QR:"true"})).toBe(false);
});
test("cloud adapter rejects local and persistent operations without touching infrastructure",async()=>{
 for(const [path,method,status] of [["/v1/local/session","POST",403],["/webhooks/whatsapp-dm","POST",403],["/v1/connector/whatsapp/link","POST",503],["/v1/media","POST",503],["/not-found","GET",404]] as const){
  expect((await cloudHandle(new Request("https://markbot.example.invalid"+path,{method}))).status).toBe(status);
 }
});
test("anonymous WhatsApp availability does not require a session or reveal private accounts",async()=>{
 const response=await cloudHandle(new Request("https://markbot.example.invalid/v1/connector/whatsapp"));
 expect(response.status).toBe(200);
 expect(response.headers.get("Cache-Control")).toBe("no-store");
 expect(await response.json()).toEqual({status:"IDLE",enabled:false,connections:[],qrAvailable:false,code:null,saved:false,reason:"PERSISTENT_CONNECTOR_REQUIRED"});
});
