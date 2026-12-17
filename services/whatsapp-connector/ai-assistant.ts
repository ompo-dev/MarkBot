import {randomBytes} from "node:crypto";
import {z} from "zod";
import {all,one} from "../../packages/db";
import {CampaignInput,Creative,MixedButtons,Rules,Category,Geo,id,hash,canonicalJson,requireThat,DomainError,hours,time,geoSearchKey} from "../../packages/domain";
import {brl,quote,quoteV2,pricingFactors} from "../../packages/pricing";
import type {Actor,Market} from "../../packages/campaigns/market";
import type {ConnectionService} from "./connection-service";
import {nativeButtons} from "./rich";
import {AdFormat,formats,parseReais,budgetFromRequest,formatFromRequest,carouselCountFromRequest} from "./ad-formats";
import {upload,readOwnedMedia} from "../../packages/campaigns/media";
import {AiCheckout,inventoryAvailability} from "./ai-checkout";
import type {MediaItem} from "./media-album";
import {ScheduleWindow,scheduleCandidates,scheduleLabel} from "./schedule";
const digits=["1️⃣","2️⃣","3️⃣","4️⃣","5️⃣","6️⃣","7️⃣"];
const reactionChoices:Record<string,number>={...Object.fromEntries(digits.flatMap((d,n)=>[[d,n],[d.replace("\ufe0f",""),n]])),"0️⃣":-1,"0⃣":-1,"⬅️":-1,"⬅":-1};
export const invocation=(text:string)=>/^(?:[@!/]?mark[\s.\-_]*bot|(?:oi|olá|ola|ei)[\s,]+mark[\s.\-_]*bot)(?:\b|$)[\s,:;!?-]*(.*)$/is.exec(text.trim())?.[1];
import {norm,categoryOptions,categoryInput,dateInput,timeInput,geoInput,httpsInput,daysInput,pixInput} from "./flow-input";
import {SessionStore} from "./session-store";
import {aiAvailable,llmFirst,guideTurn,defaultFlowProvider,creativeRequest,normalizeInput,suggestText,campaignRequest,startCampaignRequest,campaignTurn,rememberAgentInput,operationTurn,copyOnlyRequest,type FlowProvider} from "./flow-ai";
import {nextEnrollment,mergeEnrollment,operationRole,nextCreativeField,nextCampaignField,withoutCtaUrl,type OperationFields} from "./flow-contract";
import {recoverStep,validPending,pendingTypes,cardSteps,campaignSteps,campaignStatusLabel,draftContext} from "./flow-state";
const Draft=z.object({title:z.string().min(1).max(120),text:z.string().min(1).max(1800),category:Category.nullable(),geo:Geo.default({}),localTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),date:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),window:ScheduleWindow.nullable().optional(),budgetCents:z.number().int().positive().max(100000000).nullable(),desiredAudience:z.number().int().positive().max(1000000).nullable().default(null),link:z.url({protocol:/^https$/}).nullable().optional(),targetGroup:z.string().trim().min(1).max(120).nullable().optional()});
type Draft=z.infer<typeof Draft>&{adFormat?:AdFormat|null;media?:{kind:"IMAGE"|"VIDEO",ref:string}[];galleryShown?:boolean;actions?:string[];cardTexts?:string[];cardLinks?:string[];cardLabels?:string[];ctaLabel?:string;ctaCopyCode?:string;buttonPlan?:{type:'REPLY'|'URL'|'COPY';label:string;url?:string|null;code?:string|null}[];replaceIndex?:number;pricingMode?:"AUTO"|"BUDGET";expected?:"BUDGET"|"AUDIENCE";estimated?:boolean;previewKey?:string;previewTransport?:string;approvedCreativeKey?:string;resolvedSlot?:string;estimatedReach?:number;estimateCount?:number;carouselCount?:number;cardCursor?:number};
export function draftPreview(d:Draft,now:number){
 const missing:string[]=[];if(!d.date)missing.push("dia ou período");if(!d.localTime&&!d.window?.times?.length)missing.push("horário ou faixa de horários");if(!d.budgetCents)missing.push("orçamento de publicidade");if(!d.category)missing.push("categoria");
 const slots=scheduleCandidates(d).filter(s=>Date.parse(s)>now+hours(12));
 const scheduledAt=slots.length===1?slots[0]:d.resolvedSlot&&slots.includes(d.resolvedSlot)?d.resolvedSlot:null;
 if(d.date&&(d.localTime||d.window?.times?.length)&&!slots.length)missing.push("nova data/horário (antecedência mínima de 12h e período de até 31 dias)");
 if(slots.length>1&&!scheduledAt)missing.push("horário disponível no período");
 const local=[d.geo?.street,d.geo?.neighborhood,d.geo?.city,d.geo?.state,d.geo?.country].filter(Boolean).join(", ");
 const selected=formats.find(f=>f.id===d.adFormat);
 const media=d.media??[];
 if(selected?.id==="IMAGE"&&!media.some(m=>m.kind==="IMAGE"))missing.push("uma imagem JPG ou PNG");
 if(selected?.id==="VIDEO"&&!media.some(m=>m.kind==="VIDEO"))missing.push("um vídeo MP4");
 if(selected?.id==="CAROUSEL"&&(media.length<Math.max(2,d.carouselCount??2)||media.length>5||!media.every(m=>m.kind===media[0].kind)))missing.push("mídias do carrossel");
 if(selected?.id==="CTA"&&!d.link&&!d.ctaCopyCode&&!MixedButtons.safeParse(d.buttonPlan?.map(b=>b.type==="REPLY"?{type:b.type,label:b.label}:b.type==="URL"?{type:b.type,label:b.label,url:b.url}:{type:b.type,label:b.label,code:b.code})).success||selected?.id==="CAROUSEL"&&!d.link&&!(d.cardLinks?.length===media.length&&d.cardLinks.every(Boolean)))missing.push("o link HTTPS ou código do botão");
 const summary=["*Campanha*",local?"📍 "+local:"","🗓️ "+scheduleLabel(d),d.resolvedSlot&&slots.length>1?"Horário sugerido: "+new Date(d.resolvedSlot).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"}):"","💰 "+(d.budgetCents?(d.estimated?"Estimativa: ":"")+brl(d.budgetCents):"Orçamento a definir"),d.desiredAudience?"Meta: "+d.desiredAudience.toLocaleString("pt-BR")+" pessoas (alcance potencial)":""].filter(Boolean).join("\n");
 const preview=["*PRÉVIA DO ANÚNCIO*",d.text,d.link??"",summary].filter(Boolean).join("\n\n");
 const campaign=!missing.length?CampaignInput.safeParse({title:d.title,category:d.category,geo:d.geo??{},desiredAudience:d.desiredAudience??1,budgetCents:d.budgetCents,scheduledAt,mode:"SIMULATED"}):null;
 return {preview,summary,missing,campaign:campaign?.success?campaign.data:null};
}
export class SelfAssistant{
 private queues=new Map<string,{tail:Promise<void>,count:number}>();
 constructor(private m:Market,private c:ConnectionService,private provider:FlowProvider=defaultFlowProvider(),private checkout=new AiCheckout(m,c),private advertiserOnly=false){}
 async flush(){await this.checkout.flush()}
 private async advertiserMenu(a:Actor,i:string,hasDraft=false){
  return this.buttons(a,i,"O que deseja fazer no perfil anunciante?",[{label:"Criar anúncio",id:"MB_ADV_NEW"},{label:"Meus anúncios",id:"MB_ADV_LIST"},{label:"Meus dados",id:"MB_ADV_DATA"},...(hasDraft?[{label:"Retomar anúncio",id:"MB_ADV_RESUME"}]:[])],"ROOT");
 }
 private async adminMenu(a:Actor,i:string){
  return this.buttons(a,i,"*Perfil administrador*\nO que deseja fazer?",[{label:"Meus grupos",id:"MB_ADMIN_GROUPS"},{label:"Propostas",id:"MB_ADMIN_OFFERS"},{label:"Saldo",id:"MB_ADMIN_BALANCE"}],"ROOT");
 }
 private async showFormats(a:Actor,i:string,showGallery=true){
  if(showGallery&&typeof this.c.previewModels==="function")await this.c.previewModels(a,i,"Conheça nossos produtos e serviços!",()=>this.enabled(a,i));
  return this.buttons(a,i,"Qual formato prefere?",formats.map(f=>({label:f.label,id:"MB_FMT_"+f.id})),"PROFILE");
 }
 private connected(a:Actor,i:string){return typeof this.c.hasConnectedIdentity==="function"?this.c.hasConnectedIdentity(a,i):this.c.selfIdentity(a)===i;}
 private groups(a:Actor,i:string){return typeof this.c.groupsForIdentity==="function"?this.c.groupsForIdentity(a,i):this.c.groups(a);}
 async enabled(a:Actor,i:string){return !!await one(this.m.db,"SELECT 1 FROM self_chat_consent c JOIN users u ON u.id=c.admin_id WHERE c.admin_id=$1 AND c.identity_hash=$2 AND c.enabled=true AND u.active=true AND u.role='ADMIN'",[a.id,i])}
 async reply(a:Actor,i:string,s:string){requireThat(await this.enabled(a,i)&&this.connected(a,i),"AI_CONSENT_REVOKED");return this.c.sendSelf(a,i,this.c.officialConversationChannel?s:"🤖 MarkBot\n"+s)}
 async buttons(a:Actor,i:string,s:string,choices:{label:string,id:string}[],back?: "ROOT"|"PROFILE"|"FORMATS"|"PREVIEW"){
 requireThat(await this.enabled(a,i)&&this.connected(a,i),"AI_CONSENT_REVOKED");
 const navigation=back?{label:"Voltar",id:"MB_BACK_"+back}:null;
 const body=s+"\n\n"+[...choices.map((c,n)=>(c.id.startsWith("MB_COUNT_")?digits[Number(c.id.slice(9))-1]:(digits[n]??String(n+1)+"."))+" "+c.label),...(navigation?["0️⃣ Voltar"]:[])].join("\n");
 const nativeChoices=[...choices,...(navigation?[navigation]:[])].slice(0,3).map(c=>({...c,label:c.id==="MB_ROLE_ADMIN"?"Administrador":c.label}));
 const text=body;
 const message=typeof this.c.sendRichSelf==="function"&&text.length<=4096&&nativeChoices.length>0&&nativeChoices.every(c=>c.label.length<=20)?await this.c.sendRichSelf(a,i,nativeButtons(text,nativeChoices)):await this.reply(a,i,body);
 await this.m.db.query("INSERT INTO ai_self_menus(admin_id,identity_hash,message_id,choices) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[a.id,i,message,JSON.stringify([...choices,...(navigation?[navigation]:[])])]);
 return message;
 }
 async react(a:Actor,i:string,event:string,target:string,reaction:string){
 const index=reactionChoices[reaction];if(index===undefined)return;
 await this.receive(a,i,event,String(index+1),target,true);
 }
 async receiveMedia(a:Actor,i:string,event:string,kind:"IMAGE"|"VIDEO",load:()=>Promise<File>){
 return this.receiveMediaBatch(a,i,[{event,kind,load}]);
 }
 async receiveMediaBatch(a:Actor,i:string,items:MediaItem[]){
 if(!items.length)return;
 const scope=a.id+":"+i;let q=this.queues.get(scope);if(!q){q={tail:Promise.resolve(),count:0};this.queues.set(scope,q)}if(q.count>=8)return;q.count++;
 const task=q.tail.then(async()=>{
 if(!await this.enabled(a,i)||!this.connected(a,i))return;
 const s=await one(this.m.db,"SELECT * FROM ai_self_sessions WHERE admin_id=$1 AND identity_hash=$2 AND expires_at>now()",[a.id,i]);
 const caption=items.map(m=>m.caption??"").filter(Boolean).join("\n");
 if(caption&&items.length===1&&s?.draft?.adFormat!=="CAROUSEL"&&(campaignRequest(caption)||s?.flow_context?.agent)&&aiAvailable()&&(await one(this.m.db,"SELECT enabled FROM ai_flow_preferences WHERE admin_id=$1 AND identity_hash=$2",[a.id,i]))?.enabled){await this.process(a,i,items[0].event,caption,undefined,false,items);return;}
 const draft=s?.draft as Draft|undefined;
 if(s?.flow_role==="ADVERTISER"&&s.flow_context?.agent&&draft&&["AGENT","MEDIA","LINK","TEXT","REVIEW"].includes(s.flow_step)&&draft.adFormat!=="CAROUSEL"&&items.length===1&&aiAvailable()&&(await one(this.m.db,"SELECT enabled FROM ai_flow_preferences WHERE admin_id=$1 AND identity_hash=$2",[a.id,i]))?.enabled){
  await this.process(a,i,items[0].event,"__agent_media",undefined,false,items);return;
 }
 if(s?.flow_role!=="ADVERTISER"||!["MEDIA","CARD_MEDIA","REPLACE"].includes(s.flow_step)||!draft||!["IMAGE","VIDEO","CAROUSEL","CTA"].includes(draft.adFormat??""))return;
 let added=0,skipped=0,lastEvent="";
 const cardSlot=s.flow_step==="CARD_MEDIA"?draft.cardCursor??0:null;
 if(cardSlot!==null&&(draft.adFormat!=="CAROUSEL"||cardSlot<0||cardSlot>=Math.min(5,draft.carouselCount??0)||!draft.cardTexts?.[cardSlot]||cardSlot>(draft.media?.length??0)))return;
 for(const {event,kind,load} of items){
  if(!await this.enabled(a,i)||!this.connected(a,i))return;
  const claim=await this.m.db.query("INSERT INTO ai_self_events(admin_id,identity_hash,event_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id",[a.id,i,event]);if(!claim.rows.length)continue;
  if((s.flow_step==="REPLACE"||cardSlot!==null)&&added>0||draft.adFormat!=="CAROUSEL"&&((draft.adFormat==="CTA"?(s.flow_context?.expectedMedia??draft.media?.[0]?.kind??kind)!==kind:draft.adFormat!==kind)||added>0)||draft.adFormat==="CAROUSEL"&&draft.media?.some(m=>m.kind!==kind)||(draft.media?.length??0)>=5&&!draft.replaceIndex&&cardSlot===null){skipped++;continue;}
  try{
   const file=await load();requireThat(await this.enabled(a,i)&&this.connected(a,i),"AI_CONSENT_REVOKED");
   const asset=await upload(this.m,await this.advertiser(a),file);requireThat(asset.kind===kind,"MEDIA_TYPE");
   if(cardSlot!==null){requireThat(!draft.media?.some((m,j)=>j!==cardSlot&&m.ref===asset.ref),"MEDIA_DUPLICADA");const media=[...(draft.media??[])];media[cardSlot]={kind,ref:asset.ref};draft.media=media;}
   else if(draft.adFormat==="CAROUSEL"&&draft.replaceIndex){const n=draft.replaceIndex-1;requireThat(draft.media?.[n]&&!draft.media.some((m,j)=>j!==n&&m.ref===asset.ref),"MEDIA_DUPLICADA");draft.media[n]={kind,ref:asset.ref};delete draft.replaceIndex;}
   else if(draft.adFormat==="CAROUSEL"){if(draft.media?.some(m=>m.ref===asset.ref)){skipped++;continue;}draft.media=[...(draft.media??[]),{kind,ref:asset.ref}];}
   else draft.media=[{kind,ref:asset.ref}];
   if(draft.adFormat!=="CAROUSEL")draft.cardTexts=undefined;
   added++;lastEvent=event;
  }catch{skipped++;}
 }
 if(!added){if(skipped)await this.reply(a,i,cardSlot!==null?"Envie uma mídia válida para o cartão "+(cardSlot+1)+", do mesmo tipo dos demais.":"Nenhuma mídia nova foi adicionada. Confira o formato, arquivos repetidos e o limite de cinco cartões.");return;}
 await this.save(a,i,s.history??[],s.last_reply_id,null,null,draft,"ADVERTISER",s.active_campaign_id,s.flow_step,s.flow_context);
 if(skipped||!draft.title||!draft.text){const out=await this.reply(a,i,cardSlot!==null&&skipped?"Apenas uma mídia por cartão. "+skipped+" arquivo(s) ignorado(s).":added+" mídia(s) adicionada(s)."+(skipped?" "+skipped+" arquivo(s) não adicionado(s).":""));await this.save(a,i,s.history??[],out,null,null,draft,"ADVERTISER",s.active_campaign_id,s.flow_step,s.flow_context);}
 if(draft.title&&draft.text)await this.process(a,i,lastEvent+":review","__media_updated");
 });q.tail=task.catch(()=>{});try{await task}finally{q.count--;if(!q.count&&this.queues.get(scope)===q)this.queues.delete(scope)}
 }
 async receive(a:Actor,i:string,event:string,raw:string,quoted?:string,fromReaction=false){
 if(raw.startsWith("🤖 MarkBot")||/^MarkBot ·/i.test(raw)||/^MB_PREVIEW_/i.test(raw)||raw.length>4000)return;
 const scope=a.id+":"+i;let q=this.queues.get(scope);if(!q){q={tail:Promise.resolve(),count:0};this.queues.set(scope,q)}if(q.count>=8)return;q.count++;
 const task=q.tail.then(()=>this.process(a,i,event,raw,quoted,fromReaction));q.tail=task.catch(()=>{});
 try{await task}finally{q.count--;if(q.count===0&&this.queues.get(scope)===q)this.queues.delete(scope)}
 }
 private async process(a:Actor,i:string,event:string,raw:string,quoted?:string,fromReaction=false,incomingMedia:MediaItem[]=[]){
 if(!await this.enabled(a,i)||!this.connected(a,i))return;
 if(this.advertiserOnly&&/^(?:sou |quero ser |entrar como |perfil )?(?:admin|administrador|administradora|meus grupos|cadastrar grupos|gerenciar grupos|administrar grupos)[.!?]*$/i.test(norm(raw))){await this.reply(a,i,"Para administrar grupos e autorizar publicações, conecte seu próprio WhatsApp no painel. Para criar anúncios, não precisa conectar.");return;}
 const s=await one(this.m.db,"SELECT * FROM ai_self_sessions WHERE admin_id=$1 AND identity_hash=$2 AND expires_at>now()",[a.id,i]);
 const invoked=invocation(raw);if(!this.c.officialConversationChannel&&invoked===undefined&&!s&&!/^(?:sou|eu sou) (?:anunciante|admin(?:istrador)?)\b/.test(norm(raw)))return;
 if(fromReaction&&(!s||quoted!==s.last_reply_id))return;
 let request=(invoked??raw).trim();if(request.length>3000)return;
 const menu=s?.last_reply_id?await one(this.m.db,"SELECT choices FROM ai_self_menus WHERE admin_id=$1 AND identity_hash=$2 AND message_id=$3 AND expires_at>now()",[a.id,i,s.last_reply_id]):null;
 const choices=(menu?.choices??[]) as {label:string;id:string}[];
 const plain=llmFirst()&&aiAvailable();
 const literalZero=request==="0"&&["RULE_MIN","RULE_DAYS"].includes(s?.flow_step);const named=choices.filter(c=>norm(c.label)===norm(request)||/^MB_(GROUP|INV|CAM|OFFER)_\d+$/.test(c.id)&&norm(c.label.replace(/ ✓$/,"").split(" · ")[0])===norm(request));
 const mapped=s?.flow_step==="CARD_COUNT"&&/^\d{1,2}$/.test(request)&&request!=="0"?choices.find(c=>c.id==="MB_COUNT_"+request):!plain&&!literalZero&&/^\d{1,2}$/.test(request)?(request==="0"?choices.find(c=>c.id.startsWith("MB_BACK_")):choices.filter(c=>!c.id.startsWith("MB_BACK_"))[Number(request)-1]):named.length===1?named[0]:undefined;
 if(mapped)request=mapped.id;else if(fromReaction)return;
 // Native payloads and confirmation codes must belong to the current menu.
 if(/^MB_/i.test(request)&&!choices.some(c=>c.id===request))return;
 if(!await this.enabled(a,i))return;
 const claim=await this.m.db.query("INSERT INTO ai_self_events(admin_id,identity_hash,event_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id",[a.id,i,event]);if(!claim.rows.length)return;
 let q=norm(request);
 const preference=await one(this.m.db,"SELECT enabled FROM ai_flow_preferences WHERE admin_id=$1 AND identity_hash=$2",[a.id,i]);
 const conversational=llmFirst()&&aiAvailable();
 let aiMode=aiAvailable()&&preference?.enabled===true;
 let role=(s?.flow_role??null) as "ADMIN"|"ADVERTISER"|null,step=s?.flow_step??(role==="ADVERTISER"?"ADV":role==="ADMIN"?"ADMIN":"ROOT"),d=(s?.draft??null) as Draft|null,ctx=(s?.flow_context??{}) as Record<string,any>,active=s?.active_campaign_id??null;
 if(this.advertiserOnly){role="ADVERTISER";if(step==="ROOT"||step==="ADMIN")step="ADV";}
 step=recoverStep(role,step,!!d,ctx,!!active);if(step==="ROOT")role=null;
 if(conversational&&ctx.retryRequest&&/^(?:tentar novamente|tente novamente|tentar de novo|repita|retry)$/.test(q)){request=ctx.retryRequest;q=norm(request);}
 // Persist only draft-related metadata with the draft, not administrator selection or menus.
 const restoreDraftContext=()=>{if(d){const saved=(d as Draft&{flowMeta?:Record<string,unknown>}).flowMeta;ctx={...ctx,...saved};}};
 if(role==="ADVERTISER"&&d&&!["ADV","ADS","CAMPAIGN","DATA","RESUME"].includes(step))restoreDraftContext();
 const fresh=():Draft=>({title:"",text:"",category:null,geo:{},localTime:null,date:null,budgetCents:null,desiredAudience:null,media:[],adFormat:null});
 const save=async(out:string,p:any=null,code:string|null=null)=>{
  if(d&&role==="ADVERTISER"&&!["ADV","ADS","CAMPAIGN","DATA","RESUME"].includes(step))(d as Draft&{flowMeta?:Record<string,unknown>}).flowMeta=draftContext(ctx);
  return this.save(a,i,[],out,p,code,d,role,active,step,ctx);
 };
 let conversationalReply="";
 const show=async(message:string,options:{label:string;id:string}[]=[],back=true,p:any=null,code:string|null=null)=>{
  let body=(conversationalReply?conversationalReply+"\n\n":"")+message;conversationalReply="";
  if(!conversational){const out=await this.buttons(a,i,body,options,back?"PROFILE":undefined);return save(out,p,code);}
  // Keep internal choices for safe text matching, but never render a menu
  // or quick-reply buttons in the conversational experience.
  const listing=["GROUPS","INVENTORY","ADS","OFFERS"].includes(step);
  if(listing&&options.length)body+="\n\n"+options.filter(c=>!["MB_NEXT","MB_PREV"].includes(c.id)).map(c=>"• "+c.label).join("\n")+(options.some(c=>c.id==="MB_NEXT")?"\n\nSe quiser ver mais, me diga.":"");
  requireThat(await this.enabled(a,i)&&this.connected(a,i),"AI_CONSENT_REVOKED");
  const out=await this.reply(a,i,body);
  await this.m.db.query("INSERT INTO ai_self_menus(admin_id,identity_hash,message_id,choices) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[a.id,i,out,JSON.stringify([...options,...(back?[{label:"Voltar",id:"MB_BACK_PROFILE"}]:[])])]);
  await save(out,p,code);
 };
 const opt=(label:string,id:string)=>({label,id});
 const isOk=/^(?:ok|sim|confirmar|confirmo|esta perfeito|perfeito|ficou perfeito|gostei|aprovar|pode seguir)[.!]*$/.test(q)||step==="FINAL"&&/^(?:pode (?:mandar|enviar|gerar) (?:o )?pix|confirmo a campanha|vamos pagar)[.!]*$/.test(q);
 const creativeOk=isOk||/^(?:(?:esta|ta|ficou|est[aá])\s+)?(?:otim[oa]|perfeit[oa]|excelente|muito bom|muito boa|bom|boa|show|adorei|gostei muito|pode ser|pode usar|pode continuar|seguir|podemos seguir|vamos seguir|pode seguir)[.!]*$/.test(q);
 const mixed=()=>d?.buttonPlan?.map(b=>b.type==="REPLY"?{type:b.type,label:b.label}:b.type==="URL"?{type:b.type,label:b.label,url:b.url}:{type:b.type,label:b.label,code:b.code});
 const creative=()=>{requireThat(d?.adFormat&&d.text,"DRAFT_INCOMPLETE");if(d.adFormat==="CAROUSEL")requireThat(d.carouselCount&&d.media?.length===d.carouselCount&&d.cardTexts?.length===d.carouselCount&&d.cardTexts.every(t=>t.trim()&&t.length<=160)&&d.cardLinks?.length===d.carouselCount&&d.cardLinks.every(Boolean),"CAROUSEL_INCOMPLETE");return Creative.parse({text:d.text,link:d.adFormat==="CAROUSEL"||d.buttonPlan?.length?undefined:d.link??undefined,media:["IMAGE","VIDEO","CAROUSEL","CTA"].includes(d.adFormat)?d.media??[]:[],format:d.adFormat==="CAROUSEL"?"CAROUSEL":"STANDARD",presentation:d.adFormat,actions:["BUTTONS","LIST"].includes(d.adFormat)?d.actions:undefined,cardTexts:d.adFormat==="CAROUSEL"?d.cardTexts:undefined,cardLinks:d.adFormat==="CAROUSEL"?d.cardLinks:undefined,cardLabels:d.adFormat==="CAROUSEL"&&d.cardLabels?.length===d.media?.length&&d.cardLabels?.every(Boolean)?d.cardLabels:undefined,ctaCopyCode:d.adFormat==="CTA"&&!d.buttonPlan?.length?d.ctaCopyCode:undefined,ctaLabel:d.adFormat==="CTA"&&!d.buttonPlan?.length?d.ctaLabel:undefined,mixedButtons:d.adFormat==="CTA"?mixed():undefined})};
 const afterCreative=()=>nextCampaignField(d??{},!!ctx.agent&&!ctx.geoAnswered);
 const syncCardTitle=()=>{if(d?.adFormat==="CAROUSEL"){d.text=d.cardTexts?.[0]??"";d.title=d.text.slice(0,120);}};
 const migrateCardLinks=()=>{if(d?.adFormat==="CAROUSEL"&&d.link&&!d.cardLinks){d.cardLinks=(d.media??[]).map(()=>d!.link!);delete d.link;}};migrateCardLinks();
 const nextCreative=():string=>{
  const next=nextCreativeField(d,ctx.expectedMedia,!!ctx.cardLabelsRequired);
  if(d&&next.card!==undefined)d.cardCursor=next.card;
  if(next.step==="REVIEW"&&d?.adFormat==="CAROUSEL")syncCardTitle();
  return next.step;
 };
 const normalizeAgentCreative=()=>{
  if(!ctx.agent||!d||d.adFormat!=="CTA"||!d.link||!d.text||ctx.keepCtaUrlInText)return;
  const clean=withoutCtaUrl(d.text,d.link);
  if(clean===d.text)return;
  d.text=clean;d.title=clean.slice(0,120);delete d.previewKey;delete d.approvedCreativeKey;
 };
 const changeFormat=(f:AdFormat)=>{
  if(!d||d.adFormat===f)return;
  const old=d.adFormat,oldLink=old==="CAROUSEL"?d.cardLinks?.[0]:d.link,oldLabel=old==="CAROUSEL"?d.cardLabels?.[0]:d.ctaLabel;
  const oldText=old==="CAROUSEL"?d.cardTexts?.[0]??d.text:d.text;
  const oldMedia=d.media??[];
  d.adFormat=f;d.text=oldText;d.title=oldText.slice(0,120);
  delete d.previewKey;delete d.approvedCreativeKey;delete d.replaceIndex;
  delete d.cardTexts;delete d.cardLinks;delete d.cardLabels;delete ctx.cardLabelsRequired;delete d.carouselCount;delete d.cardCursor;delete d.actions;delete d.link;delete d.ctaCopyCode;delete d.buttonPlan;
  delete ctx.needsPurchaseCTA;delete ctx.purchaseDraftLink;delete ctx.purchaseViaInstagramOffered;delete ctx.agentQuestion;delete ctx.expectedMedia;
  if(f==="CAROUSEL"){
   d.media=oldMedia.slice(0,1);d.cardTexts=oldText&&oldText.length<=160?[oldText]:[];
   d.cardLinks=oldLink?[oldLink]:[];d.cardLabels=oldLabel?[oldLabel]:[];ctx.cardLabelsRequired=true;d.cardCursor=0;delete d.ctaLabel;
   delete ctx.needsInstagram;
  }else if(f==="CTA"){d.media=oldMedia.slice(0,1);if(oldLink)d.link=oldLink;}
  else if(f==="IMAGE"||f==="VIDEO"){d.media=oldMedia.filter(m=>m.kind===f).slice(0,1);delete d.ctaLabel;}
  else{d.media=[];delete d.ctaLabel;}
 };
 if(!s?.pending)normalizeAgentCreative();
 const creativeKey=()=>hash(canonicalJson(creative()));
 const enrollmentNext=()=>{if(conversational&&aiMode){ctx.autoApprove=false;ctx.agentOperation="ENROLL_GROUP";const next=nextEnrollment(ctx);return next==="PIX_KEY"?"ENROLL_CONFIRM":next;}return ctx.agentOperation==="ENROLL_GROUP"?nextEnrollment(ctx):null;};
 const rulePatch=(fields:OperationFields)=>{const patch:Record<string,unknown>={};for(const k of ["days","startHour","endHour","weeklyLimit","minPayoutCents"] as const){if(fields[k]!=null&&!(conversational&&k==="minPayoutCents"))patch[k]=fields[k];}return patch;};
 const offers=()=>all(this.m.db,`SELECT p.id,c.title,d.name AS group_name,p.admin_cents,p.slot_at,p.expires_at,r.content
   FROM proposals p JOIN campaigns c ON c.id=p.campaign_id JOIN destinations d ON d.id=p.destination_id JOIN creatives r ON r.id=p.revision_id
   WHERE p.admin_id=$1 AND p.status='OFFERED' AND p.notified_at IS NOT NULL AND p.expires_at>$3
   AND EXISTS(SELECT 1 FROM self_chat_receipts sr JOIN outbox o ON o.id=sr.event_id WHERE sr.admin_id=$1 AND sr.identity_hash=$2 AND sr.direction='OUT' AND sr.state='SENT' AND o.proposal_id=p.id)
   ORDER BY p.slot_at,p.id LIMIT 100`,[a.id,i,new Date(this.m.now()).toISOString()]);
 const storedCreative=async(cid:string)=>{
  const profile=await this.advertiser(a),p=await this.m.preview(profile,cid);const {label,...content}=p.preview;const cr=Creative.parse(content);
  const kind:AdFormat=cr.presentation??(cr.format==="CAROUSEL"?"CAROUSEL":cr.media[0]?.kind??(cr.link?"CTA":"TEXT"));
  return {profile,p,cr,kind};
 };
 const sendStored=async(cid:string)=>{
  const {profile,cr,kind}=await storedCreative(cid);const assets=[];
  for(const asset of cr.media){const f=await readOwnedMedia(this.m,profile.id,asset.ref,asset.kind);assets.push({...f,kind:asset.kind});}
  requireThat(await this.enabled(a,i),"CONSENT_REVOKED");
  if(typeof this.c.previewReadable==="function"&&conversational)requireThat(await this.c.previewReadable(a,i,kind,cr.text,cr.link,assets,"",{actions:cr.actions,cardTexts:cr.cardTexts,cardLinks:cr.cardLinks,cardLabels:cr.cardLabels,ctaLabel:cr.ctaLabel,ctaCopyCode:cr.ctaCopyCode,mixedButtons:cr.mixedButtons}),"PREVIEW_NOT_SENT");
  else if(typeof this.c.previewCreative==="function")requireThat(await this.c.previewCreative(a,i,kind,cr.text,cr.link,assets,"",{actions:cr.actions,cardTexts:cr.cardTexts,cardLinks:cr.cardLinks,cardLabels:cr.cardLabels,ctaLabel:cr.ctaLabel,ctaCopyCode:cr.ctaCopyCode,mixedButtons:cr.mixedButtons}),"PREVIEW_NOT_SENT");
  else await this.reply(a,i,cr.text);
 };
 const showPreview=async()=>{
  const cr=creative();const key=creativeKey();if(d!.previewKey===key&&(!conversational||d!.previewTransport==="READABLE"))return;delete d!.previewKey;const assets=[];
  if(cr.media.length){const profile=await this.advertiser(a);for(const asset of cr.media){const f=await readOwnedMedia(this.m,profile.id,asset.ref,asset.kind);assets.push({...f,kind:asset.kind})}}
  requireThat(await this.enabled(a,i),"CONSENT_REVOKED");
  if(conversational&&typeof this.c.previewReadable==="function"){requireThat(await this.c.previewReadable(a,i,d!.adFormat!,cr.text,cr.link,assets,"",{actions:cr.actions,cardTexts:cr.cardTexts,cardLinks:cr.cardLinks,cardLabels:cr.cardLabels,ctaLabel:cr.ctaLabel,ctaCopyCode:cr.ctaCopyCode,mixedButtons:cr.mixedButtons}),"PREVIEW_NOT_SENT");}
  else if(typeof this.c.previewCreative==="function"){const sent=await this.c.previewCreative(a,i,d!.adFormat!,cr.text,cr.link,assets,"",{actions:cr.actions,cardTexts:cr.cardTexts,cardLinks:cr.cardLinks,cardLabels:cr.cardLabels,ctaLabel:cr.ctaLabel,ctaCopyCode:cr.ctaCopyCode,mixedButtons:cr.mixedButtons});requireThat(sent,"PREVIEW_NOT_SENT");}
  else await this.reply(a,i,cr.text);
  d!.previewKey=key;d!.previewTransport=conversational?"READABLE":"NATIVE";
 };
 const page=(rows:any[],prefix:string,label:(r:any)=>string)=>{const n=Number(ctx.page??0),offset=n*6;return [...rows.slice(offset,offset+6).map((r,j)=>opt(label(r),prefix+String(offset+j))),...(rows.length>offset+6?[opt("Mais", "MB_NEXT")]:[]),...(n>0?[opt("Página anterior","MB_PREV")]:[])]};
 const render=async(notice="")=>{
  normalizeAgentCreative();
  step=recoverStep(role,step,!!d,ctx,!!active);if(step==="ROOT")role=null;
  if(d&&(["REVIEW"].includes(step)||campaignSteps.has(step))){
   const next=nextCreative();
   if(next!=="REVIEW"){step=next;notice=notice||"Ainda faltam dados do anúncio.";}
   else if(campaignSteps.has(step)&&d.approvedCreativeKey!==creativeKey()){step="REVIEW";notice=notice||"Revise o anúncio atualizado antes de continuar.";}
  }
  const prefix=notice?notice+"\n\n":"";
  switch(step){
   case "ROOT":return conversational&&aiMode?show(prefix+"Oi! Sou o MarkBot, seu assistente de anúncios. Como posso te ajudar hoje?",[opt("Administrador","MB_ROLE_ADMIN"),opt("Anunciante","MB_ROLE_ADV")],false):show(prefix+"Como quer usar o MarkBot?"+(this.c.officialConversationChannel?"":"\nDigite sair para encerrar."),[opt("Administrador de grupos","MB_ROLE_ADMIN"),opt("Anunciante","MB_ROLE_ADV"),...(aiAvailable()?[opt(aiMode?"Desativar IA":"Ativar IA",aiMode?"MB_AI_OFF":"MB_AI_ON")]:[])],false);
   case "ADV":return show(prefix+(conversational&&aiMode?"Legal! O que você gostaria de divulgar? Se já tem um anúncio e quer consultar ou alterar, é só me dizer.":"O que deseja fazer?"),[opt("Criar anúncio","MB_ADV_NEW"),opt("Meus anúncios","MB_ADV_LIST"),...(d?[opt("Retomar anúncio","MB_ADV_RESUME")]:[])]);
   case "ADMIN":return show(prefix+(conversational&&aiMode?"Posso te ajudar a cadastrar grupos, ajustar horários e categorias, revisar anúncios recebidos ou acompanhar seus ganhos. O que você precisa?":"O que deseja fazer?"),[opt("Meus grupos","MB_ADMIN_GROUPS"),opt("Recebimentos","MB_ADMIN_BALANCE"),opt("Espaços cadastrados","MB_ADMIN_INV"),...(conversational&&aiMode?[opt("Propostas","MB_ADMIN_OFFERS")]:[])]);
   case "RESUME":return show(prefix+"Você tem um anúncio em andamento.",[opt("Retomar anúncio","MB_ADV_RESUME"),opt("Novo anúncio","MB_NEW_DRAFT")]);
   case "FORMATS":return show(prefix+(conversational&&aiMode?"Me conte o que você quer divulgar. Já tem um anúncio pronto ou quer que eu monte uma proposta? Se tiver um orçamento em mente, posso adaptar a campanha a ele.":"Qual formato prefere?"),[...formats.map(f=>opt(f.label,"MB_FMT_"+f.id)),opt("Ver exemplos","MB_EXAMPLES")]);
   case "AGENT":{const out=await this.reply(a,i,notice||ctx.agentQuestion||"Me conte mais sobre o anúncio que deseja criar.");return save(out);}
   case "TEXT":return show(prefix+(conversational&&aiMode?"O que você gostaria de divulgar? Pode me contar sobre seu produto ou serviço que eu te ajudo com o texto.":"Envie o texto do anúncio."+(aiMode?" Ou peça: IA: crie um texto sobre meu produto.":"")));
   case "CARD_COUNT":return show(prefix+"Quantos cartões deseja no carrossel?",[2,3,4,5].map(n=>opt(n+" cartões","MB_COUNT_"+n)));
   case "CARD_TEXT":return show(prefix+"Cartão "+((d?.cardCursor??0)+1)+"/"+d?.carouselCount+" · Envie o texto (até 160 caracteres)."+(d?.cardTexts?.[d.cardCursor??0]?"\nAtual: "+d.cardTexts[d.cardCursor??0]:""));
   case "CARD_MEDIA":{const n=d?.cardCursor??0,kind=d?.media?.[0]?.kind;return show(prefix+"Cartão "+(n+1)+"/"+d?.carouselCount+" · Envie "+(kind==="IMAGE"?"uma imagem":kind==="VIDEO"?"um vídeo":"uma imagem ou vídeo")+".",d?.media?.[n]?[opt("Manter mídia","MB_KEEP_MEDIA")]:[]);}
   case "CARD_LINK":case "CARD_EDIT_LINK":{const n=d?.cardCursor??0;return show(prefix+"Cartão "+(n+1)+"/"+d?.carouselCount+" · Qual link o botão deve abrir?"+(n>0&&d?.cardLinks?.[n-1]?"\nOu escolha o link do cartão anterior.":""),n>0&&d?.cardLinks?.[n-1]?[opt("Mesmo link","MB_SAME_LINK")]:[]);}
   case "CARD_LABEL":case "CARD_EDIT_LABEL":{const n=d?.cardCursor??0;return show(prefix+"Cartão "+(n+1)+"/"+d?.carouselCount+" · Qual texto deve aparecer no botão? (até 20 caracteres)",[opt("Ver detalhes","MB_CARD_LABEL_DEFAULT"),...(n>0&&d?.cardLabels?.[n-1]?[opt("Mesmo botão","MB_CARD_LABEL_SAME")]:[])]);}
   case "CARD_LABEL_INDEX":return show(prefix+"Qual botão deseja editar? (1 a "+(d?.media?.length??0)+")");
   case "CARD_LINK_INDEX":return show(prefix+"Qual cartão deseja editar? (1 a "+(d?.media?.length??0)+")");
   case "CARD_EDIT_INDEX":return show(prefix+"Qual cartão deseja editar? (1 a "+(d?.media?.length??0)+")");
   case "CARD_EDIT_TEXT":return show(prefix+"Cartão "+((d?.cardCursor??0)+1)+" · Envie o novo texto (até 160 caracteres).");
   case "MEDIA":{const n=d?.media?.length??0,wanted=d?.carouselCount??2;return show(prefix+(d?.adFormat==="CAROUSEL"?(n>=wanted?"Envie mais mídias (até 5).":n?"Envie mais "+(wanted-n)+" mídia(s) do mesmo tipo ("+n+"/"+wanted+").":wanted>2?"Envie "+wanted+" imagens ou vídeos do mesmo tipo.":"Envie de 2 a 5 imagens ou vídeos do mesmo tipo."):"Envie "+(d?.adFormat==="IMAGE"||ctx.expectedMedia==="IMAGE"?"uma imagem.":"um vídeo.")));}
   case "REPLACE":return show(prefix+"Envie a nova mídia.");
   case "LINK":if(d?.buttonPlan?.length){const missing=d.buttonPlan.filter(b=>b.type==="URL"&&!b.url||b.type==="COPY"&&!b.code);return show(prefix+"Para terminar, falta "+missing.map(b=>b.type==="URL"?"o endereço de "+b.label:"o código de "+b.label).join(" e ")+".");}return show(prefix+(conversational?"O botão deve abrir um site ou copiar algum código? Me diga o endereço ou o conteúdo que deseja copiar.":"Envie um link HTTPS ou escreva copiar: seguido do conteúdo exato do botão."));
   case "ACTIONS":return show(prefix+"Envie os rótulos separados por | (até "+(d?.adFormat==="BUTTONS"?3:10)+"). Ex.: Cardápio | Contato");
   case "REVIEW":{try{await showPreview()}catch{if(d)delete d.previewKey;return show(prefix+"Não consegui enviar a prévia. Tente novamente.",[opt("Revisar","MB_REVIEW")]);}return show(prefix+(ctx.editSource?"Salvar alterações neste anúncio?":ctx.agent&&d?.adFormat==="CTA"&&ctx.purchaseDraftLink&&d?.link===ctx.purchaseDraftLink?"O botão "+(d?.ctaLabel??"Abrir link")+" desta prévia abre o Instagram da loja. Está bom assim ou prefere outro link?" :conversational?"O que achou da prévia? Quer mudar algo ou podemos seguir?":"O anúncio está OK?"),[opt("OK","MB_CREATIVE_OK"),opt("Editar","MB_EDIT")]);}
   case "EDIT":return show(prefix+"O que quer editar?",[...(d?.adFormat==="CAROUSEL"?[]:[opt("Texto","MB_EDIT_TEXT")]),...(ctx.editSource?[]:[opt("Formato","MB_EDIT_FORMAT")]),...(["IMAGE","VIDEO","CAROUSEL","CTA"].includes(d?.adFormat??"")?[opt("Mídias","MB_EDIT_MEDIA")]:[]),...(["CTA","CAROUSEL"].includes(d?.adFormat??"")?[opt(d?.adFormat==="CAROUSEL"?"Links dos cartões":d?.ctaCopyCode?"Código para copiar":"Link ou código","MB_EDIT_LINK"),opt(d?.adFormat==="CAROUSEL"?"Botão dos cartões":"Rótulo do botão","MB_EDIT_CTA")]:[]),...(["BUTTONS","LIST"].includes(d?.adFormat??"")?[opt("Botões / itens","MB_EDIT_ACTIONS")]:[]),...(d?.adFormat==="CAROUSEL"?[opt("Texto dos cartões","MB_EDIT_CARDS")]:[])]);
   case "EDIT_MEDIA":return show(prefix+"Qual alteração?",[...(d?.adFormat==="CAROUSEL"?[opt("Adicionar cartões","MB_ADD_MEDIA"),opt("Remover cartão","MB_REMOVE_MEDIA")]:[]),opt("Substituir mídia","MB_REPLACE_MEDIA")]);
   case "REMOVE":case "REPLACE_INDEX":return show(prefix+"Informe o número do cartão (1 a "+(d?.media?.length??0)+").");
   case "CARD_TEXTS":return show(prefix+"Envie "+(d?.media?.length??0)+" textos separados por |.");
   case "CTA_LABEL":return show(prefix+"Envie o novo rótulo do botão (até 20 caracteres).");
   case "CATEGORY":return show(prefix+"Qual a categoria do anúncio?",categoryOptions.map(c=>opt(c.label,"MB_CAT_"+c.id)));
   case "DATE":return show(prefix+(conversational?"Quando você gostaria que o anúncio fosse divulgado? Pode ser um dia ou um período.":"Qual dia ou período? Ex.: amanhã ou 01/12 a 05/12."));
   case "TIME":return show(prefix+(conversational?"Tem algum horário em mente? Pode ser um horário exato ou uma faixa.":"Qual horário? Ex.: 7h, 7h a 10h ou 7h, 18h."));
   case "PRICE":return show(prefix+(conversational?"Você prefere definir quanto quer investir ou me dizer quantas pessoas deseja alcançar, para eu estimar o valor?":"Como quer anunciar?"),[opt("Valor do investimento","MB_PRICE_BUDGET"),opt("Meta de pessoas","MB_PRICE_AUTO")]);
   case "BUDGET":return show(prefix+"Quanto deseja investir? Ex.: 150");
   case "PREF":return show(prefix+"Preferências opcionais",[opt("Localização","MB_PREF_GEO"),opt("Meta de pessoas","MB_PREF_REACH"),opt("Dia / horário","MB_PREF_DATE"),opt("Remover filtros","MB_PREF_CLEAR")]);
   case "GEO":return show(prefix+(conversational?"Quer divulgar em alguma cidade, bairro ou região específica, ou prefere não restringir a localização?":"Onde anunciar? (opcional)\nEx.: cidade: Gravataí; bairro: Centro; rua: Brasil. Informe apenas os campos que quiser."),[opt("Sem localização","MB_GEO_SKIP")]);
   case "REACH":return show(prefix+"Quantas pessoas quer alcançar? Ex.: 1000");
   case "TARGET":return show(prefix+"A distribuição usa grupos anônimos. Escolha localização ou meta de pessoas.",[opt("Localização","MB_PREF_GEO"),opt("Meta de pessoas","MB_PREF_REACH")]);
   case "FINAL_EDIT":return show(prefix+"O que quer ajustar?",[opt("Anúncio","MB_FINAL_CREATIVE"),opt("Investimento","MB_FINAL_PRICE"),opt("Dia / horário","MB_PREF_DATE"),opt(ctx.recurring?"Publicação única":"Publicações recorrentes","MB_RECURRENCE"),opt("Categoria","MB_FINAL_CATEGORY"),opt("Localização","MB_PREF_GEO")]);
   case "FINAL":{
    requireThat(d,"DRAFT_INCOMPLETE");
    if(d.approvedCreativeKey!==creativeKey()){step="REVIEW";return render("Revise o anúncio antes de confirmar.");}
    const slots=scheduleCandidates(d).filter(x=>time(x)>this.m.now()+hours(12));
   if(!slots.length){step="DATE";d.localTime=null;d.window=undefined;delete d.resolvedSlot;return render("Precisamos de pelo menos 12h de antecedência para organizar a publicação. Escolha uma nova data ou horário.");}
    let targetId:string|null=null;
    d.targetGroup=null;
    let estimate={cost:0,coverage:0,count:0};const auto=d.pricingMode==="AUTO";d.resolvedSlot=undefined;const cr=creative(),pricing=await this.m.pricingConfig(this.m.db);
    for(const slot of slots){const e=await this.m.estimateInventory({category:d.category!,geo:d.geo,scheduledAt:slot,targetId,desiredAudience:d.desiredAudience??(auto?1:undefined),budgetCents:auto?undefined:d.budgetCents??undefined,creative:cr});if(e.count&&(!d.desiredAudience||e.coverage>=d.desiredAudience)){estimate=e;d.resolvedSlot=slot;break;}}
    if(auto&&!estimate.count){requireThat(d.desiredAudience,"REACH_REQUIRED");estimate.cost=(pricing.version===2?quoteV2(d.desiredAudience,1000,0,pricingFactors(d.geo,time(slots[0]),this.m.now(),cr,1,1),pricing.parameters):quote(d.desiredAudience,d.geo,1000,0)).gross;estimate.coverage=0;}
    if(auto){d.budgetCents=estimate.cost;d.estimated=true;}else d.estimated=false;
    if(!d.resolvedSlot&&slots.length>1)d.resolvedSlot=slots[0];
    const recurring=ctx.recurring===true;
    if(recurring&&(slots.length<2||slots.length>30||d.window?.endTime)){step="FINAL_EDIT";return render("Para recorrência, informe de 2 a 30 horários exatos, sem intervalo flexível.");}
    if(recurring){d.resolvedSlot=slots[0];if(auto){let max=0;for(const slot of slots){const e=await this.m.estimateInventory({category:d.category!,geo:d.geo,scheduledAt:slot,desiredAudience:d.desiredAudience??1,creative:cr});if(e.coverage<(d.desiredAudience??1)){step="FINAL_EDIT";return render("Não há inventário suficiente em todos os horários. Altere a programação ou a meta.");}max=Math.max(max,e.cost);}d.budgetCents=max*slots.length;}}
    const p=draftPreview(d,this.m.now());if(!p.campaign){step="PRICE";return render("Revise as condições da campanha.");}
    const campaign=recurring?CampaignInput.parse({...p.campaign,recurringSlots:slots}):p.campaign;
    const code=randomBytes(4).toString("hex");
    const at=time(p.campaign.scheduledAt);
    const milheiro=pricing.version===2?quoteV2(1000,1000,0,pricingFactors(d.geo,at,this.m.now(),cr,0,1),pricing.parameters).centsPerThousand:quote(1000,d.geo,1000,0).gross;
    const msg=p.summary+"\nMilheiro de referência: "+brl(milheiro)+(recurring?"\nRecorrência: "+slots.length+" horários. Orçamento total dividido entre ocorrências; meta de alcance por horário.":"\nPublicação única dentro da janela escolhida.")+(auto?"\nValor estimado; alcance potencial, sem garantia de visualizações.":"")+"\n\nConfirmar pagamento antecipado de teste de "+brl(p.campaign.budgetCents)+"? Distribuição após pagamento. Saldo não utilizado será destinado à devolução."
    return show(prefix+msg+(conversational?"\n\nSe estiver de acordo, diga confirmar. Se quiser alterar algo, me conte.":""),[opt("Confirmar","confirmar "+code),opt("Editar","MB_FINAL_EDIT"),opt("Cancelar","MB_CANCEL")],true,{type:"CAMPAIGN",campaign,schedulePreference:scheduleLabel(d),scheduleSlots:slots,pricingVersion:pricing.version,targetId,maximizeBudget:!d.desiredAudience,upfront:true,creative:cr},code);
   }
   case "ADS":{const rows=await this.m.listCampaigns(await this.advertiser(a));ctx.rows=rows.map(r=>({id:r.id,title:r.title,status:campaignStatusLabel(r.status)}));return show(prefix+(rows.length?"Meus anúncios":"Você ainda não tem campanhas."),page(ctx.rows,"MB_CAM_",r=>r.title+" · "+r.status));}
   case "CAMPAIGN":{if(!active){step="ADS";return render();}const r=await this.m.report(await this.advertiser(a),active);if(ctx.showStored===true){try{await sendStored(active);}catch{notice="Não consegui exibir o anúncio. Use Ver anúncio para tentar novamente.";}delete ctx.showStored;}const elapsed=time(r.campaign.scheduled_at)<=this.m.now(),status=campaignStatusLabel(r.campaign.status,r.payment?.status);return show((notice?notice+"\n\n":"")+r.campaign.title+"\n"+status+"\nInvestimento: "+brl(r.campaign.budget_cents)+"\nPublicação: "+new Date(r.campaign.scheduled_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+(r.potentialAudience?"\nAlcance potencial: "+r.potentialAudience.toLocaleString("pt-BR"):"")+(r.payment?.unused_refund_cents?"\nSaldo para devolução: "+brl(r.payment.unused_refund_cents):"")+(elapsed&&!["COMPLETED","REFUNDED","REFUND_REVIEW","SCHEDULED"].includes(r.campaign.status)?"\nO horário da campanha já passou.":"")+"\n\nQuer editar algo?",[opt("Editar anúncio","MB_AD_EDIT"),...(!elapsed&&!["PAID","EXPIRED","LATE_PAYMENT_REFUND_REQUIRED","REFUNDED"].includes(r.payment?.status??"")&&!["EXPIRED","REFUND_REVIEW","REFUNDED","CANCELLED"].includes(r.campaign.status)?[opt("Ver Pix","MB_PIX")]:[]),...(!elapsed&&r.payment?.status==="PENDING"&&r.payment.local_demo?[opt("Simular pagamento","MB_SIM_PAY")]:[]),opt("Ver anúncio","MB_AD_VIEW"),opt("Atualizar","MB_STATUS")]);}
   case "DATA":{const profile=await this.advertiser(a);const stat=await one(this.m.db,"SELECT count(DISTINCT c.id)::int AS n,COALESCE(sum(p.amount_cents) FILTER(WHERE p.status='PAID'),0)::bigint AS paid FROM campaigns c LEFT JOIN payments p ON p.campaign_id=c.id WHERE c.advertiser_id=$1",[profile.id]);return show(prefix+"Campanhas: "+stat.n+"\nPagamentos de teste: "+brl(Number(stat.paid)));}
   case "GROUPS":{const gs=(await this.groups(a,i)).filter(g=>g.kind!=="COMMUNITY");ctx.rows=gs;return show(prefix+(gs.length?"Escolha um grupo":"Nenhum grupo administrável."),page(gs,"MB_GROUP_",g=>g.name+(g.selected?" ✓":""))); }
   case "GROUP":{const g=ctx.group;return show(prefix+g.name+" · "+g.members+" participantes",g.selected?[opt("Configurar grupo","MB_ENROLL"),opt("Remover seleção","MB_DESELECT")]:[opt("Cadastrar grupo","MB_SELECT")]);}
   case "GROUP_CONFIRM":{const code=randomBytes(4).toString("hex");return show(prefix+(ctx.action==="SELECT"?"Selecionar ":"Remover seleção de ")+ctx.group.name+"?",[opt("Confirmar","confirmar "+code)],true,{type:ctx.action,key:ctx.group.key},code);}
   case "ENROLL_CATEGORY":return show(prefix+"Categoria principal do grupo?",categoryOptions.map(c=>opt(c.label,"MB_CAT_"+c.id)));
   case "ENROLL_GEO":return show(prefix+"Localização do grupo (opcional). Ex.: país: Brasil; estado: RS; cidade: Gravataí; bairro: Centro.",[opt("Sem localização","MB_GEO_SKIP")]);
   case "ENROLL_DAYS":return show(prefix+"Quais dias aceita anúncios? Ex.: segunda, quarta, sexta.",[opt("Todos os dias","MB_ALL_DAYS")]);
   case "ENROLL_HOURS":return show(prefix+"Horário permitido para anúncios? Ex.: 8h a 20h.",[opt("Qualquer horário","MB_ALL_HOURS")]);
   case "ENROLL_APPROVAL":return show(prefix+"Como aprovar anúncios?",[opt("Pré-aprovação manual","MB_MANUAL"),opt("Automático","MB_AUTO")]);
   case "PIX_KEY":return show(prefix+"Informe sua chave Pix (CPF/CNPJ, e-mail, telefone +55 ou aleatória). Será armazenada criptografada. Não há transferência real neste sandbox.",await one(this.m.db,"SELECT admin_id FROM admin_pix_settings WHERE admin_id=$1",[a.id])?[opt("Usar chave cadastrada","MB_KEEP_PIX")]:[]);
   case "ENROLL_CONFIRM":{const code=randomBytes(4).toString("hex");return show(prefix+"Cadastrar/configurar "+ctx.group.name+"?\nRamo: "+ctx.category+"\nLocal: "+(Object.values(ctx.geo??{}).join(", ")||"Sem restrição")+"\nDias: "+ctx.days.map((n:number)=>["Dom","Seg","Ter","Qua","Qui","Sex","Sáb"][n]).join(", ")+"\nHorário: "+ctx.startHour+"h–"+ctx.endHour+"h\nAprovação: "+(ctx.autoApprove?"Automática":"Manual")+(conversational?"":"\nPix cadastrado · sandbox"),[opt("Confirmar","confirmar "+code)],true,{type:"ENROLL",key:ctx.group.key,category:ctx.category,geo:ctx.geo,days:ctx.days,startHour:ctx.startHour,endHour:ctx.endHour,autoApprove:conversational?false:ctx.autoApprove},code);}
   case "INVENTORY":{const rows=await this.m.listDestinations(a);ctx.rows=rows;return show(prefix+(rows.length?"Espaços cadastrados":"Nenhum espaço cadastrado."),page(rows,"MB_INV_",r=>r.name+" · "+r.state));}
   case "INV_DETAIL":{const row=ctx.destination,r=await this.m.rule(this.m.db,row.id);ctx.rules=r?.rules;return show(prefix+row.name+" · "+row.state+(r?"\nHorário: "+r.rules.startHour+"h–"+r.rules.endHour+"h\nLimite semanal: "+r.rules.weeklyLimit+"\nRepasse mínimo: "+brl(r.rules.minPayoutCents):""),[opt("Editar regras","MB_RULES"),opt("Pausar","MB_PAUSE")]);}
   case "RULES":return show(prefix+"Qual regra deseja alterar?",[opt("Horários","MB_RULE_HOURS"),opt("Dias da semana","MB_RULE_DAYS"),opt("Limite semanal","MB_RULE_LIMIT"),opt("Repasse mínimo","MB_RULE_MIN")]);
   case "RULE_HOURS":return show(prefix+"Informe faixa horária em horas inteiras. Ex.: 8h a 20h.");
   case "RULE_DAYS":return show(prefix+"Dias permitidos: 0=domingo, 1=segunda, ..., 6=sábado. Ex.: 1,2,3,4,5.");
   case "RULE_LIMIT":return show(prefix+"Anúncios por semana (1 a 7).");
   case "RULE_MIN":return show(prefix+"Repasse mínimo por anúncio em reais (0 para sem mínimo).");
   case "RULE_CONFIRM":{const code=randomBytes(4).toString("hex");return show(prefix+"Confirmar regras?\nDias: "+ctx.rules.days.join(", ")+"\nHorário: "+ctx.rules.startHour+"h–"+ctx.rules.endHour+"h\nLimite semanal: "+ctx.rules.weeklyLimit+"\nRepasse mínimo: "+brl(ctx.rules.minPayoutCents),[opt("Confirmar","confirmar "+code)],true,{type:"RULES",id:ctx.destination.id,rules:Rules.parse(ctx.rules)},code);}
   case "PAUSE_CONFIRM":{const code=randomBytes(4).toString("hex");return show(prefix+"Pausar "+ctx.destination.name+"?",[opt("Confirmar","confirmar "+code)],true,{type:"PAUSE",id:ctx.destination.id},code);}
   case "OFFERS":{
    if(!conversational){step="ADMIN";return render("Os pedidos de aprovação chegam automaticamente nesta conversa.");}
    const rows=await offers();ctx.rows=rows.map(r=>({id:r.id,title:r.title,group_name:r.group_name,admin_cents:r.admin_cents}));
    return show(prefix+(rows.length?"Estas são as propostas disponíveis para você. Qual deseja revisar?":"Você não tem propostas pendentes. Avisarei quando receber uma nova."),page(ctx.rows,"MB_OFFER_",r=>r.title+" · "+r.group_name+" · "+brl(r.admin_cents)));
   }
   case "OFFER_DETAIL":{
    const r=(await offers()).find(r=>r.id===ctx.offerId);if(!r){step="OFFERS";return render("A proposta não está mais disponível.");}
    return show(prefix+r.title+" · "+r.group_name+"\nRepasse previsto: "+brl(r.admin_cents)+" (demonstrativo)\nPublicação: "+new Date(r.slot_at).toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})+"\n\n"+String(r.content?.text??"").slice(0,1800)+"\n\nQuer aprovar, recusar ou solicitar alterações?",[opt("Aprovar","MB_OFFER_APPROVE"),opt("Recusar","MB_OFFER_REJECT"),opt("Pedir alterações","MB_OFFER_CHANGE")]);
   }
   case "OFFER_CONFIRM":{
    const r=(await offers()).find(r=>r.id===ctx.offerId);if(!r){step="OFFERS";return render("A proposta não está mais disponível.");}
    const decision=z.enum(["APPROVE","REJECT","CHANGE"]).parse(ctx.offerDecision),code=randomBytes(4).toString("hex");
    return show(prefix+"Confirma "+({APPROVE:"aprovar",REJECT:"recusar",CHANGE:"pedir alterações em"}[decision])+" a proposta "+r.title+" para "+r.group_name+"?",[opt("Confirmar","confirmar "+code)],true,{type:"OFFER_DECISION",id:r.id,decision},code);
   }
   case "BALANCE":{const balance=await this.m.earnings(a),has=!!await one(this.m.db,"SELECT admin_id FROM admin_pix_settings WHERE admin_id=$1",[a.id]);const paid=await one(this.m.db,"SELECT COALESCE(sum(amount_cents),0)::int AS n FROM payouts WHERE admin_id=$1 AND status=\'SANDBOX_PAID\'",[a.id]);return show(prefix+"Recebimentos de teste\nGanhos: "+brl(balance.earnedCents)+"\nDisponível: "+brl(balance.availableCents)+"\nRepasses simulados: "+brl(paid.n)+"\nChave Pix: "+(has?"Cadastrada":"Não cadastrada"),[opt(has?"Alterar chave Pix":"Cadastrar chave Pix","MB_PIX_KEY")]);}
   default:step=role==="ADMIN"?"ADMIN":role==="ADVERTISER"?"ADV":"ROOT";return render();
  }
 };
 try{
  // Disclose AI before sending content to a model. A subsequent request
  // to use the disclosed assistant opts in; explicit opt-out stays available.
  if(conversational&&!preference&&!ctx.llmNotice){
   ctx.llmNotice=true;if(request&&rememberAgentInput(request))ctx.initialRequest=request;
   return show("Oi! Sou o MarkBot, seu assistente de anúncios. Como posso te ajudar hoje?\n\nUso IA neste atendimento. Ao continuar, você autoriza esse uso (https://markbot-one.vercel.app/politica-de-privacidade). Se preferir, diga continuar sem IA.",[],false,s?.pending??null,s?.pending_code??null);
  }
  if(conversational&&!preference&&ctx.llmNotice&&!["mb_ai_off","desativar ia","modo deterministico","continuar sem ia"].includes(q)){
   if(!q||["sair","encerrar","parar","cancelar","nao aceito","nao autorizo","nao quero"].includes(q)){delete ctx.llmNotice;delete ctx.initialRequest;return show("Tudo bem. Quando quiser conversar, é só me chamar.",[],false,s?.pending??null,s?.pending_code??null);}
   await this.m.db.query("INSERT INTO ai_flow_preferences(admin_id,identity_hash,enabled) VALUES($1,$2,true) ON CONFLICT(admin_id,identity_hash) DO UPDATE SET enabled=true,updated_at=now()",[a.id,i]);
   aiMode=true;delete ctx.llmNotice;if(ctx.initialRequest&&/^(?:sim|aceito|pode continuar|vamos la|ok)$/.test(q)){request=ctx.initialRequest;q=norm(request);}delete ctx.initialRequest;
  }
  if(this.c.officialConversationChannel&&step==="ROOT"&&!s?.pending&&/^(?:oi|ola|bom dia|boa tarde|boa noite|e ai|tudo bem)[.!?]*$/.test(q))return show("Oi! Sou o MarkBot, seu assistente de anúncios. Como posso te ajudar hoje?",[],false);
  // The draft is authoritative. Typed answers and explicit constraints must
  // not be reclassified as questions or overwritten by stale model history.
  if(conversational&&d&&role==="ADVERTISER"&&!s?.pending&&!fromReaction&&!mapped&&!incomingMedia.length){
   const currentQuestion=norm(ctx.agentQuestion??"");
   const expectsBudget=step==="BUDGET"||step==="PRICE"||step==="AGENT"&&/\b(?:orcamento|investimento|valor)\b/.test(currentQuestion);
   const budget=expectsBudget?parseReais(request):/^r\$\s*\d/i.test(request)?parseReais(request):null;
   const reach=/^(\d{1,7})\s*(?:pessoas|participantes)$/.exec(q)??(step==="REACH"?/^(\d{1,7})$/.exec(q):null);
   const category=categoryInput(request),date=step==="DATE"||step==="AGENT"&&/^dia \d{1,2}$/.test(q)?dateInput(request,this.m.now()):null;
   const clock=step==="TIME"?timeInput(request):null;
   const onlyCopy=copyOnlyRequest(request);
   if(budget||reach&&Number(reach[1])>0&&Number(reach[1])<=1000000||category||date||clock||onlyCopy){
    if(budget){d.budgetCents=budget;d.pricingMode="BUDGET";delete d.resolvedSlot;}
    if(reach&&Number(reach[1])>0&&Number(reach[1])<=1000000){d.desiredAudience=Number(reach[1]);d.pricingMode=d.budgetCents?"BUDGET":"AUTO";delete d.resolvedSlot;}
    if(category)d.category=category;
    if(date){d.date=date.date;d.window={...d.window,endDate:date.endDate};delete d.resolvedSlot;}
    if(clock){d.localTime=clock.localTime;d.window={endDate:d.window?.endDate,...clock.window};delete d.resolvedSlot;}
    if(onlyCopy){const previous=d.buttonPlan?.find(b=>b.type==="COPY"),literal=/(?:cupom|código)\s*(?:é|:|=)\s*([A-Z0-9_-]{2,80})(?=[.!,;\s]|$)/i.exec(request)?.[1],code=literal??previous?.code??d.ctaCopyCode;if(d.adFormat!=="CTA")changeFormat("CTA");d.buttonPlan=[{type:"COPY",label:previous?.label??"Copiar cupom",code:code??null,url:null}];delete d.link;delete d.ctaCopyCode;delete d.actions;delete d.previewKey;delete d.approvedCreativeKey;delete ctx.needsPurchaseCTA;delete ctx.formatLocked;}
    ctx.agentHistory=[...(ctx.agentHistory??[]),request].slice(-12);delete ctx.agentQuestion;
    const next=nextCreative();step=next!=="REVIEW"||d.approvedCreativeKey!==creativeKey()?next:afterCreative();
    return render();
   }
  }
  let guidance:Awaited<ReturnType<typeof guideTurn>>=null;
  if(conversational&&d&&!fromReaction&&!mapped&&!incomingMedia.length&&/^(?:revisar|(?:me )?mostr[ae] (?:a )?previa(?: de novo| novamente)?|(?:reenvie|mande|envie) (?:a )?previa(?: de novo| novamente)?|(?:a previa )?nao apareceu|nao consegui ver(?: a previa)?)[.!?]*$/.test(q)&&nextCreative()==="REVIEW"){
   delete d.previewKey;await showPreview();if(s?.pending)return show("Reenviei a prévia. Seu pedido continua aguardando a mesma confirmação.",choices.filter(c=>!c.id.startsWith("MB_BACK_")),true,s.pending,s.pending_code);step="REVIEW";return render();
  }
  if(conversational&&d?.buttonPlan?.length&&!s?.pending&&!mapped){const code=/^copiar:\s*/i.exec(request),url=httpsInput(request);const missing=d.buttonPlan.filter(b=>code?b.type==="COPY"&&!b.code:url?b.type==="URL"&&!b.url:false);if(missing.length===1&&(code||url)){const value=code?request.slice(code[0].length):url!;if(!value.trim()||value.length>2048)return render("Informe o conteúdo válido, com até 2.048 caracteres.");if(code)missing[0].code=value;else missing[0].url=value;delete d.previewKey;delete d.approvedCreativeKey;step=nextCreative();return render();}}
  if(conversational&&!fromReaction&&!s?.pending&&!ctx.editSource&&!incomingMedia.length&&["ROOT","ADV","ADMIN","FORMATS","AGENT","RESUME"].includes(step)&&startCampaignRequest(request)){
   role="ADVERTISER";
   if(d&&(d.text||d.media?.length||d.budgetCents||d.desiredAudience||d.date||d.localTime||d.category||Object.keys(d.geo??{}).length||d.adFormat)){step="RESUME";return render();}
   d=d??fresh();ctx={agent:aiMode,agentOperation:"CREATE_AD",agentHistory:[]};step="FORMATS";return render();
  }
  // Critical amounts are parsed locally only when the user explicitly requests
  // a single-field correction. This invalidates the old confirmation, not pays it.
  if(conversational&&aiMode&&d&&s?.pending?.type==="CAMPAIGN"&&step==="FINAL"){
   const correction=/^(?:por favor[, ]+)?(?:altere|mude|troque|ajuste|corrija|aumente|reduza)\s+(?:o\s+|a\s+)?(?:orçamento|orcamento|investimento|verba)\s+(?:para|pra)\s*(R\$\s*)?([\d.,]+)(?:\s+reais)?(?:[, ]+por favor)?[.!]?$/i.exec(request);
   const cents=correction?parseReais(correction[2]):null;
   if(cents){d.budgetCents=cents;d.pricingMode="BUDGET";delete d.resolvedSlot;return render("Atualizei o orçamento. Confira o novo valor antes de confirmar.");}
  }
  const directCommand=/^(?:mb_|__|confirmar\b|markbot\b)|^(?:sair|encerrar|parar|menu|trocar perfil|voltar|cancelar|status|pix|simular pagamento|ativar ia|desativar ia|modo ia|modo deterministico|status ia|continuar manualmente|continuar sem ia|aprovar|recusar|pedir alteracoes|sou anunciante|anunciante(?: \(ia\))?|sou administrador|administrador(?: \(ia\))?|admin)$/i;
  if(conversational&&d&&step==="LINK"&&d.adFormat==="CTA"&&!s?.pending){
   const copy=/^copiar(?:\s*:\s*|\s+)(.+)$/i.exec(request),old=d.buttonPlan?.find(b=>b.type==="COPY"),previous=old?.code??d.ctaCopyCode;
   if(q==="copiar"||copy||old&&!old.code&&/^[\w-]{2,80}$/.test(request)){
    const code=(copy?.[1]??(q==="copiar"?null:request))?.replace(/^["“']|["”']$/g,"");
    if(code&&previous&&d.text)d.text=d.text.split(previous).join(code);
    d.buttonPlan=[{type:"COPY",label:old?.label??"Copiar cupom",code:code??null,url:null}];delete d.link;delete d.ctaCopyCode;delete d.previewKey;delete d.approvedCreativeKey;step=nextCreative();return render();
   }
  }
  if(conversational&&aiMode&&!mapped&&!fromReaction&&!isOk&&!(step==="REVIEW"&&creativeOk)&&!directCommand.test(q)&&!["PIX_KEY","CARD_LINK","CARD_LABEL","CARD_EDIT_LINK","CARD_EDIT_LABEL"].includes(step)&&request.length&&rememberAgentInput(request)&&!/^copiar:/i.test(request)){
   guidance=await guideTurn(this.provider,request,role,step,d??{},choices.map(c=>c.label),ctx.agentHistory??[],this.m.now(),(d?.media??[]).map(m=>m.kind));
   if(!await this.enabled(a,i)||!this.connected(a,i))return;
   const answer=guidance?.reply&&!/MB_|confirmar [a-f0-9]{8}|https?:\/\/|R\$\s*\d|\b(?:geoAny|budgetCents|desiredAudience|buttonPlan|configurei|aprovei|paguei|publiquei|criei a campanha|pagamento confirmado)\b/i.test(guidance.reply)?guidance.reply:"";
   const explicitEdit=/\b(?:mude|troque|altere|corrija|ajuste|prefiro|alterar|editar|aumente|reduza|adicione|inclua|coloque|remova|retire|exclua)\b/.test(q)||guidance?.intent==="EDIT_AD"&&!!guidance.campaignPatch;
   const pendingQuestion=!!s?.pending&&!explicitEdit;
   const specificPreview=!!guidance?.campaignPatch&&(!!guidance.campaignPatch.buttonPlan?.length||!!guidance.campaignPatch.exampleText);
   const accountRead=!!guidance?.intent&&["LIST_ADS","AD_DATA","VIEW_AD","STATUS","GROUPS","BALANCE","OFFERS","INVENTORY"].includes(guidance.intent)&&!/^como\b/.test(q);
   if(guidance&&((!accountRead&&!specificPreview&&(guidance.kind==="QUESTION"||guidance.kind==="EXAMPLES"))||pendingQuestion)){
    if((guidance?.kind==="EXAMPLES"||/\b(?:mostr\w*|ver|envi\w*)\b.*\bexemplos\b/.test(q))&&typeof this.c.previewModels==="function")await this.c.previewModels(a,i,"Exemplos de formatos do MarkBot",()=>this.enabled(a,i));
    // An informational turn does not alter a draft, confirmation or payment.
    return show(answer||(pendingQuestion?"Seu pedido continua aguardando confirmação. Nenhuma operação foi executada.":"Posso mostrar as opções e ajudar a escolher. Conte o que você pretende fazer."),choices.filter(c=>!c.id.startsWith("MB_BACK_")),!!choices.find(c=>c.id.startsWith("MB_BACK_")),s?.pending??null,s?.pending_code??null);
   }
   if(!guidance){if(rememberAgentInput(request))ctx.retryRequest=request;return show("Estou com dificuldade para responder agora. Seus dados continuam salvos. Quando quiser, diga tentar novamente que retomo seu último pedido.",choices.filter(c=>!c.id.startsWith("MB_BACK_")),!!choices.find(c=>c.id.startsWith("MB_BACK_")),s?.pending??null,s?.pending_code??null);}
   delete ctx.retryRequest;
   // A model must never describe an operation as completed before the
   // authoritative read/write. The server's next question is the source of truth.
   conversationalReply="";
   if(guidance.role&&step==="ROOT"&&!guidance.intent&&!d){role=guidance.role;step=role==="ADMIN"?"ADMIN":"ADV";return render();}
  }
  if(conversational&&aiMode&&d&&role==="ADVERTISER"&&!s?.pending){ctx.agent=true;ctx.agentOperation="CREATE_AD";}
  if(["mb_ai_on","mb_ai_off","ativar ia","desativar ia","modo ia","modo deterministico","status ia","continuar sem ia"].includes(q)){
   if(q==="status ia")return void await this.reply(a,i,aiMode?"Modo IA ativo.":"Modo determinístico ativo.");
   const enable=["mb_ai_on","ativar ia","modo ia"].includes(q);
   if(enable&&!aiAvailable())return void await this.reply(a,i,"IA indisponível. Modo determinístico ativo.");
   await this.m.db.query("INSERT INTO ai_flow_preferences(admin_id,identity_hash,enabled) VALUES($1,$2,$3) ON CONFLICT(admin_id,identity_hash) DO UPDATE SET enabled=excluded.enabled,updated_at=now()",[a.id,i,enable]);aiMode=enable;
   const notice=enable?"IA ativada. Pedidos de criação e interpretação poderão ser enviados ao provedor configurado. Desative com 'desativar IA'.":"IA desativada. Atendimento sem IA.";
   // A switch must never recreate a pending confirmation or reset a draft.
   if(!s||step==="ROOT")return render(notice);
   if(!enable&&step==="AGENT"){delete ctx.agentQuestion;step=nextCreative();return render(notice);}
   return void await this.reply(a,i,notice);
  }
  if(["mb_agent_manual","continuar manualmente"].includes(q)&&step==="AGENT"&&d){delete ctx.agentQuestion;delete ctx.purchaseViaInstagramOffered;ctx.agent=false;step=nextCreative();return render("Continuaremos pelo formulário.");}
  const explicitFormat=(["FORMATS","REVIEW","EDIT","AGENT","DATE","TIME","PRICE","GEO","BUDGET","REACH"].includes(step)||/^(?:quero|prefiro|mude|troque|transforme|converta|escolho)\b/.test(q))?formatFromRequest(request):null;
  if(aiMode&&role==="ADVERTISER"&&d&&explicitFormat&&d.adFormat!==explicitFormat&&!s?.pending&&!ctx.editSource&&!fromReaction&&(!mapped||step==="FORMATS")){
   const previous=d.adFormat;
   if(previous||ctx.agent){ctx.agent=true;ctx.agentOperation="CREATE_AD";changeFormat(explicitFormat);ctx.formatLocked=explicitFormat;step=nextCreative();return render(explicitFormat==="CAROUSEL"&&previous?"Vamos transformar o anúncio em carrossel. Mantive os dados que podemos reaproveitar.":"");}
  }
  // Explicit creative corrections must not be swallowed by the active question or approval menu.
  if(aiMode&&ctx.agent&&d?.adFormat==="CTA"&&d.link&&/\b(?:link|url|instagram)\b/.test(q)&&!mapped&&!fromReaction){
   const removeDuplicate=/\b(?:tir\w*|remov\w*|retir\w*|exclu\w*|apag\w*|sem|nao)\b/.test(q)&&/\b(?:texto|legenda|post|corpo|descricao|anuncio|mensagem)\b/.test(q)||/\b(?:so|somente|apenas|unicamente|exclusivamente)\s+(?:no|em|dentro do)\s+botao\b/.test(q);
   const keepDuplicate=/\b(?:tanto no texto quanto no botao|no texto e no botao|na legenda e no botao|nos dois lugares)\b/.test(q);
   if(removeDuplicate||keepDuplicate){
    ctx.keepCtaUrlInText=!removeDuplicate&&keepDuplicate;
    if(ctx.keepCtaUrlInText&&!d.text.includes(d.link)){const suffix="\n"+d.link;d.text=d.text.slice(0,1800-suffix.length)+suffix;d.title=d.text.slice(0,120);}
    normalizeAgentCreative();delete d.previewKey;delete d.approvedCreativeKey;delete ctx.agentQuestion;step=nextCreative();return render();
   }
  }
  const navSteps=["ROOT","ADV","ADMIN","GROUPS","GROUP","INVENTORY","INV_DETAIL","ADS","CAMPAIGN","BALANCE","DATA","RULES","OFFERS"];
  const adminFields=["ENROLL_CATEGORY","ENROLL_GEO","ENROLL_DAYS","ENROLL_HOURS","ENROLL_APPROVAL","RULE_DAYS","RULE_HOURS","RULE_LIMIT","RULE_MIN"];
  const knownNavigation=/^(?:sou |eu sou )?(?:anunciante|admin|administrador(?: de grupos?)?)$|^(?:meus anuncios|minhas campanhas|meus grupos|saldo|propostas|espacos cadastrados|meus dados|status|editar|retomar anuncio|quero anunciar|anunciar|criar anuncio|novo anuncio|nova campanha|menu|voltar|sair|cancelar|parar|encerrar|trocar perfil|revisar|recebimentos|0)$/;
  if(aiMode&&!mapped&&!fromReaction&&!isOk&&!s?.pending&&!/^MB_|^__|^confirmar\b/i.test(request)&&!knownNavigation.test(q)&&!campaignRequest(request)&&!creativeRequest(request)&&(
   (navSteps.includes(step)&&(!!guidance?.intent||/\b(?:anuncio|anuncios|campanha|campanhas|grupo|grupos|administrador|anunciante|regras|saldo|recebimentos|propostas|inventario|pausar|cadastrar|configurar)\b/.test(q)))||role==="ADMIN"&&adminFields.includes(step)
  )){
   const fields=guidance&&(guidance.intent||guidance.category||guidance.geo||guidance.days||guidance.startHour!=null||guidance.endHour!=null||guidance.weeklyLimit!=null)?guidance:await operationTurn(this.provider,request,role,step,{intent:ctx.agentOperation,groupName:ctx.group?.name,category:ctx.category,geo:ctx.geo,days:ctx.days,startHour:ctx.startHour,endHour:ctx.endHour,autoApprove:ctx.autoApprove,rules:ctx.rules});
   if(!await this.enabled(a,i)||!this.connected(a,i))return;
   if(fields){
    if(fields.intent&&navSteps.includes(step)){
     const intent=fields.intent,wantedRole=operationRole(intent);
     if(fields.role&&fields.role!==wantedRole){step="ROOT";return render("Qual perfil deseja usar?");}
     if(d&&wantedRole!=="ADVERTISER"){step="RESUME";role="ADVERTISER";return render("Você tem um anúncio em andamento. Retome ou cancele antes de trocar de perfil.");}
     role=wantedRole;
     if(intent==="CREATE_AD"){if(d){step="RESUME";return render();}d=fresh();ctx={agent:true,agentOperation:intent,agentHistory:[]};step="FORMATS";}
     else if(intent==="LIST_ADS"||intent==="AD_DATA"||intent==="GROUPS"||intent==="BALANCE"||intent==="OFFERS"||intent==="INVENTORY"){
      ctx={page:0,agentOperation:intent};step=({LIST_ADS:"ADS",AD_DATA:"DATA",GROUPS:"GROUPS",BALANCE:"BALANCE",OFFERS:"OFFERS",INVENTORY:"INVENTORY"} as Record<string,string>)[intent];return render();
     }else if(intent==="ENROLL_GROUP"||intent==="DESELECT_GROUP"){
      ctx={agentOperation:intent,page:0};mergeEnrollment(ctx,fields);
      const groups=(await this.groups(a,i)).filter(g=>g.kind!=="COMMUNITY"),matches=fields.groupName?groups.filter(g=>norm(g.name)===norm(fields.groupName!)):[];
      if(matches.length!==1){step="GROUPS";return render(fields.groupName?"Escolha o grupo correto.":"Qual grupo deseja "+(intent==="ENROLL_GROUP"?"cadastrar?":"remover?"));}
      ctx.group=matches[0];if(intent==="DESELECT_GROUP"){ctx.action="DESELECT";step="GROUP_CONFIRM";return render();}
      if(!ctx.group.selected){ctx.action="SELECT";step="GROUP_CONFIRM";return render();}
      step=enrollmentNext()??nextEnrollment(ctx);return render();
     }else if(intent==="EDIT_RULES"||intent==="PAUSE_GROUP"){
      const rows=await this.m.listDestinations(a),matches=fields.groupName?rows.filter(r=>norm(r.name)===norm(fields.groupName!)):[];
      ctx={agentOperation:intent,rulePatch:rulePatch(fields),page:0};
      if(matches.length!==1){step="INVENTORY";return render("Qual espaço cadastrado deseja alterar?");}
      ctx.destination=matches[0];
      if(intent==="PAUSE_GROUP"){step="PAUSE_CONFIRM";return render();}
      const r=await this.m.rule(this.m.db,ctx.destination.id);const merged=Rules.safeParse({...r?.rules,...ctx.rulePatch});if(merged.success&&Object.keys(ctx.rulePatch).length){ctx.rules=merged.data;step="RULE_CONFIRM";return render();}
      step="INV_DETAIL";return render();
     }else if(intent==="VIEW_AD"||intent==="EDIT_AD"||intent==="STATUS"){
      const rows=await this.m.listCampaigns(await this.advertiser(a)),matches=fields.campaignName?rows.filter(r=>norm(r.title)===norm(fields.campaignName!)):[];
      ctx={agentOperation:intent,page:0};
      if(matches.length===1)active=matches[0].id;
      else if(fields.campaignName||!active){step="ADS";return render("Qual anúncio deseja consultar?");}
      step="CAMPAIGN";if(intent==="EDIT_AD")q="mb_ad_edit";else{ctx.showStored=intent==="VIEW_AD";return render();}
     }
    }else if(role==="ADMIN"&&adminFields.includes(step)){
     if(step.startsWith("ENROLL_")){const before=JSON.stringify(ctx);mergeEnrollment(ctx,fields);if(before!==JSON.stringify(ctx)){ctx.agentOperation="ENROLL_GROUP";step=enrollmentNext()??nextEnrollment(ctx);return render();}}
     else {const patch=rulePatch(fields);if(Object.keys(patch).length){const merged=Rules.safeParse({...ctx.rules,...patch});if(merged.success){ctx.rules=merged.data;step="RULE_CONFIRM";return render();}}}
    }else if(fields.role&&step==="ROOT"){role=fields.role;step=role==="ADMIN"?"ADMIN":"ADV";return render();}
   }
  }
  const freeBrief=role==="ADVERTISER"&&!!d&&step==="FORMATS"&&!formatFromRequest(request)&&!["modelos","ver exemplos"].includes(q)&&request.length>=12;
  const literalCardInput=step==="LINK"&&/^copiar:\s*/i.test(request)||d?.adFormat==="CAROUSEL"&&(step==="CARD_COUNT"&&(/^[2-5]$/.test(q)||carouselCountFromRequest(request)!==null)||step==="CARD_TEXT"&&request.length<=160&&!creativeRequest(request)&&!/^MB_|^__/i.test(request)||step==="CARD_LINK"&&!!httpsInput(request)||step==="CARD_LABEL"&&request.length<=20);
  if(conversational&&aiMode&&d&&role==="ADVERTISER"&&s?.pending?.type==="CAMPAIGN"&&guidance?.kind==="FLOW"&&(guidance.intent==="EDIT_AD"||/\b(?:mude|troque|altere|corrija|ajuste|prefiro|alterar|adicione|inclua|coloque|remova|retire|exclua)\b/.test(q))){ctx.agent=true;step="AGENT";}
  const agentStart=(campaignRequest(request)||freeBrief||guidance?.intent==="CREATE_AD"||!!guidance?.campaignPatch&&(!!guidance.campaignPatch.text||!!guidance.campaignPatch.buttonPlan?.length||!!guidance.campaignPatch.exampleText||!!guidance.campaignPatch.budgetCents))&&!ctx.editSource&&!s?.pending&&(!d||["ROOT","ADV","FORMATS","RESUME"].includes(step));
  if(aiMode&&!literalCardInput&&!mapped&&!fromReaction&&(!isOk||step==="AGENT")&&!(step==="REVIEW"&&creativeOk)&&!/^MB_|^confirmar\b/i.test(request)&&!["sair","encerrar","parar","menu","trocar perfil","voltar","volta","retornar","anterior","cancelar","status","pix","revisar","editar"].includes(q)&&(agentStart||ctx.agent&&role==="ADVERTISER"&&d&&["AGENT","FORMATS","TEXT","LINK","MEDIA","REVIEW","CATEGORY","DATE","TIME","GEO","PRICE","BUDGET","REACH","ACTIONS","CARD_COUNT","CARD_TEXT","CARD_LINK","CARD_LABEL","TARGET"].includes(step))){
   if(agentStart&&(!ctx.agent||!d)){if(d&&(d.text||d.media?.length)){step="RESUME";return render("Você já tem um rascunho. Retome ou inicie outro.");}d=d??fresh();role="ADVERTISER";ctx={agent:true,agentOperation:"CREATE_AD",agentHistory:[]};}
   if(d){
    const before=JSON.stringify([d.text,d.adFormat,d.media,d.link,d.ctaLabel,d.ctaCopyCode,d.buttonPlan,d.actions,d.cardTexts,d.cardLinks,d.cardLabels,d.carouselCount]),history=(ctx.agentHistory??[]) as string[];
    if(agentStart||campaignRequest(request)){if(/\b(?:imagem|foto)\b/.test(q))ctx.expectedMedia="IMAGE";else if(/\bvideo\b/.test(q))ctx.expectedMedia="VIDEO";if(/\binstagram\b/.test(q))ctx.needsInstagram=true;if(/\bcomprar agora\b/.test(q)){ctx.needsPurchaseCTA=true;d.adFormat="CTA";d.ctaLabel="Comprar agora";}}
    let mediaNotice="";
    if(incomingMedia.length){
     for(const item of incomingMedia.slice(0,1)){try{const file=await item.load();requireThat(await this.enabled(a,i)&&this.connected(a,i),"AI_CONSENT_REVOKED");const asset=await upload(this.m,await this.advertiser(a),file);requireThat(asset.kind===item.kind,"MEDIA_TYPE");d.media=[{kind:item.kind,ref:asset.ref}];if(!d.adFormat)d.adFormat=item.kind;mediaNotice="Mídia recebida. ";}catch{mediaNotice="Não consegui salvar a mídia. Envie novamente. ";}}
    }
    const acceptsInstagram=step==="AGENT"&&ctx.purchaseViaInstagramOffered&&ctx.instagramLink&&(creativeOk||/^(?:pode(?: usar)?|use|utilize|quero usar|vamos usar) (?:o |nosso |proprio )?instagram(?: mesmo)?[.!]?$/.test(q));
    if(acceptsInstagram&&!d.ctaCopyCode){d.link=ctx.instagramLink;ctx.purchaseDraftLink=d.link;delete ctx.purchaseViaInstagramOffered;}
    const turn=q==="__agent_media"||acceptsInstagram&&d.text?null:await campaignTurn(this.provider,request,history,d,this.m.now(),(d.media??[]).map(m=>m.kind),{lastQuestion:ctx.agentQuestion,instagramLink:ctx.instagramLink,purchaseViaInstagramOffered:!!ctx.purchaseViaInstagramOffered},guidance?.campaignPatch??undefined);
    if(!await this.enabled(a,i)||!this.connected(a,i))return;
    if(rememberAgentInput(request))ctx.agentHistory=[...history,request].slice(-12);
    if(turn){
     if(turn.text&&!turn.exampleText){d.text=turn.text;d.title=turn.text.slice(0,120);}
     if(turn.category)d.category=turn.category;
     if(turn.geo){d.geo={...d.geo,...turn.geo};ctx.geoAnswered=true;}if(turn.geoAny){d.geo={};ctx.geoAnswered=true;}
     if(turn.format&&(!ctx.formatLocked||ctx.formatLocked===turn.format)&&(!ctx.needsPurchaseCTA||turn.format==="CTA"||explicitFormat===turn.format)&&(!d.media?.length||["IMAGE","VIDEO","CTA","CAROUSEL"].includes(turn.format))){
      if(d.adFormat&&d.adFormat!==turn.format)changeFormat(turn.format);else d.adFormat=turn.format;
     }
     if(turn.actions&&["BUTTONS","LIST"].includes(d.adFormat??"")&&turn.actions.length<=(d.adFormat==="BUTTONS"?3:10)&&turn.actions.every(x=>x.length<=(d!.adFormat==="BUTTONS"?20:24))&&new Set(turn.actions).size===turn.actions.length)d.actions=turn.actions;
     if(d.adFormat==="CAROUSEL"){
      if(turn.carouselCount&&turn.carouselCount>=(d.media?.length??0)&&turn.carouselCount>=(d.cardTexts?.length??0))d.carouselCount=turn.carouselCount;
      if(turn.cardTexts?.length&&turn.cardTexts.length<=(d.carouselCount??5))d.cardTexts=turn.cardTexts;
      if(turn.cardLinks?.length&&turn.cardLinks.length<=(d.carouselCount??5))d.cardLinks=turn.cardLinks;
      if(turn.cardLabels?.length&&turn.cardLabels.length<=(d.carouselCount??5))d.cardLabels=turn.cardLabels;
     }
     if(turn.instagramLink)ctx.instagramLink=turn.instagramLink;
     if(d.adFormat!=="CAROUSEL"&&!d.buttonPlan?.length&&!d.ctaCopyCode&&turn.link&&(!ctx.needsPurchaseCTA||!ctx.instagramLink||turn.link!==ctx.instagramLink||acceptsInstagram||d.link===turn.link||/\b(?:usar|use|utilize|comprar pelo|compras pelo|compra pelo)\b.*\binstagram\b/.test(q)))d.link=turn.link;
     if(ctx.needsInstagram&&ctx.instagramLink&&d.text&&d.link!==ctx.instagramLink&&!d.text.includes(ctx.instagramLink)){const suffix="\nInstagram: "+ctx.instagramLink;d.text=d.text.slice(0,1800-suffix.length)+suffix;d.title=d.text.slice(0,120);}
     if(turn.buttonPlan?.length){if(d.adFormat!=="CTA")changeFormat("CTA");const old=d.buttonPlan??[];d.buttonPlan=turn.buttonPlan.map((b,n)=>{const prev=old.find(x=>x.type===b.type&&x.label===b.label)??(old[n]?.type===b.type?old[n]:undefined);return b.type==="URL"?{...b,url:b.url??prev?.url??null}:b.type==="COPY"?{...b,code:b.code??prev?.code??null}:b;});delete d.link;delete d.ctaCopyCode;delete d.ctaLabel;delete d.actions;delete ctx.needsPurchaseCTA;delete ctx.formatLocked;}
     if(turn.ctaCopyCode&&d.adFormat==="CTA"&&!d.buttonPlan?.length){d.ctaCopyCode=turn.ctaCopyCode;delete d.link;}
     if(turn.ctaLabel&&!d.buttonPlan?.length)d.ctaLabel=turn.ctaLabel;
     if(turn.targetGroup)d.targetGroup=null;
     if(turn.date){d.date=turn.date.date;d.window={...d.window,endDate:turn.date.endDate};delete d.resolvedSlot;}
     if(turn.time){d.localTime=turn.time.localTime;d.window={endDate:d.window?.endDate,...turn.time.window};delete d.resolvedSlot;}
     if(turn.budgetCents&&(!d.budgetCents||budgetFromRequest(request,true))){d.budgetCents=turn.budgetCents;d.pricingMode="BUDGET";}
     if(turn.desiredAudience&&!d.desiredAudience){d.desiredAudience=turn.desiredAudience;d.pricingMode=d.budgetCents?"BUDGET":"AUTO";}
    }
    if(before!==JSON.stringify([d.text,d.adFormat,d.media,d.link,d.ctaLabel,d.ctaCopyCode,d.buttonPlan,d.actions,d.cardTexts,d.cardLinks,d.cardLabels,d.carouselCount])){delete d.previewKey;delete d.approvedCreativeKey;}
    if(conversational&&turn?.exampleText&&!d.text){const plan=d.buttonPlan??[];const buttons=plan.map(b=>"[ "+b.label+" ] · "+(b.type==="REPLY"?"Resposta rápida":b.type==="URL"?"Link: "+(b.url??"a definir"):"Copiar: "+(b.code??"a definir")));const example=turn.exampleText.replace(/https?:\/\/[^\s]+/gi,"[link de exemplo]"),body=["*Prévia ilustrativa — não é uma campanha pronta*",example,...buttons].join("\n\n");if(typeof this.c.sendVisualPreview==="function"&&plan.length)await this.c.sendVisualPreview(a,i,example,plan,body,true);else await this.reply(a,i,body);step="AGENT";ctx.agentQuestion=turn.question&&!/MB_|confirmar [a-f0-9]{8}|https?:\/\//i.test(turn.question)?turn.question:"Gostou desse formato? Me conte o que deseja divulgar ou quanto pretende investir para eu adaptar a proposta.";return render();}
    if((turn||acceptsInstagram)&&d.adFormat==="CTA"&&ctx.needsPurchaseCTA&&ctx.instagramLink&&!d.link&&!d.ctaCopyCode&&d.text){
     d.link=ctx.instagramLink;ctx.purchaseDraftLink=d.link;delete ctx.purchaseViaInstagramOffered;delete ctx.agentQuestion;delete d.previewKey;delete d.approvedCreativeKey;
     step=nextCreative();return render();
    }
    if(turn&&ctx.needsInstagram&&!ctx.instagramLink){ctx.agentQuestion="Qual é o link do Instagram da loja?";step="AGENT";return render(mediaNotice+ctx.agentQuestion);}
    if(turn||acceptsInstagram){delete ctx.agentQuestion;delete ctx.purchaseViaInstagramOffered;}
    if(q==="__agent_media"&&ctx.agentQuestion){step="AGENT";return render(mediaNotice+ctx.agentQuestion);}
    if(!turn&&!acceptsInstagram&&q!=="__agent_media"){if(step==="AGENT"||agentStart){
     if(conversational&&guidance?.intent==="CREATE_AD"&&!d.text&&!d.media?.length&&!d.adFormat&&!d.budgetCents&&!d.date&&!d.localTime&&!d.category&&!d.desiredAudience&&!Object.keys(d.geo??{}).length&&startCampaignRequest(request)){step="FORMATS";return render();}
     if(conversational&&rememberAgentInput(request)){ctx.retryRequest=request;step="AGENT";return render("Ainda não consegui entender os detalhes. Pode me contar um pouco mais sobre o que deseja divulgar ou dizer tentar novamente?");}
     step="AGENT";return render((ctx.agentQuestion?"Ainda estou com seu rascunho. "+ctx.agentQuestion:mediaNotice+"Não consegui interpretar os detalhes agora. Pode tentar novamente?"));}}
    else {const next=nextCreative();if(step==="AGENT"||next!=="REVIEW"||!d.approvedCreativeKey||d.approvedCreativeKey!==creativeKey()){step=next;return render(mediaNotice.trim());}const after=afterCreative();if(after!==step){step=after;return render(mediaNotice.trim());}}
   }
  }
  if(aiMode&&!mapped&&!fromReaction&&!isOk&&!(step==="REVIEW"&&ctx.agent&&creativeOk)&&!(step==="PRICE"&&/\d/.test(request))&&!/^(?:sair|encerrar|parar|menu|trocar perfil|voltar|volta|retornar|anterior|cancelar|status|pix|quero ver pix|quero ver o pix|simular pagamento|meus anuncios|minhas campanhas|meus grupos|saldo|propostas|retomar anuncio|sou anunciante|anunciante|administrador|admin|quero anunciar|anunciar|criar anuncio|novo anuncio|nova campanha|0|revisar)$/.test(q)&&!(invoked!==undefined&&/^(?:quero anunciar|quero divulgar|crie um anuncio)\b/.test(q))){
   const interpreted=await normalizeInput(this.provider,step,request,choices,this.m.now());
   if(!await this.enabled(a,i)||!this.connected(a,i))return;
   if(interpreted){request=interpreted;q=norm(request);}
  }
  if(aiMode&&role==="ADVERTISER"&&d&&["TEXT","CARD_TEXT","CARD_EDIT_TEXT","REVIEW"].includes(step)&&creativeRequest(request)){
   if(step==="REVIEW"&&d.adFormat==="CAROUSEL")return render("Edite um cartão e peça à IA para ajustar seu texto.");
   const card=step==="CARD_TEXT"||step==="CARD_EDIT_TEXT",n=d.cardCursor??0;
   const proposal=await suggestText(this.provider,request,card?d.cardTexts?.[n]??"":d.text,card?160:1800);
   if(!await this.enabled(a,i)||!this.connected(a,i))return;
   if(!proposal)return render("Não consegui gerar o texto. Envie o texto manualmente ou tente novamente.");
   if(card){const texts=[...(d.cardTexts??[])];texts[n]=proposal;d.cardTexts=texts;syncCardTitle();step=step==="CARD_EDIT_TEXT"?nextCreative():"CARD_MEDIA";}
   else{d.text=proposal;d.title=proposal.slice(0,120);step=nextCreative();}
   delete d.previewKey;delete d.approvedCreativeKey;return render(card&&step==="CARD_MEDIA"?"Texto sugerido: "+proposal:undefined);
  }
  if(["sair","encerrar","parar"].includes(q)){await this.m.db.query("DELETE FROM ai_self_sessions WHERE admin_id=$1 AND identity_hash=$2",[a.id,i]);return void await this.reply(a,i,"Conversa encerrada.");}
  if(!q||q==="menu"||q==="trocar perfil"){if(ctx.editSource)d=null;role=null;step="ROOT";ctx={};return render();}
  if(q==="mb_role_adv"||/^(?:sou |eu sou )?anunciante(?: \(ia\))?$/.test(q)){if(ctx.editSource)d=null;role="ADVERTISER";step="ADV";ctx={};return render();}
  if(q==="mb_role_admin"||/^(?:sou |eu sou )?(?:admin|administrador(?: de grupos?)?)(?: \(ia\))?$/.test(q)){if(ctx.editSource)d=null;role="ADMIN";step="ADMIN";ctx={};return render();}
  if(q==="mb_cancel"||q==="cancelar"){if(ctx.editSource){d=null;ctx={};step="CAMPAIGN";return render("Edição cancelada.");}d=null;ctx={};step=role==="ADMIN"?"ADMIN":"ADV";return render("Rascunho cancelado.");}
  if(q.startsWith("mb_back_")||["voltar","volta","retornar","anterior"].includes(q)||q==="0"&&!literalZero){
   const back:Record<string,string>={ADV:"ROOT",ADMIN:"ROOT",FORMATS:"ADV",RESUME:"ADV",AGENT:"FORMATS",TEXT:"FORMATS",CARD_COUNT:"FORMATS",CARD_TEXT:"CARD_COUNT",CARD_MEDIA:"CARD_TEXT",CARD_LINK:"CARD_MEDIA",CARD_LABEL:"CARD_LINK",CARD_LABEL_INDEX:"EDIT",CARD_EDIT_LABEL:"CARD_LABEL_INDEX",CARD_LINK_INDEX:"EDIT",CARD_EDIT_LINK:"CARD_LINK_INDEX",CARD_EDIT_INDEX:"EDIT",CARD_EDIT_TEXT:"CARD_EDIT_INDEX",MEDIA:"TEXT",REPLACE:"REVIEW",LINK:"MEDIA",ACTIONS:"TEXT",REVIEW:"FORMATS",EDIT:"REVIEW",EDIT_MEDIA:"EDIT",REMOVE:"EDIT_MEDIA",REPLACE_INDEX:"EDIT_MEDIA",CARD_TEXTS:"EDIT",CTA_LABEL:"EDIT",CATEGORY:"REVIEW",DATE:"CATEGORY",TIME:"DATE",PRICE:"GEO",BUDGET:"PRICE",PREF:"PRICE",GEO:"TIME",REACH:"PRICE",TARGET:"PREF",FINAL:"PRICE",FINAL_EDIT:"PRICE",ADS:"ADV",CAMPAIGN:"ADS",DATA:"ADV",GROUPS:"ADMIN",GROUP:"GROUPS",GROUP_CONFIRM:"GROUP",ENROLL_CATEGORY:"GROUP",ENROLL_GEO:"ENROLL_CATEGORY",ENROLL_DAYS:"ENROLL_GEO",ENROLL_HOURS:"ENROLL_DAYS",ENROLL_APPROVAL:"ENROLL_HOURS",PIX_KEY:ctx.group?"ENROLL_APPROVAL":"BALANCE",ENROLL_CONFIRM:"PIX_KEY",INVENTORY:"ADMIN",INV_DETAIL:"INVENTORY",RULES:"INV_DETAIL",RULE_HOURS:"RULES",RULE_DAYS:"RULES",RULE_LIMIT:"RULES",RULE_MIN:"RULES",RULE_CONFIRM:"RULES",PAUSE_CONFIRM:"INV_DETAIL",OFFERS:"ADMIN",OFFER_DETAIL:"OFFERS",OFFER_CONFIRM:"OFFER_DETAIL",BALANCE:"ADMIN"};
   const oldStep=step;step=back[step]??"ROOT";if(d?.adFormat==="CAROUSEL"&&oldStep==="CARD_TEXT"&&(d.cardCursor??0)>0){d.cardCursor!--;step="CARD_LINK";}if(d?.adFormat==="CAROUSEL"&&oldStep==="LINK"){d.cardCursor=Math.max(0,(d.carouselCount??2)-1);step="CARD_MEDIA";}if(oldStep==="REVIEW"&&d?.adFormat==="CAROUSEL"){d.cardCursor=Math.max(0,(d.carouselCount??2)-1);step=ctx.cardLabelsRequired?"CARD_LABEL":"CARD_LINK";}else if(oldStep==="REVIEW")step=d?.adFormat==="CTA"?"LINK":d?.adFormat==="IMAGE"||d?.adFormat==="VIDEO"?"MEDIA":d?.adFormat==="BUTTONS"||d?.adFormat==="LIST"?"ACTIONS":"TEXT";if(oldStep==="EDIT"&&ctx.editSource){d=null;ctx={};step="CAMPAIGN";}if(step==="ROOT")role=null;if(step==="MEDIA"&&d?.adFormat==="CTA")step="TEXT";if(d)delete d.replaceIndex;return render();
  }
  if((/^confirmar [a-f0-9]{8}$/.test(q)||isOk)&&["FINAL","GROUP_CONFIRM","RULE_CONFIRM","PAUSE_CONFIRM","ENROLL_CONFIRM","OFFER_CONFIRM"].includes(step)){
   if(!validPending(step,role,s?.pending??null,s?.pending_code??null)){return render("A confirmação anterior não está mais disponível. Revise e confirme novamente.");}
   if(!isOk&&q!=="confirmar "+s.pending_code)return void await this.reply(a,i,"Esta confirmação não corresponde ao pedido atual.");
   if(s.pending.type==="CAMPAIGN"&&time(s.pending.campaign.scheduledAt)<=this.m.now()+hours(12)){step="DATE";return render(time(s.pending.campaign.scheduledAt)<=this.m.now()?"A data e o horário da campanha já passaram.":"O horário exige pelo menos 12h de antecedência.");}
   const claimed=await this.m.db.query("UPDATE ai_self_sessions SET pending=NULL,pending_code=NULL WHERE admin_id=$1 AND identity_hash=$2 AND pending_code=$3 RETURNING admin_id",[a.id,i,s.pending_code]);requireThat(claimed.rows.length,"CONFIRMACAO_JA_USADA");requireThat(await this.enabled(a,i)&&this.connected(a,i),"CONSENT_REVOKED");
   const p=s.pending;requireThat(role==="ADVERTISER"?p.type==="CAMPAIGN":["SELECT","DESELECT","RULES","PAUSE","ENROLL","OFFER_DECISION"].includes(p.type),"ROLE_ACTION_FORBIDDEN");
   if(p.type==="OFFER_DECISION"){const selected=(await offers()).find(r=>r.id===p.id);requireThat(selected,"OFFER_EXPIRED_OR_UNDELIVERED");const decision=z.enum(["APPROVE","REJECT","CHANGE"]).parse(p.decision);await this.m.decide(a,selected.id,decision);step="OFFERS";delete ctx.offerId;delete ctx.offerDecision;return render(decision==="APPROVE"?"Proposta aprovada.":decision==="REJECT"?"Proposta recusada.":"Solicitação de alterações registrada.");}
   if(p.type==="ENROLL"){
    const g=await this.c.selectedDestination(a,p.key);requireThat(g.members>0&&g.members<=100000&&g.kind!=="COMMUNITY","DESTINATION_UNAVAILABLE");const externalId="wa-sandbox:"+hash(g.id);const existing=await one(this.m.db,"SELECT id,admin_id FROM destinations WHERE external_id=$1",[externalId]);const preferences={categories:[p.category],days:p.days,startHour:p.startHour,endHour:p.endHour,autoApprove:p.autoApprove===true,extraReview:p.autoApprove!==true};let did:string;if(existing){did=existing.id;requireThat(existing.admin_id===a.id,"DUPLICATE_DESTINATION");await this.m.configureGroup(a,existing.id,p.category,p.geo,preferences);}else{const c=await this.m.createConnection(a);const created=await this.m.createDestination(a,{name:g.name.slice(0,120),kind:g.kind,externalId,category:p.category,geo:p.geo,members:g.members,mode:"SIMULATED",connectionId:c.id,rules:Rules.parse({weeklyLimit:7,minPayoutCents:0,...preferences})});did=created.id;}await this.m.activateConnectorGroup(a,did,externalId);step="GROUPS";return render(existing?"Grupo configurado.":"Grupo cadastrado e ativo no sandbox.");
   }
   const message=await this.execute(a,i,p);
   if(p.type==="SELECT"){ctx.group={...ctx.group,selected:true};step=enrollmentNext()??"ENROLL_CATEGORY";return render("Grupo selecionado.");}
   if(p.type==="CAMPAIGN"){active=/ID: ([0-9a-f-]{36})/i.exec(message)?.[1]??null;requireThat(active,"CAMPAIGN_NOT_CREATED");await this.m.db.query("INSERT INTO ai_checkout_intents(campaign_id,admin_id,identity_hash,max_cents,upfront) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING",[active,a.id,i,p.campaign.budgetCents,!!p.upfront]);d=null;step="CAMPAIGN";await save(s.last_reply_id);if(p.upfront){const notice=await this.checkout.deliver(a,i,active);return show(notice,[opt("Ver Pix","MB_PIX"),...(notice.startsWith("QR e código de simulação")?[opt("Simular pagamento","MB_SIM_PAY")]:[])]);}return render("Pedido registrado.");}
   step="ADMIN";return render(message.replace(/\nID: [0-9a-f-]{36}/i,""));
  }
  if(q==="mb_adv_new"||/^(?:(?:eu )?quero |gostaria de )?(?:criar (?:um )?anuncio|novo anuncio|nova campanha|anunciar)$/.test(q)||invoked!==undefined&&/^(?:quero anunciar|quero divulgar|crie um anuncio)\b/.test(q)){role="ADVERTISER";if(d){step="RESUME";return render();}d=fresh();step="FORMATS";ctx={};if(aiMode&&invoked!==undefined&&/^(?:quero anunciar|quero divulgar|crie um anuncio)\s+\S/.test(q)){const proposal=await suggestText(this.provider,request,"",1800);if(!await this.enabled(a,i)||!this.connected(a,i))return;if(proposal){d.text=proposal;d.title=proposal.slice(0,120);}}return render();}
  if(q==="mb_adv_list"||/^(?:meus anuncios|minhas campanhas)$/.test(q)){if(ctx.editSource)d=null;role="ADVERTISER";step="ADS";ctx={page:0};return render();}
  if(q==="mb_adv_data"||q==="meus dados"){role="ADVERTISER";step="DATA";return render();}
  if((q==="mb_adv_resume"||q==="retomar anuncio")&&d&&role==="ADVERTISER"){role="ADVERTISER";restoreDraftContext();step=nextCreative();if(step==="REVIEW"&&d.approvedCreativeKey===creativeKey())step=afterCreative();return render();}
  if(q==="mb_new_draft"&&role==="ADVERTISER"&&step==="RESUME"){d=fresh();ctx={};step="FORMATS";return render();}
  if(q==="mb_setup_groups"&&role==="ADVERTISER"&&step==="CAMPAIGN"){role="ADMIN";step="GROUPS";ctx={page:0};return render();}
  if((q==="mb_sim_pay"||q==="simular pagamento")&&role==="ADVERTISER"&&step==="CAMPAIGN"&&active){return render(await this.checkout.simulate(a,i,active));}
  if(q==="mb_ad_view"&&role==="ADVERTISER"&&step==="CAMPAIGN"&&active){ctx.showStored=true;return render();}
  if((q==="mb_ad_edit"||q==="editar")&&role==="ADVERTISER"&&step==="CAMPAIGN"&&active){
   const {profile,p,cr,kind}=await storedCreative(active),r=await this.m.report(profile,active);const editable=await this.m.canEditExisting(profile,active);
   if(d){step="CAMPAIGN";return render("Você já tem um rascunho em andamento. Conclua ou cancele o rascunho antes de editar outro anúncio.");}
   const local=new Date(r.campaign.scheduled_at),date=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(local),localTime=new Intl.DateTimeFormat("en-GB",{timeZone:"America/Sao_Paulo",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(local);
   d={...fresh(),title:r.campaign.title,text:cr.text,category:r.campaign.category,geo:r.campaign.geo,adFormat:kind,media:cr.media,link:cr.link,actions:cr.actions,cardTexts:kind==="CAROUSEL"?(cr.cardTexts??cr.media.map(()=>cr.text.slice(0,160))):undefined,cardLinks:kind==="CAROUSEL"?(cr.cardLinks??cr.media.map(()=>cr.link!)):undefined,cardLabels:cr.cardLabels,carouselCount:kind==="CAROUSEL"?cr.media.length:undefined,ctaLabel:cr.ctaLabel,ctaCopyCode:cr.ctaCopyCode,buttonPlan:cr.mixedButtons,date:editable?date:null,localTime:editable?localTime:null,budgetCents:editable?r.campaign.budget_cents:null,desiredAudience:editable&&!r.campaign.maximize_budget?r.campaign.desired_audience:null};
   ctx=editable?{editSource:active,editRevision:p.id}:{};
   step="EDIT";return render(editable?"Edite o conteúdo e confirme a nova prévia. Seu pagamento permanece o mesmo.":"O anúncio original está encerrado ou comprometido. Você pode editar uma cópia para uma nova campanha, sem alterar o original.");
  }
  if(q==="mb_status"||q==="status"){if(role==="ADVERTISER"&&active){step="CAMPAIGN";return render();}}
  if((q==="mb_pix"||/^(?:(?:quero|gostaria de|preciso) )?(?:ver|receber|copiar|reenviar|gerar|mostrar|consultar) (?:o )?pix$|^pix$/.test(q))&&(role==="ADVERTISER"&&["CAMPAIGN","ADS","ADV","DATA"].includes(step)||invoked!==undefined&&step==="ROOT")){role="ADVERTISER";if(!active||step==="ADS"){step="ADS";ctx={page:0};return render("Escolha o anúncio para ver o Pix.");}step="CAMPAIGN";const notice=await this.checkout.deliver(a,i,active,true);return show(notice,[...(notice.startsWith("QR e código de simulação")?[opt("Simular pagamento","MB_SIM_PAY")]:[]),opt("Atualizar","MB_STATUS")]);}
  if(q==="mb_next"||q==="mb_prev"){ctx.page=Math.max(0,Number(ctx.page??0)+(q==="mb_next"?1:-1));return render();}
  if(role==="ADMIN"){
   if(["mb_admin_groups","meus grupos"].includes(q)){step="GROUPS";ctx={page:0};return render();}
   if(["mb_admin_inv","espacos cadastrados"].includes(q)){step="INVENTORY";ctx={page:0};return render();}
   if(["mb_admin_offers","propostas"].includes(q)){if(conversational){step="OFFERS";ctx={page:0};return render();}step="ADMIN";return render("Os pedidos de aprovação chegam automaticamente nesta conversa.");}
   if(step==="OFFERS"&&/^mb_offer_\d+$/.test(q)){const selected=ctx.rows?.[Number(q.slice(9))];requireThat(selected,"INVALID_OFFER");ctx.offerId=selected.id;step="OFFER_DETAIL";return render();}
   if(step==="OFFER_DETAIL"&&["mb_offer_approve","mb_offer_reject","mb_offer_change","aprovar","recusar","pedir alteracoes"].includes(q)){ctx.offerDecision=({mb_offer_approve:"APPROVE",mb_offer_reject:"REJECT",mb_offer_change:"CHANGE",aprovar:"APPROVE",recusar:"REJECT","pedir alteracoes":"CHANGE"} as Record<string,string>)[q];step="OFFER_CONFIRM";return render();}
   if(["mb_admin_balance","saldo"].includes(q)){step="BALANCE";return render();}
   if(step==="GROUPS"&&/^mb_group_\d+$/.test(q)){ctx.group=ctx.rows?.[Number(q.slice(9))];requireThat(ctx.group,"INVALID_GROUP");if(ctx.agentOperation==="ENROLL_GROUP"){if(ctx.group.selected)step=enrollmentNext()??nextEnrollment(ctx);else{ctx.action="SELECT";step="GROUP_CONFIRM";}}else if(ctx.agentOperation==="DESELECT_GROUP"){ctx.action="DESELECT";step="GROUP_CONFIRM";}else step="GROUP";return render();}
   if(step==="GROUP"&&["mb_select","mb_deselect"].includes(q)){ctx.action=q==="mb_select"?"SELECT":"DESELECT";step="GROUP_CONFIRM";return render();}
   if(step==="GROUP"&&q==="mb_enroll"){step=enrollmentNext()??"ENROLL_CATEGORY";return render();}
   if(step==="ENROLL_CATEGORY"){const cat=categoryInput(request.replace(/^MB_CAT_/i,""));if(!cat)return render("Escolha uma categoria.");ctx.category=cat;step=enrollmentNext()??"ENROLL_GEO";return render();}
   if(step==="ENROLL_GEO"){const g=q==="mb_geo_skip"?{}:geoInput(request);if(!g)return render("Localização inválida.");ctx.geo=g;step=enrollmentNext()??"ENROLL_DAYS";return render();}
   if(step==="ENROLL_DAYS"){const days=q==="mb_all_days"?[0,1,2,3,4,5,6]:daysInput(request);if(!days)return render("Dias inválidos.");ctx.days=days;step=enrollmentNext()??"ENROLL_HOURS";return render();}
   if(step==="ENROLL_APPROVAL"&&["mb_manual","mb_auto"].includes(q)){ctx.autoApprove=conversational?false:q==="mb_auto";step=enrollmentNext()??"PIX_KEY";return render();}
   if(q==="mb_pix_key"&&step==="BALANCE"){ctx={};step="PIX_KEY";return render();}
   if(step==="PIX_KEY"){if(q!=="mb_keep_pix"){const key=pixInput(request);if(!key)return render("Chave Pix inválida.");const sealed=await new SessionStore().sealPix(a.id,key);await this.m.db.query("INSERT INTO admin_pix_settings(admin_id,sealed_key) VALUES($1,$2) ON CONFLICT(admin_id) DO UPDATE SET sealed_key=excluded.sealed_key,updated_at=now()",[a.id,sealed]);}else requireThat(await one(this.m.db,"SELECT admin_id FROM admin_pix_settings WHERE admin_id=$1",[a.id]),"PIX_REQUIRED");step=ctx.group?"ENROLL_CONFIRM":"BALANCE";return render("Chave Pix cadastrada.");}
   if(step==="ENROLL_HOURS"||step==="RULE_HOURS"){if(step==="ENROLL_HOURS"&&q==="mb_all_hours"){Object.assign(ctx,{startHour:0,endHour:24});step=enrollmentNext()??"ENROLL_APPROVAL";return render();}const t=timeInput(request);if(!t?.window.endTime||!t.localTime.endsWith(":00")||!t.window.endTime.endsWith(":00")||t.localTime>=t.window.endTime)return render("Faixa inválida.");const startHour=Number(t.localTime.slice(0,2)),endHour=Number(t.window.endTime.slice(0,2));if(step==="ENROLL_HOURS"){Object.assign(ctx,{startHour,endHour});step=enrollmentNext()??"ENROLL_APPROVAL";}else{ctx.rules={...ctx.rules,startHour,endHour};step="RULE_CONFIRM";}return render();}
   if(step==="INVENTORY"&&/^mb_inv_\d+$/.test(q)){ctx.destination=ctx.rows?.[Number(q.slice(7))];requireThat(ctx.destination,"INVALID_DESTINATION");if(ctx.agentOperation==="PAUSE_GROUP"){step="PAUSE_CONFIRM";return render();}if(ctx.agentOperation==="EDIT_RULES"){const r=await this.m.rule(this.m.db,ctx.destination.id);const merged=Rules.safeParse({...r?.rules,...ctx.rulePatch});if(merged.success&&Object.keys(ctx.rulePatch??{}).length){ctx.rules=merged.data;step="RULE_CONFIRM";return render();}}step="INV_DETAIL";return render();}
   if(step==="INV_DETAIL"&&q==="mb_rules"){step="RULES";return render();}
   if(step==="INV_DETAIL"&&q==="mb_pause"){step="PAUSE_CONFIRM";return render();}
   if(step==="RULES"&&["mb_rule_hours","mb_rule_days","mb_rule_limit","mb_rule_min"].includes(q)){step=q.slice(3).toUpperCase();return render();}
   if(["RULE_DAYS","RULE_LIMIT","RULE_MIN"].includes(step)){let update:any;if(step==="RULE_DAYS"){if(!/^[0-6](?:\s*,\s*[0-6])*$/.test(request))return render("Dias inválidos.");update={days:[...new Set(request.split(",").map(Number))]};}else if(step==="RULE_LIMIT"){if(!/^[1-7]$/.test(request))return render("Informe de 1 a 7.");update={weeklyLimit:Number(request)};}else{const cents=request.trim()==="0"?0:parseReais(request);if(cents===null||cents>10000000)return render("Valor inválido.");update={minPayoutCents:cents};}ctx.rules=Rules.parse({...ctx.rules,...update});step="RULE_CONFIRM";return render();}
   return render("Escolha uma opção.");
  }
  if(role!=="ADVERTISER"){step="ROOT";return render("Escolha seu perfil.");}
  if(step==="ADS"&&/^mb_cam_\d+$/.test(q)){active=ctx.rows?.[Number(q.slice(7))]?.id??null;step="CAMPAIGN";if(ctx.agentOperation==="EDIT_AD"){q="mb_ad_edit";return render("Use Editar anúncio para alterar o anúncio selecionado.");}ctx.showStored=true;return render();}
  if(!d){step="ADV";return render("Escolha uma opção.");}
  if(step==="FORMATS"){
   if(q==="mb_examples"||q==="modelos"||q==="ver exemplos"){if(typeof this.c.previewModels==="function")await this.c.previewModels(a,i,"Conheça nossos produtos e serviços!",()=>this.enabled(a,i));return render();}
   const f=formatFromRequest(request);if(!f)return render("Escolha um formato.");
   if(d.adFormat!==f){d.media=[];d.actions=undefined;d.cardTexts=undefined;d.cardLinks=undefined;d.cardLabels=undefined;delete ctx.cardLabelsRequired;delete ctx.formatLocked;delete d.link;delete d.ctaCopyCode;delete d.buttonPlan;d.carouselCount=undefined;d.cardCursor=undefined;delete d.previewKey;delete d.approvedCreativeKey;if(f==="CAROUSEL"){d.text="";d.title="";}delete d.replaceIndex;}
   d.adFormat=f;step=nextCreative();return render();
  }
  if(step==="TEXT"){if(!request||request.length>1800||/^mb_/i.test(request))return render("Envie um texto de até 1.800 caracteres.");d.text=request;d.title=request.slice(0,120);step=nextCreative();return render();}
  if(step==="CARD_COUNT"){
   const n=/^mb_count_[2-5]$/.test(q)?Number(q.slice(9)):/^[2-5]$/.test(q)?Number(q):carouselCountFromRequest(request);
   if(n===null||n<2||n>5||n<(d.media?.length??0)||n<(d.cardTexts?.length??0))return render("Escolha de 2 a 5 cartões. Não é possível descartar cartões já preenchidos aqui.");
   d.carouselCount=n;step=nextCreative();return render();
  }
  if(step==="CARD_TEXT"||step==="CARD_EDIT_TEXT"){
   if(!request||request.length>160||/^mb_/i.test(request))return render("Envie um texto de até 160 caracteres.");
   const n=d.cardCursor??0;const texts=[...(d.cardTexts??[])];texts[n]=request;d.cardTexts=texts;syncCardTitle();
   step=ctx.agent||step==="CARD_EDIT_TEXT"?nextCreative():"CARD_MEDIA";return render();
  }
  if(step==="CARD_MEDIA"){
   if(q==="__media_updated"||q==="mb_keep_media"&&d.media?.[d.cardCursor??0]){step=d.cardLinks?.[d.cardCursor??0]?nextCreative():"CARD_LINK";return render();}
   return render();
  }
  if(step==="CARD_LINK"||step==="CARD_EDIT_LINK"){const n=d.cardCursor??0;const link=q==="mb_same_link"||q==="mesmo link"?d.cardLinks?.[n-1]:httpsInput(request);if(!link)return render("Link inválido. Ex.: https://exemplo.com");const links=[...(d.cardLinks??[])];links[n]=link;d.cardLinks=links;step=nextCreative();return render();}
  if(step==="CARD_LABEL"||step==="CARD_EDIT_LABEL"){const n=d.cardCursor??0,label=q==="mb_card_label_default"?"Ver detalhes":q==="mb_card_label_same"?d.cardLabels?.[n-1]:request.trim();if(!label||label.length>20||/^MB_/i.test(label))return render("Use até 20 caracteres no botão.");const labels=[...(d.cardLabels??(step==="CARD_EDIT_LABEL"?(d.media??[]).map(()=>"Ver detalhes"):[]))];labels[n]=label;d.cardLabels=labels;delete d.previewKey;delete d.approvedCreativeKey;step=nextCreative();return render();}
  if(step==="CARD_LABEL_INDEX"){const n=Number(request);if(!/^\d+$/.test(request)||n<1||n>(d.media?.length??0))return render("Cartão inválido.");d.cardCursor=n-1;step="CARD_EDIT_LABEL";return render();}
  if(step==="CARD_LINK_INDEX"){const n=Number(request);if(!/^\d+$/.test(request)||n<1||n>(d.media?.length??0))return render("Cartão inválido.");d.cardCursor=n-1;step="CARD_EDIT_LINK";return render();}
  if(step==="CARD_EDIT_INDEX"){
   const n=Number(request);if(!/^\d+$/.test(request)||n<1||n>(d.media?.length??0))return render("Cartão inválido.");d.cardCursor=n-1;step="CARD_EDIT_TEXT";return render();
  }
  if(step==="MEDIA"||step==="REPLACE"){
   const count=carouselCountFromRequest(request);if(d.adFormat==="CAROUSEL"&&count!==null){if(count<2||count>5||count<(d.media?.length??0))return render("Escolha de 2 a 5 cartões, sem remover os já enviados.");d.carouselCount=count;step=nextCreative();return render();}
   if(q==="__media_updated"||q==="revisar"){step=nextCreative();return render();}
   return render();
  }
  if(step==="LINK"){if(d.buttonPlan?.length){return render("Me informe os destinos dos botões que faltam, por favor.");}const copy=/^copiar:\s*/i.exec(request);if(copy&&d.adFormat==="CTA"){const code=request.slice(copy[0].length);if(!code.trim()||code.length>2048)return render("Informe um código de até 2.048 caracteres.");d.ctaCopyCode=code;delete d.link;d.ctaLabel="Copiar código";delete d.previewKey;delete d.approvedCreativeKey;step=nextCreative();return render();}const link=httpsInput(request);if(!link)return render("Link inválido. Ex.: https://exemplo.com");if(d.adFormat==="CAROUSEL"){d.cardCursor=0;step="CARD_LINK";return render();}d.link=link;delete d.ctaCopyCode;step=nextCreative();return render();}
  if(step==="ACTIONS"){const arr=request.split("|").map(x=>x.trim());if(!arr.length||arr.length>(d.adFormat==="BUTTONS"?3:10)||arr.some(x=>!x||x.length>(d!.adFormat==="BUTTONS"?20:24))||new Set(arr).size!==arr.length)return render("Opções inválidas.");d.actions=arr;step="REVIEW";return render();}
  if(step==="REVIEW"){if(q==="mb_review"||q==="revisar"){delete d.previewKey;return render();}if(q==="mb_edit"||q==="editar"){step="EDIT";return render();}if(q==="mb_creative_ok"||isOk||ctx.agent&&creativeOk){if(d.previewKey!==creativeKey()||conversational&&d.previewTransport!=="READABLE")return render("Vou reenviar a prévia para você conferir antes de aprovar.");d.approvedCreativeKey=d.previewKey;if(ctx.editSource){const cid=String(ctx.editSource);try{await this.m.editExisting(await this.advertiser(a),cid,String(ctx.editRevision),creative());}catch(e){if(e instanceof DomainError&&e.code==="CAMPAIGN_LOCKED"){delete ctx.editSource;delete ctx.editRevision;d.date=null;d.localTime=null;d.window=undefined;d.resolvedSlot=undefined;d.budgetCents=null;d.desiredAudience=null;step="DATE";return render("O anúncio original não pode mais ser alterado. Se desejar, conclua uma nova campanha com este conteúdo.");}throw e;}d=null;ctx={showStored:true};active=cid;step="CAMPAIGN";return render("Anúncio atualizado. Nenhuma nova cobrança.");}step=afterCreative();return render();}return render("Escolha OK ou Editar.");}
  if(step==="EDIT"){
   const map:Record<string,string>={mb_edit_text:"TEXT",mb_edit_format:"FORMATS",mb_edit_media:"EDIT_MEDIA",mb_edit_link:d.adFormat==="CAROUSEL"?"CARD_LINK_INDEX":"LINK",mb_edit_actions:"ACTIONS",mb_edit_cards:"CARD_EDIT_INDEX",mb_edit_cta:d.adFormat==="CAROUSEL"?"CARD_LABEL_INDEX":"CTA_LABEL"};if(!map[q])return render("Escolha uma alteração.");step=map[q];return render();
  }
  if(step==="EDIT_MEDIA"){if(q==="mb_add_media"&&d.adFormat==="CAROUSEL"){if((d.media?.length??0)>=5)return render("Limite de cinco cartões.");d.carouselCount=(d.media?.length??0)+1;step=nextCreative();return render();}if(q==="mb_remove_media"){step="REMOVE";return render();}if(q==="mb_replace_media"){step=d.adFormat==="CAROUSEL"?"REPLACE_INDEX":"REPLACE";return render();}return render();}
  if(step==="REMOVE"||step==="REPLACE_INDEX"){const n=Number(request);if(!/^\d+$/.test(request)||n<1||n>(d.media?.length??0))return render("Cartão inválido.");if(step==="REMOVE"){if((d.media?.length??0)<=2)return render("O carrossel precisa ter pelo menos 2 cartões.");d.media!.splice(n-1,1);d.cardTexts?.splice(n-1,1);d.cardLinks?.splice(n-1,1);d.cardLabels?.splice(n-1,1);d.carouselCount=d.media!.length;syncCardTitle();step=nextCreative();}else{d.replaceIndex=n;step="REPLACE";}return render();}
  if(step==="CARD_TEXTS"){const labels=request.split("|").map(x=>x.trim());if(labels.length!==d.media?.length||labels.some(x=>!x||x.length>160))return render("Informe um texto de até 160 caracteres por cartão.");d.cardTexts=labels;step="REVIEW";return render();}
  if(step==="CTA_LABEL"){if(!request||request.length>20)return render("Use até 20 caracteres.");d.ctaLabel=request;step="REVIEW";return render();}
  if(step==="CATEGORY"){const cat=categoryInput(request.replace(/^MB_CAT_/i,""));if(!cat)return render("Escolha uma categoria.");d.category=cat;step=ctx.agent?afterCreative():"DATE";return render();}
  if(step==="DATE"){const date=dateInput(request,this.m.now());if(!date)return render(dateInput(request,this.m.now(),true)?"A data ou período informado já passou.":"Data ou período inválido.");d.date=date.date;d.window=ctx.agent?{...d.window,endDate:date.endDate}:{endDate:date.endDate};if(!ctx.agent)d.localTime=null;step=ctx.agent?afterCreative():"TIME";return render();}
  if(step==="TIME"){const t=timeInput(request);if(!t)return render("Horário inválido.");d.localTime=t.localTime;d.window={endDate:d.window?.endDate,...t.window};const slots=scheduleCandidates(d);if(!slots.some(x=>time(x)>this.m.now()))return render("A data e o horário informados já passaram. Escolha outro horário ou volte para alterar a data.");if(!slots.some(x=>time(x)>this.m.now()+hours(12)))return render("Esse horário ainda não passou, mas exige pelo menos 12h de antecedência.");step=ctx.agent?afterCreative():"GEO";return render();}
  if(step==="PRICE"){if(q==="mb_pref"||q==="preferencias"){step="PREF";return render();}if(q==="mb_price_auto"||q==="calcular valor"||q==="calcular"){d.pricingMode="AUTO";d.budgetCents=null;step="REACH";return render();}if(q==="mb_price_budget"){step="BUDGET";return render();}}
  if(step==="PRICE"||step==="BUDGET"){const cents=parseReais(request)??(aiMode?budgetFromRequest(request,true):null);if(!cents)return render("Informe um valor em reais ou escolha Meta de pessoas.");d.budgetCents=cents;d.pricingMode="BUDGET";step="FINAL";return render();}
  if(step==="PREF"){const map:Record<string,string>={mb_pref_geo:"GEO",mb_pref_reach:"REACH",mb_pref_date:"DATE"};if(q==="mb_pref_clear"){d.geo={};d.desiredAudience=null;d.targetGroup=null;step="PRICE";return render();}if(map[q]){step=map[q];return render();}return render();}
  if(step==="GEO"){const g=q==="mb_geo_skip"?{}:geoInput(request);if(!g)return render("Localização inválida.");d.geo=g;ctx.geoAnswered=true;step=ctx.agent?afterCreative():"PRICE";return render();}
  if(step==="REACH"){const n=request.replace(/\./g,"");if(!/^\d{1,7}$/.test(n)||Number(n)<1||Number(n)>1000000)return render("Informe uma quantidade entre 1 e 1.000.000.");d.desiredAudience=Number(n);d.pricingMode="AUTO";d.budgetCents=null;step="FINAL";return render();}
  if(step==="TARGET"){d.targetGroup=null;step=q==="mb_pref_reach"?"REACH":q==="mb_pref_geo"?"GEO":"PREF";return render("A distribuição usa grupos anônimos.");}
  if(step==="FINAL"&&q==="mb_final_edit"){step="FINAL_EDIT";return render();}
  if(step==="FINAL_EDIT"){if(q==="mb_recurrence"){ctx.recurring=!ctx.recurring;step="FINAL";return render();}const map:Record<string,string>={mb_final_creative:"EDIT",mb_final_price:"PRICE",mb_pref_date:"DATE",mb_final_category:"CATEGORY",mb_pref:"PREF",mb_pref_geo:"GEO"};if(map[q]){step=map[q];return render();}return render();}
  return render("Escolha uma opção.");
 }catch(e){try{await this.reply(a,i,"Não foi possível concluir. "+(e instanceof DomainError?e.code:"Confira os dados e tente novamente."))}catch{}}
 }
 private async save(a:Actor,i:string,h:unknown[],out:string,p:unknown,code:string|null,draft:unknown=null,role:string|null=null,campaign:string|null=null,step:string="ROOT",ctx:unknown={}){await this.m.db.query("INSERT INTO ai_self_sessions(admin_id,identity_hash,history,last_reply_id,pending,pending_code,draft,flow_role,active_campaign_id,flow_step,flow_context,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now()+interval '15 minutes') ON CONFLICT(admin_id,identity_hash) DO UPDATE SET history=excluded.history,last_reply_id=excluded.last_reply_id,pending=excluded.pending,pending_code=excluded.pending_code,draft=excluded.draft,flow_role=excluded.flow_role,active_campaign_id=excluded.active_campaign_id,flow_step=excluded.flow_step,flow_context=excluded.flow_context,expires_at=excluded.expires_at",[a.id,i,JSON.stringify(h),out,p?JSON.stringify(p):null,code,draft?JSON.stringify(draft):null,role,campaign,step,JSON.stringify(ctx)])}
 private async advertiser(a:Actor):Promise<Actor>{
 return this.m.linkedAdvertiser(a);
 }
 private async execute(a:Actor,i:string,p:any){
 if(p.type==="CHECKOUT"){const r=await this.m.checkout(await this.advertiser(a),p.id,p.hash);return "Cobrança SANDBOX: "+brl(r.amountCents)+" · "+r.providerRef+". Aguardando confirmação do operador de teste."}
 if(p.type==="SELECT"){await this.groups(a,i);const r=await this.c.select(a,p.key);return "Selecionado: "+r.name}
 if(p.type==="DESELECT"){await this.c.deselect(a,p.key);return "Destino removido da seleção."}
 if(p.type==="PAUSE"){await this.m.pauseDestination(a,p.id);return "Inventário pausado."}
 if(p.type==="RULES"){const r=await this.m.updateRules(a,p.id,Rules.parse(p.rules));return "Regras atualizadas. Vigência: "+r.effectiveAt}
 if(p.type==="CAMPAIGN"){
 const c=CampaignInput.parse(p.campaign),creative=Creative.parse(p.creative);requireThat(c.mode==="SIMULATED"&&time(c.scheduledAt)>this.m.now()+hours(12),"CAMPANHA_INVALIDA");
 const cid=id(),profile=await this.advertiser(a);
 await this.m.db.tx(async q=>{
 const pricing=await this.m.pricingConfig(q,p.pricingVersion??1);
 await q.query("INSERT INTO campaigns(id,advertiser_id,title,category,geo,desired_audience,budget_cents,scheduled_at,mode,status,target_destination_id,maximize_budget,schedule_preference,pricing_version,geo_match) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'SIMULATED','PREVIEW_READY',$9,$10,$11,$12,$13)",[cid,profile.id,c.title,c.category,JSON.stringify(c.geo),c.desiredAudience,c.budgetCents,c.scheduledAt,null,!!p.maximizeBudget,typeof p.schedulePreference==="string"?p.schedulePreference.slice(0,500):null,pricing.version,JSON.stringify(geoSearchKey(c.geo))]);
 const slots=z.array(z.iso.datetime({offset:true})).max(744).parse(p.scheduleSlots??[c.scheduledAt]).filter(s=>time(s)>this.m.now()+hours(12));
 requireThat(slots.includes(c.scheduledAt),"BOOKING_CUTOFF");
 if(c.recurringSlots){const {saveOccurrences}=await import("../../packages/campaigns/recurrence");await saveOccurrences(q,cid,c.scheduledAt,c.recurringSlots,c.budgetCents,this.m.now());}
 for(const slot of new Set(slots))await q.query("INSERT INTO campaign_windows(id,campaign_id,starts_at,ends_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[id(),cid,slot,new Date(time(slot)+60000).toISOString()]);
 let total=0;for(const asset of creative.media){const owned=await one(q,"SELECT bytes FROM media WHERE ref=$1 AND user_id=$2 AND kind=$3",[asset.ref,profile.id,asset.kind]);requireThat(owned,"MEDIA_NOT_OWNED",403);total+=owned.bytes;}requireThat(total<=40*1024*1024,"CREATIVE_MEDIA_TOTAL_LIMIT",400);
 await q.query("INSERT INTO creatives(id,campaign_id,revision,content,content_hash) VALUES($1,$2,1,$3,$4)",[id(),cid,JSON.stringify(creative),hash(canonicalJson(creative))]);
 await this.m.event(q,a.id,"AI_CAMPAIGN_DRAFT_CREATED",cid)});
 const preview=await this.m.preview(profile,cid);
 await this.m.approveCreative(profile,cid,preview.id,preview.hash);
 if(p.upfront)return "Pedido de teste criado.\nID: "+cid;
 try{const match=await this.m.match(profile,cid);return "Campanha sandbox criada e criativo aprovado: "+c.title+"\nID: "+cid+"\n"+(match.offers?match.offers+" proposta(s) enviadas aos administradores para aprovação. Digite cotação quando houver aprovação ou status para acompanhar.":"Buscando espaços compatíveis. Avisarei quando houver disponibilidade.")+"\nNenhum anúncio ou pagamento real."}catch{return "Campanha sandbox criada e criativo aprovado: "+c.title+"\nID: "+cid+"\nBusca pendente; acompanhe o status. Nenhum anúncio ou pagamento real."}
 }
 throw new Error("UNKNOWN_ACTION");
 }
}
