import QRCode from "qrcode";
import {all,one} from "../../packages/db";
import {DomainError,requireThat,time} from "../../packages/domain";
import {brl} from "../../packages/pricing";
import {AbacateSandbox} from "../../packages/billing/abacate";
import type {Actor,Market} from "../../packages/campaigns/market";
import type {ConnectionService} from "./connection-service";
import {nativeCopy} from "./rich";
export async function inventoryAvailability(m:Market){
 const row=await one(m.db,"SELECT count(*)::int AS total, (count(*) FILTER (WHERE state='ACTIVE' AND verified_at IS NOT NULL AND authorized_at IS NOT NULL))::int AS ready FROM destinations WHERE mode='SIMULATED'");
 const total=Number(row?.total??0),ready=Number(row?.ready??0);
 return {ready,total,message:!total?"Nenhum grupo cadastrado para anúncios.":!ready?"Nenhum grupo autorizado e verificado para anúncios.":"Nenhum grupo atende às condições deste anúncio."};
}
export class AiCheckout{
 constructor(private m:Market,private c:ConnectionService,private provider=new AbacateSandbox(m)){}
 configured(){return this.provider.configured()}
 private async allowed(a:Actor,i:string){return (typeof this.c.hasConnectedIdentity==="function"?this.c.hasConnectedIdentity(a,i):this.c.selfIdentity(a)===i)&&(!this.c.officialConversationChannel||await this.c.conversationReady(a,i))&&!!await one(this.m.db,"SELECT 1 FROM self_chat_consent s JOIN users u ON u.id=s.admin_id WHERE s.admin_id=$1 AND s.identity_hash=$2 AND s.enabled AND u.active AND u.role='ADMIN'",[a.id,i])}
 async deliver(a:Actor,i:string,cid:string,resend=false){
  this.m.dev();requireThat(await this.allowed(a,i),"AI_CONSENT_REVOKED");
  const row=await one(this.m.db,"SELECT x.*,c.title,c.geo,c.scheduled_at,c.advertiser_id,c.mode,c.status,EXISTS(SELECT 1 FROM outbox o JOIN creatives v ON v.id=o.id WHERE v.campaign_id=c.id AND o.kind='WEB_CAMPAIGN_PREVIEW') AS web_checkout FROM ai_checkout_intents x JOIN campaigns c ON c.id=x.campaign_id JOIN ai_advertiser_profiles p ON p.advertiser_id=c.advertiser_id AND p.admin_id=x.admin_id WHERE x.campaign_id=$1 AND x.admin_id=$2 AND x.identity_hash=$3",[cid,a.id,i]);
  requireThat(row&&row.mode==="SIMULATED","CHECKOUT_NOT_AUTHORIZED");
  const actor:Actor={id:row.advertiser_id,name:"Anunciante",role:"ADVERTISER"};
  let payment=await one(this.m.db,"SELECT * FROM payments WHERE campaign_id=$1",[cid]);
  if(payment?.status==="PAID")return "Pagamento confirmado.";
  if(time(row.scheduled_at)<=this.m.now())return "A data e o horário da campanha já passaram. Nenhum novo Pix será gerado.";
  if(payment&&(payment.status==="EXPIRED"||time(payment.expires_at)<=this.m.now()))return "O Pix expirou. Não pague esse código.";
  if(["EXPIRED","CANCELLED"].includes(row.status)||payment&&payment.status!=="PENDING")return "Esta campanha não possui cobrança ativa.";
  if(!payment&&time(row.scheduled_at)<=this.m.now()+12*3600000)return "O horário exige pelo menos 12h de antecedência.";
  if(!payment&&!row.upfront&&row.status==="NO_INVENTORY"&&resend&&row.state==="WAITING"){
   const upgraded=await this.m.db.query("UPDATE ai_checkout_intents SET upfront=true WHERE campaign_id=$1 AND state='WAITING' AND NOT upfront RETURNING campaign_id",[cid]);
   if(upgraded.rows.length)row.upfront=true;
  }
  if(!payment&&!row.upfront&&row.status==="NO_INVENTORY")return (await inventoryAvailability(this.m)).message+" Nenhuma cobrança gerada.";
  if(!row.upfront&&!this.configured()&&row.state!=="SENT")return "Pix de teste ainda não configurado. Nenhuma cobrança foi gerada.";
  const replay=row.state==="SENT"&&resend&&!!payment;
  if(!payment){
   let quote;if(!row.upfront){try{quote=await this.m.getQuote(actor,cid)}catch(e){if(e instanceof DomainError&&["NO_ACTIVE_HOLDS","COVERAGE_BELOW_MINIMUM","INVALID_STATE"].includes(e.code))return "Aguardando aprovação dos espaços e cobertura mínima. Nenhuma cobrança gerada.";throw e}
   requireThat(quote.priceCents<=row.max_cents,"BUDGET_EXCEEDED");}
   requireThat(await this.allowed(a,i),"AI_CONSENT_REVOKED");
   const lock=await this.m.db.query("UPDATE ai_checkout_intents SET state='CLAIMED' WHERE campaign_id=$1 AND state='WAITING' RETURNING campaign_id",[cid]);if(!lock.rows.length)return "Cobrança em processamento. Consulte status.";
   try{const p=row.upfront?await this.m.checkoutUpfront(actor,cid,row.max_cents,row.web_checkout||!this.configured()):await this.m.checkout(actor,cid,quote!.hash);payment=await one(this.m.db,"SELECT * FROM payments WHERE id=$1",[p.id]);}catch(e){await this.m.db.query("UPDATE ai_checkout_intents SET state='UNCERTAIN' WHERE campaign_id=$1",[cid]);throw e}
  }else if(row.state==="SENT"&&!replay)return "O Pix de teste já foi enviado nesta conversa. Consulte status para acompanhar.";
  else if(row.state==="UNCERTAIN")return "Cobrança ou entrega incerta. Requer reconciliação pelo operador.";
  else if(row.state==="WAITING"){
   const lock=await this.m.db.query("UPDATE ai_checkout_intents SET state='CLAIMED' WHERE campaign_id=$1 AND state='WAITING' RETURNING campaign_id",[cid]);if(!lock.rows.length)return "Cobrança em processamento.";
  }else if(!replay)return "Cobrança em processamento ou pendente de reconciliação.";
  try{
   requireThat(payment?.status==="PENDING"&&payment.amount_cents<=row.max_cents&&time(payment.expires_at)>this.m.now(),"PAYMENT_NOT_AVAILABLE");
   const stored=replay?await one(this.m.db,"SELECT payload FROM payment_provider_charges WHERE payment_id=$1 AND state='CREATED'",[payment.id]):null;
   const local=payment.upfront&&payment.local_demo;
   const pix=local?{devMode:true,amount:payment.amount_cents,brCode:"MARKBOT-TESTE-NAO-PAGAVEL:"+payment.id,expiresAt:new Date(payment.expires_at).toISOString()}:replay?stored?.payload:await this.provider.createForAdvertiser(actor,payment.id);
   requireThat(pix?.devMode===true&&pix.amount===payment.amount_cents&&pix.brCode&&pix.expiresAt,"PROVIDER_MISMATCH");
   if(time(pix.expiresAt)<=this.m.now())return "O Pix expirou. Não pague esse código.";
   const places=await all(this.m.db,"SELECT d.name,p.members,p.gross_cents FROM proposals p JOIN destinations d ON d.id=p.destination_id WHERE p.campaign_id=$1 AND p.status='PAYMENT_LOCK' ORDER BY d.name",[cid]);
   const creative=await this.m.preview(actor,cid);
   const summary=[local?"MarkBot · SIMULAÇÃO LOCAL — QR não pagável em banco":"MarkBot · Pix de teste — não pague com dinheiro real","Pedido: "+row.title,"Formato: "+(creative.preview.presentation??"TEXT"),Object.keys(row.geo??{}).length?"Local: "+Object.values(row.geo).join(" / "):"","Publicação: "+new Date(row.scheduled_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}),...(!row.upfront?["Grupos: "+places.length,"Alcance potencial (soma dos membros): "+places.reduce((n,p)=>n+p.members,0)]:["Distribuição após pagamento; saldo não utilizado sujeito a devolução."]),"Total: "+brl(payment.amount_cents),"Validade: "+new Date(pix.expiresAt).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})].filter(Boolean).join("\n");
   const image=await QRCode.toBuffer(pix.brCode,{width:480,margin:4});
   requireThat(await this.allowed(a,i),"AI_CONSENT_REVOKED");
   const label=local?"Copiar código":"Copiar Pix";
   // iOS self-chat can silently discard interactive image headers even when relay succeeds.
   // Send an ordinary image, then the copy action without an image header.
   await this.c.sendSelf(a,i,{image,mimetype:"image/png",caption:summary.slice(0,1000)});
   requireThat(await this.allowed(a,i),"AI_CONSENT_REVOKED");
   await this.c.sendSelf(a,i,"MarkBot · "+(local?"Código de simulação (não pagável)":"Pix copia e cola (SANDBOX)")+"\n"+pix.brCode);
   if(typeof this.c.sendRichSelf==="function"){try{requireThat(await this.allowed(a,i),"AI_CONSENT_REVOKED");await this.c.sendRichSelf(a,i,nativeCopy(local?"Código de teste · não pagável":"Pix copia e cola · teste",pix.brCode,label));}catch{/* Plain code already delivered. */}}
   await this.m.db.query("UPDATE ai_checkout_intents SET state='SENT' WHERE campaign_id=$1",[cid]);
   return local?"QR e código de simulação "+(replay?"reenviados.":"enviados.")+" Não pagáveis em banco.":replay?"Pix de teste reenviado.":"Pix de teste enviado. Aguardando confirmação do provedor.";
  }catch(e){if(!replay)await this.m.db.query("UPDATE ai_checkout_intents SET state='UNCERTAIN' WHERE campaign_id=$1",[cid]);throw e}
 }
 async simulate(a:Actor,i:string,cid:string){
  this.m.dev();requireThat(await this.allowed(a,i),"AI_CONSENT_REVOKED");
  const p=await one(this.m.db,"SELECT p.* FROM payments p JOIN ai_checkout_intents x ON x.campaign_id=p.campaign_id WHERE p.campaign_id=$1 AND x.admin_id=$2 AND x.identity_hash=$3 AND x.state='SENT' AND p.upfront AND p.local_demo",[cid,a.id,i]);
  requireThat(p&&p.status==="PENDING"&&time(p.expires_at)>this.m.now(),"PAYMENT_NOT_AVAILABLE");
  const r=await this.m.payment({id:"system:local-demo",name:"Simulador local",role:"OPERATOR"},p.provider_ref,p.amount_cents,"demo:"+p.id,"LOCAL",true);
  return r.status==="PAID"?"Pagamento simulado confirmado. Distribuição em andamento.":"Simulação encerrada; devolução pendente.";
 }
 async flush(){
  for(const a of this.c.connectedAdmins()){
   const consents=await all(this.m.db,"SELECT identity_hash FROM self_chat_consent WHERE admin_id=$1 AND enabled=true",[a.id]);
   for(const consent of consents){const i=consent.identity_hash;if(!await this.allowed(a,i))continue;
   const waiting=await all(this.m.db,"SELECT x.campaign_id,c.advertiser_id FROM ai_checkout_intents x JOIN campaigns c ON c.id=x.campaign_id WHERE x.admin_id=$1 AND x.identity_hash=$2 AND x.state='WAITING' AND NOT x.upfront AND c.status='NO_INVENTORY' AND c.scheduled_at>$3 ORDER BY x.created_at LIMIT 5",[a.id,i,new Date(this.m.now()+12*3600000).toISOString()]);
   for(const r of waiting)try{if(!await this.allowed(a,i))break;const m=await this.m.match({id:r.advertiser_id,role:"ADVERTISER",name:"Anunciante"},r.campaign_id);if(m.offers)await this.c.sendSelf(a,i,"MarkBot · Encontramos "+m.offers+" espaço(s). Aguardando aprovação.");}catch{}
   const rows=await all(this.m.db,"SELECT x.campaign_id FROM ai_checkout_intents x JOIN campaigns c ON c.id=x.campaign_id WHERE x.admin_id=$1 AND x.identity_hash=$2 AND x.state='WAITING' AND ((x.upfront AND c.status IN ('CREATIVE_APPROVED','NO_INVENTORY','WAIT_PAYMENT')) OR (NOT x.upfront AND c.status IN ('WAIT_ADMIN','QUOTE_READY'))) ORDER BY x.created_at LIMIT 5",[a.id,i]);
   for(const row of rows)try{await this.deliver(a,i,row.campaign_id)}catch{}
   }
  }
 }
}
