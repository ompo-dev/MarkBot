import { openDb, all } from "../packages/db";
import { Market, type Actor } from "../packages/campaigns/market";
import { ConnectionService } from "../services/whatsapp-connector/connection-service";
import { DestinationStore } from "../services/whatsapp-connector/destinations";
import { SelfChat } from "../services/whatsapp-connector/self-chat";
import type { RichKind } from "../services/whatsapp-connector/rich";

// Local, explicitly requested test only. Stop the API before running to avoid
// two sockets using the same saved WhatsApp session. Never log session secrets.
if(process.env.MARKBOT_SELF_TEST_AUTHORIZED!=="YES" || process.env.MARKBOT_CONNECTOR_LAB!=="true") throw new Error("EXPLICIT_LAB_AUTHORIZATION_REQUIRED");
const db=await openDb();
const connector=new ConnectionService(undefined,undefined,undefined,new DestinationStore(db));
const self=new SelfChat(new Market(db),connector);
try{
 const rows=await all(db,"SELECT u.id,u.name,u.role FROM users u JOIN self_chat_consent c ON c.admin_id=u.id WHERE u.role='ADMIN' AND u.active=true AND c.enabled=true");
 if(rows.length!==1)throw new Error("EXACTLY_ONE_CONSENTED_ACCOUNT_REQUIRED");
 const actor=rows[0] as Actor;
 if(!await connector.hasSaved(actor))throw new Error("NO_SAVED_SESSION");
 await connector.start(actor,{consent:true,resume:true});
 for(let i=0;i<40;i++){
  const status=connector.status(actor);
  if(status.status==="CONNECTED")break;
  if(status.status==="FAILED"||status.status==="DISCONNECTED")throw new Error(status.error??status.status);
  await Bun.sleep(500);
 }
 if(!(await self.status(actor)).enabled)throw new Error("SELF_CHAT_NOT_CONNECTED_OR_CONSENT_CHANGED");
 console.log("Self-chat connected; consent verified.");
 for(const kind of ["BUTTONS"] as RichKind[]){
  try{
   const r=await self.richTest(actor,kind,"NATIVE");
   console.log(kind+": "+(r.submitted?"SUBMITTED":"NOT_SUBMITTED"));
  }catch(e){console.log(kind+": FAILED "+(e instanceof Error?e.message:"unknown"));process.exitCode=1;}
  await Bun.sleep(1500);
 }
}finally{await connector.close();await db.close();}
