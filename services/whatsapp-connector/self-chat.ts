import {all,one} from "../../packages/db";
import {requireThat,DomainError,id,hash} from "../../packages/domain";
import type {Actor,Market} from "../../packages/campaigns/market";
import type {ConnectionService} from "./connection-service";
import {readOwnedMedia} from "../../packages/campaigns/media";
import {nativeButtons,type RichKind,type RichVariant} from "./rich";
import {SelfAssistant} from "./ai-assistant";
import {WebCampaigns} from "./web-campaigns";
export class SelfChat {
 private assistant:SelfAssistant;
 readonly webCampaigns:WebCampaigns;
 constructor(private market:Market,private connector:ConnectionService){
  this.webCampaigns=new WebCampaigns(market,connector);
  const assistant=this.assistant=new SelfAssistant(market,connector);
  connector.onSelfAI=(a,i,e,t,q)=>assistant.receive(a,i,e,t,q);
  connector.onSelfMedia=(a,i,e,k,load)=>assistant.receiveMedia(a,i,e,k,load);
  connector.onSelfMediaBatch=(a,i,items)=>assistant.receiveMediaBatch(a,i,items);
  connector.onSelfCommand=async(a,identity,eventId,command)=>this.receive(a,identity,eventId,command);
  connector.onSelfReaction=async(a,i,event,target,reaction)=>{await assistant.react(a,i,event,target,reaction);await this.react(a,i,event,target,reaction)};
  connector.onSelfReceipt=async(a,i,target,status)=>this.receipt(a,i,target,status);
 }
 private async enabled(a:Actor,identity:string){return !!await one(this.market.db,"SELECT c.admin_id FROM self_chat_consent c JOIN users u ON u.id=c.admin_id WHERE c.admin_id=$1 AND c.identity_hash=$2 AND c.enabled=true AND u.active=true AND u.role='ADMIN'",[a.id,identity])}
 async officialAccess(a:Actor,identity:string){
  if(!await this.connector.conversationReady(a,identity))return "NOT_READY" as const;
  if(!await one(this.market.db,"SELECT id FROM users WHERE id=$1 AND active=true AND role='ADMIN'",[a.id]))return "INACTIVE" as const;
  if(await this.enabled(a,identity))return "READY" as const;
  // A PN/LID change on the same verified socket must not discard consent.
  // Never override an explicit disabled record, even on another alias.
  if(typeof this.connector.verifiedConsentAliases==="function"){
   const aliases=await this.connector.verifiedConsentAliases(a,identity);
   if(aliases.length)await this.market.db.tx(async q=>{
    const rows=await all(q,"SELECT identity_hash,enabled FROM self_chat_consent WHERE admin_id=$1 AND identity_hash=ANY($2::text[]) FOR UPDATE",[a.id,[identity,...aliases]]);
    if(rows.some(r=>r.identity_hash===identity)||!rows.length||rows.some(r=>!r.enabled))return;
    await q.query("INSERT INTO self_chat_consent(admin_id,identity_hash,enabled) VALUES($1,$2,true) ON CONFLICT(admin_id,identity_hash) DO NOTHING",[a.id,identity]);
   });
  }
  return await this.enabled(a,identity)?"READY" as const:"CONSENT" as const;
 }
 async receiveOfficial(a:Actor,identity:string,eventId:string,text:string,quoted?:string){
  if(!await this.enabled(a,identity)||!await this.connector.conversationReady(a,identity))return false;
  const decision=/^(?:quero |pode )?(aprovar|recusar|alterar|aprovo|recuso|pedir altera[cç][oõ]es)[.!]?$/i.exec(text.trim());
  if(quoted&&decision){
   const row=await one(this.market.db,"SELECT o.proposal_id FROM self_chat_receipts r JOIN outbox o ON o.id=r.event_id WHERE r.admin_id=$1 AND r.identity_hash=$2 AND r.direction='OUT' AND r.state='SENT' AND r.transport_id=$3",[a.id,identity,quoted]);
   if(row?.proposal_id){const action=/^aprov/i.test(decision[1])?"APROVAR":/^recus/i.test(decision[1])?"RECUSAR":"ALTERAR";await this.receive(a,identity,eventId,"MARKBOT "+action+" "+row.proposal_id);return true;}
  }
  if(/^MARKBOT\s+(AJUDA|APROVAR\s+[0-9a-f-]{36}|RECUSAR\s+[0-9a-f-]{36}|ALTERAR\s+[0-9a-f-]{36})$/i.test(text.trim()))await this.receive(a,identity,eventId,text);
  else await this.assistant.receive(a,identity,eventId,text,quoted);
  return true;
 }
 private async activeIdentity(a:Actor){
  const rows=await all(this.market.db,"SELECT identity_hash FROM self_chat_consent WHERE admin_id=$1 AND enabled=true ORDER BY updated_at DESC,identity_hash",[a.id]);
  for(const c of rows)if(typeof this.connector.hasConnectedIdentity==="function"?this.connector.hasConnectedIdentity(a,c.identity_hash):this.connector.selfIdentity(a)===c.identity_hash)return String(c.identity_hash);
  return this.connector.selfIdentity(a);
 }
 async status(a:Actor,connectionId?:string){this.market.role(a,"ADMIN");const identity=connectionId?this.connector.selfIdentity(a,connectionId):await this.activeIdentity(a);const c=identity?await one(this.market.db,"SELECT enabled,native_buttons FROM self_chat_consent WHERE admin_id=$1 AND identity_hash=$2",[a.id,identity]):null;return {name:this.connector.officialConversationChannel?"MarkBot":"Você mesmo",kind:"SELF_CHAT",connected:!!identity,enabled:!!c?.enabled,nativeButtons:!!c?.enabled&&!!c.native_buttons,mode:"LAB_ONLY"}}
 async setIdentityConsent(a:Actor,identity:string,enabled:boolean){this.market.role(a,"ADMIN");this.market.dev();requireThat(typeof this.connector.hasConnectedIdentity==="function"?this.connector.hasConnectedIdentity(a,identity):this.connector.selfIdentity(a)===identity,"NOT_CONNECTED");requireThat(await one(this.market.db,"SELECT id FROM users WHERE id=$1 AND active=true AND role='ADMIN'",[a.id]),"UNAUTHORIZED",403);await this.market.db.query("INSERT INTO self_chat_consent(admin_id,identity_hash,enabled) VALUES($1,$2,$3) ON CONFLICT(admin_id,identity_hash) DO UPDATE SET native_buttons=CASE WHEN excluded.enabled THEN self_chat_consent.native_buttons ELSE false END,enabled=excluded.enabled,updated_at=now()",[a.id,identity,enabled]);}
 async consent(a:Actor,enabled:boolean,connectionId?:string){const identity=this.connector.selfIdentity(a,connectionId);requireThat(identity,"NOT_CONNECTED");await this.setIdentityConsent(a,identity,enabled);return this.status(a,connectionId)}
 async richTest(a:Actor,kind:RichKind,variant:RichVariant="NATIVE"){this.market.role(a,"ADMIN");this.market.dev();const identity=await this.activeIdentity(a);requireThat(identity&&await this.enabled(a,identity),"SELF_CHAT_DISABLED");await this.connector.testRichSelf(a,identity,kind,variant);return {submitted:true,format:kind,variant,renderingVerified:false,mode:"LAB_ONLY"}}
 async nativeConsent(a:Actor,enabled:boolean){this.market.role(a,"ADMIN");this.market.dev();const identity=await this.activeIdentity(a);requireThat(identity&&await this.enabled(a,identity),"SELF_CHAT_DISABLED");await this.market.db.query("UPDATE self_chat_consent SET native_buttons=$3,updated_at=now() WHERE admin_id=$1 AND identity_hash=$2 AND enabled=true",[a.id,identity,enabled]);return this.status(a)}
 async test(a:Actor){this.market.role(a,"ADMIN");this.market.dev();const identity=await this.activeIdentity(a);requireThat(identity&&await this.enabled(a,identity),"SELF_CHAT_DISABLED");await this.connector.sendSelf(a,identity,"MarkBot · teste de conexão\nEsta é sua caixa de aprovações. As propostas sandbox chegarão aqui.\nDigite MARKBOT AJUDA para testar os comandos.");return {sent:true,mode:"LAB_ONLY"}}
 private async claim(a:Actor,identity:string,eventId:string,direction:"IN"|"OUT"){return (await this.market.db.query("INSERT INTO self_chat_receipts(admin_id,identity_hash,event_id,direction,state) VALUES($1,$2,$3,$4,'CLAIMED') ON CONFLICT DO NOTHING RETURNING event_id",[a.id,identity,eventId,direction])).rows.length>0}
 private async finish(a:Actor,identity:string,eventId:string,direction:"IN"|"OUT",state:string){await this.market.db.query("UPDATE self_chat_receipts SET state=$5 WHERE admin_id=$1 AND identity_hash=$2 AND event_id=$3 AND direction=$4",[a.id,identity,eventId,direction,state])}
 async react(a:Actor,identity:string,eventId:string,target:string,reaction:string){
  const action:Record<string,string>={"✅":"APROVAR","❌":"RECUSAR","✏️":"ALTERAR","✏":"ALTERAR"};
  if(!action[reaction]||!await this.enabled(a,identity))return;
  const row=await one(this.market.db,"SELECT o.proposal_id FROM self_chat_receipts r JOIN outbox o ON o.id=r.event_id WHERE r.admin_id=$1 AND r.identity_hash=$2 AND r.direction='OUT' AND r.state='SENT' AND r.transport_id=$3",[a.id,identity,target]);
  if(row?.proposal_id)await this.receive(a,identity,eventId,"MARKBOT "+action[reaction]+" "+row.proposal_id);
 }
 async receipt(a:Actor,identity:string,target:string,status:number){
  if(![2,3,4,5].includes(status))return;
  await this.market.db.query("UPDATE self_chat_receipts SET transport_status=GREATEST(COALESCE(transport_status,0),$4) WHERE admin_id=$1 AND identity_hash=$2 AND transport_id=$3 AND direction='OUT'",[a.id,identity,target,status]);
 }
 async metrics(a:Actor){
  this.market.role(a,"ADMIN");const identity=await this.activeIdentity(a);requireThat(identity,"NOT_CONNECTED");
  const rows=await all(this.market.db,"SELECT state,transport_status,count(*)::int AS total FROM self_chat_receipts WHERE admin_id=$1 AND identity_hash=$2 AND direction='OUT' GROUP BY state,transport_status",[a.id,identity]);
  const sum=(fn:(r:any)=>boolean)=>rows.filter(fn).reduce((n,r)=>n+r.total,0);
  return {attempted:sum(()=>true),accepted:sum(r=>r.state==="SENT"),uncertain:sum(r=>["UNCERTAIN","CLAIMED"].includes(r.state)),serverAck:sum(r=>r.transport_status>=2),deviceDelivered:sum(r=>r.transport_status>=3),readReported:sum(r=>r.transport_status>=4),scope:"SELF_CHAT_ONLY",groupImpressions:null};
 }
 async receive(a:Actor,identity:string,eventId:string,command:string){
  if(!await this.enabled(a,identity))return;
  const match=/^MARKBOT\s+(?:(AJUDA)|(APROVAR|RECUSAR|ALTERAR)\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))$/i.exec(command.trim());
  if(!match||!await this.claim(a,identity,eventId,"IN"))return;
  let reply:string;
  try{
   if(match[1])reply="Comandos de aprovação: MARKBOT APROVAR <id>, MARKBOT RECUSAR <id>, MARKBOT ALTERAR <id>. Use o ID da proposta recebida aqui.";
   else{
    const pid=match[3].toLowerCase(),action=match[2].toUpperCase();
    const sent=await one(this.market.db,"SELECT r.event_id FROM self_chat_receipts r JOIN outbox o ON o.id=r.event_id WHERE r.admin_id=$1 AND r.identity_hash=$2 AND r.direction='OUT' AND r.state='SENT' AND o.proposal_id=$3",[a.id,identity,pid]);
    requireThat(sent,"PROPOSAL_NOT_SENT_TO_SELF_CHAT");
    const result=await this.market.decide(a,pid,action==="APROVAR"?"APPROVE":action==="RECUSAR"?"REJECT":"CHANGE");
    reply="Proposta "+pid+" · "+result.status+(result.holdUntil?"\nReserva até "+result.holdUntil:"")+"\nAmbiente sandbox.";
   }
   await this.finish(a,identity,eventId,"IN","PROCESSED");
  }catch(e){reply="Não foi possível concluir: "+(e instanceof DomainError?e.code:"erro interno");await this.finish(a,identity,eventId,"IN","PROCESSED")}
  if(await this.enabled(a,identity))await this.connector.sendSelf(a,identity,"MarkBot · resposta\n"+reply);
 }
 async flush(){
  for(const a of this.connector.connectedAdmins()){
   const preferred=await this.activeIdentity(a);
   const identities=this.connector.officialConversationChannel?(await all(this.market.db,"SELECT identity_hash FROM self_chat_consent WHERE admin_id=$1 AND enabled=true ORDER BY updated_at DESC,identity_hash",[a.id])).map(r=>String(r.identity_hash)):[preferred];
   for(const identity of identities){
   if(!identity||!await this.enabled(a,identity)||this.connector.officialConversationChannel&&!await this.connector.conversationReady(a,identity))continue;
   await this.webCampaigns.flush(a,identity);
   await this.revokeClosed(a,identity);
   const selected=this.connector.officialConversationChannel?(await all(this.market.db,"SELECT external_id FROM connector_destinations WHERE admin_id=$1 AND identity_hash=$2",[a.id,identity])).map(r=>"wa-sandbox:"+hash(r.external_id)):[];
   const offers=await all(this.market.db,"SELECT o.id,o.proposal_id,p.gross_cents,p.admin_cents,p.share_bps,p.slot_at,p.expires_at,d.name,c.title,c.mode,c.advertiser_id,r.content FROM outbox o JOIN proposals p ON p.id=o.proposal_id JOIN destinations d ON d.id=p.destination_id JOIN campaigns c ON c.id=p.campaign_id JOIN creatives r ON r.id=p.revision_id WHERE o.user_id=$1 AND o.kind='PROPOSAL' AND p.admin_id=$1 AND p.status='OFFERED' AND p.expires_at>now() AND (NOT $2::boolean OR (d.external_id LIKE 'wa-sandbox:%' AND d.external_id=ANY($3::text[])) OR ($4::boolean AND d.external_id NOT LIKE 'wa-sandbox:%')) AND NOT EXISTS(SELECT 1 FROM self_chat_receipts x WHERE x.admin_id=$1 AND x.event_id=o.id AND x.direction='OUT') ORDER BY o.created_at LIMIT 5",[a.id,this.connector.officialConversationChannel===true,selected,identity===preferred]);
   for(const p of offers){
    if(!await this.enabled(a,identity)||!await this.claim(a,identity,p.id,"OUT"))continue;
    const money=(n:number)=>new Intl.NumberFormat("pt-BR",{style:"currency",currency:"BRL"}).format(n/100);
    const content=p.content;
    const message=["*Nova proposta (SANDBOX)*",p.title+" · "+p.name,"📅 "+new Date(p.slot_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}),"Seu repasse: "+money(p.admin_cents)+" ("+p.share_bps/100+"%)","Valor bruto: "+money(p.gross_cents),"",content.cardLinks?.length?"Confira os cartões enviados acima.":content.text,content.link??"","","✅ Aprovar · ❌ Recusar · ✏️ Alterar","MARKBOT APROVAR "+p.proposal_id,"MARKBOT RECUSAR "+p.proposal_id,"MARKBOT ALTERAR "+p.proposal_id].filter(v=>v!=="").join("\n");
    try{
      for(const [n,media] of (content.media??[]).entries()){const file=await readOwnedMedia(this.market,p.advertiser_id,media.ref,media.kind);requireThat(await this.enabled(a,identity)&&await this.offerOpen(p.proposal_id),"OFFER_EXPIRED_OR_UNDELIVERED");const caption=content.cardLinks?.length?"MarkBot · Cartão "+(n+1)+"\n"+(content.cardTexts?.[n]??content.text)+"\n"+content.cardLinks[n]:"MarkBot · prévia "+p.proposal_id;const transport=await this.connector.sendSelf(a,identity,media.kind==="IMAGE"?{image:file.bytes,mimetype:file.mime,caption}:{video:file.bytes,mimetype:file.mime,caption});await this.recordMessage(a,identity,{id:p.id,proposal_id:p.proposal_id},transport,"MEDIA");}
      requireThat(await this.enabled(a,identity),"SELF_CHAT_DISABLED");
      const config=await one(this.market.db,"SELECT native_buttons AS \"nativeButtons\" FROM self_chat_consent WHERE admin_id=$1 AND identity_hash=$2 AND enabled",[a.id,identity]);
      requireThat(await this.offerOpen(p.proposal_id),"OFFER_EXPIRED_OR_UNDELIVERED");
      const transportId=config?.nativeButtons&&message.length<=4096?await this.connector.sendRichSelf(a,identity,nativeButtons(message,[{label:"Aprovar",id:"MARKBOT APROVAR "+p.proposal_id},{label:"Recusar",id:"MARKBOT RECUSAR "+p.proposal_id},{label:"Alterar",id:"MARKBOT ALTERAR "+p.proposal_id}])):await this.connector.sendSelf(a,identity,"MarkBot · proposta\n"+message);
      await this.recordMessage(a,identity,{id:p.id,proposal_id:p.proposal_id},transportId,"APPROVAL");
      await this.market.ack(a,p.id);
      await this.market.db.query("UPDATE self_chat_receipts SET state='SENT',transport_id=$4 WHERE admin_id=$1 AND identity_hash=$2 AND event_id=$3 AND direction='OUT'",[a.id,identity,p.id,transportId]);
    }
    catch{await this.finish(a,identity,p.id,"OUT","UNCERTAIN")}
   }
   }
  }
  await this.assistant.flush();
 }
 private async offerOpen(pid:string){return !!await one(this.market.db,"SELECT id FROM proposals WHERE id=$1 AND status='OFFERED' AND expires_at>now() AND slot_at>now()+interval '6 hours'",[pid]);}
 private async recordMessage(a:Actor,identity:string,p:{id:string;proposal_id:string},transportId:string,kind:"APPROVAL"|"MEDIA"){
  await this.market.db.query("INSERT INTO approval_message_refs(id,proposal_id,outbox_id,admin_id,identity_hash,transport_id,kind) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(admin_id,identity_hash,transport_id) DO NOTHING",[id(),p.proposal_id,p.id,a.id,identity,transportId,kind]);
 }
 private async revokeClosed(a:Actor,identity:string){
  // Backfill existing main approval messages, never unrelated self-chat messages.
  const legacy=await all(this.market.db,"SELECT r.transport_id,r.event_id,o.proposal_id,r.created_at FROM self_chat_receipts r JOIN outbox o ON o.id=r.event_id WHERE r.admin_id=$1 AND r.identity_hash=$2 AND r.direction='OUT' AND r.state='SENT' AND r.transport_id IS NOT NULL AND o.kind='PROPOSAL' AND o.proposal_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM approval_message_refs m WHERE m.admin_id=r.admin_id AND m.identity_hash=r.identity_hash AND m.transport_id=r.transport_id) LIMIT 100",[a.id,identity]);
  for(const r of legacy)await this.market.db.query("INSERT INTO approval_message_refs(id,proposal_id,outbox_id,admin_id,identity_hash,transport_id,kind,sent_at) VALUES($1,$2,$3,$4,$5,$6,'APPROVAL',$7) ON CONFLICT DO NOTHING",[id(),r.proposal_id,r.event_id,a.id,identity,r.transport_id,r.created_at]);
  // Uncertain submission is not retried blindly. Retain evidence for operator reconciliation.
  await this.market.db.query("UPDATE approval_message_refs SET revoke_state='UNCERTAIN' WHERE admin_id=$1 AND identity_hash=$2 AND revoke_state='CLAIMED' AND revoke_attempt_at<now()-interval '5 minutes'",[a.id,identity]);
  const rows=await all(this.market.db,"SELECT m.id,m.transport_id,m.sent_at FROM approval_message_refs m JOIN proposals p ON p.id=m.proposal_id WHERE m.admin_id=$1 AND m.identity_hash=$2 AND m.revoke_state='PENDING' AND (p.status IN ('EXPIRED','CANCELLED','CHANGE_REQUESTED','REJECTED') OR (p.status='OFFERED' AND (p.expires_at<=now() OR p.slot_at<=now()+interval '6 hours'))) ORDER BY m.sent_at LIMIT 20",[a.id,identity]);
  for(const r of rows){
   if(!await this.enabled(a,identity))break;
   if(Date.now()-new Date(r.sent_at).getTime()>48*3600000){await this.market.db.query("UPDATE approval_message_refs SET revoke_state='WINDOW_CLOSED' WHERE id=$1 AND revoke_state='PENDING'",[r.id]);continue;}
   const claimed=await one(this.market.db,"UPDATE approval_message_refs SET revoke_state='CLAIMED',revoke_attempt_at=now() WHERE id=$1 AND revoke_state='PENDING' RETURNING id",[r.id]);
   if(!claimed)continue;
   try{await this.connector.revokeSelf(a,identity,r.transport_id);await this.market.db.query("UPDATE approval_message_refs SET revoke_state='SUBMITTED',revoke_submitted_at=now() WHERE id=$1",[r.id]);}
   catch{await this.market.db.query("UPDATE approval_message_refs SET revoke_state='UNCERTAIN' WHERE id=$1",[r.id]);}
  }
 }
}

