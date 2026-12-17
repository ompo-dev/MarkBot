// Live-provider acceptance with synthetic users. No real WhatsApp socket,
// production database, external payment provider or private account data.
import assert from "node:assert/strict";
import {openDb,one} from "../packages/db";
import {Market} from "../packages/campaigns/market";
import {id,hours} from "../packages/domain";
import {SelfAssistant} from "../services/whatsapp-connector/ai-assistant";
import {SelfChat} from "../services/whatsapp-connector/self-chat";
import {defaultFlowProvider,type FlowProvider} from "../services/whatsapp-connector/flow-ai";
import type {ConnectionService} from "../services/whatsapp-connector/connection-service";
process.env.MARKBOT_MODE="test";
process.env.MARKBOT_CONVERSATION_MODE="llm";
delete process.env.ABACATE_DEV_KEY;
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;
const now=Date.now(),day=new Date(now+hours(96)).toISOString().slice(0,10);
const db=await openDb({url:"",dir:"memory://"});
const market=new Market(db,()=>now);
const base=defaultFlowProvider();
const latencies:number[]=[];
let calls=0,failures=0;
const provider:FlowProvider={generate:async(...args)=>{calls++;const start=performance.now();try{return await base.generate(...args)}catch(e){failures++;throw e}finally{latencies.push(Math.round(performance.now()-start))}}};
async function persona(name:string,groups:any[]=[]){
 const a=await market.createUser(name,"ADMIN"),identity=id(),out:string[]=[],previews:any[]=[],visuals:any[]=[];
 const c={selfIdentity:()=>identity,hasConnectedIdentity:()=>true,sendSelf:async(_a:any,_i:any,msg:any)=>{out.push(typeof msg==="string"?msg:msg.caption??"mídia");return id()},sendRichSelf:async(_a:any,_i:any,msg:any)=>{out.push(msg.interactiveMessage.body.text);return id()},groups:async()=>groups,selectedDestination:async(_a:any,key:string)=>groups.find(g=>g.key===key),previewModels:async()=>{out.push("EXAMPLES_SENT")},previewCreative:async(...args:any[])=>{previews.push(args);return id()},previewReadable:async(...args:any[])=>{previews.push(args);return id()},sendVisualPreview:async(...args:any[])=>{visuals.push(args);return id()}} as unknown as ConnectionService;
 await new SelfChat(market,c).consent(a,true);
 const ai=new SelfAssistant(market,c,provider);
 const state=()=>one(db,"SELECT * FROM ai_self_sessions WHERE admin_id=$1",[a.id]);
 async function send(text:string){await ai.receive(a,identity,id(),text);const s=await state();console.log(name,JSON.stringify({input:text,step:s?.flow_step,reply:out.at(-1)?.slice(0,280)}));return s;}
 return {a,identity,out,previews,visuals,state,send};
}
async function advertiser(){
 const f=await persona("Padaria");
 await f.send("markbot");assert.ok(f.out.at(-1)?.includes("Como posso te ajudar hoje?"));assert.ok(!f.out.at(-1)?.includes("1️⃣"));await f.send("Sou anunciante");
 await f.send("Estou em dúvida, pode explicar a diferença entre botão e lista e mostrar exemplos?");
 assert.equal((await f.state()).draft,null);
 const s=await f.send("Quero criar anúncio de pão fresco da minha padaria. Invisto R$ 150, dia "+day+" às 9h, em Gravataí RS, categoria alimentação. Quero formato texto, com a frase Pão fresco todos os dias!");
 assert.equal(s.flow_step,"REVIEW");assert.equal(s.draft.budgetCents,15000);assert.equal(s.draft.localTime,"09:00");assert.equal(s.draft.geo.city,"Gravataí");assert.equal(s.draft.category,"FOOD");
 const final=await f.send("OK");assert.equal(final.flow_step,"FINAL");assert.equal(final.pending.campaign.budgetCents,15000);
 const code=final.pending_code;
 await f.send("Se eu não tiver grupos disponíveis, meu dinheiro será cobrado de verdade?");
 assert.equal((await f.state()).pending_code,code);
 assert.equal((await f.state()).active_campaign_id,null);
 const campaign=await f.send("confirmar "+code);
 assert.equal(campaign.flow_step,"CAMPAIGN");assert.ok(campaign.active_campaign_id);
 const p=await one(db,"SELECT * FROM payments WHERE campaign_id=$1",[campaign.active_campaign_id]);assert.equal(p.local_demo,true);
 await f.send("Simular pagamento");
 assert.equal((await one(db,"SELECT status FROM payments WHERE id=$1",[p.id])).status,"PAID");
 return {scenario:"anunciante iniciante: perguntas, dados fora de ordem, prévia, confirmação e Pix",passed:true};
}
async function coupon(){
 const f=await persona("Loja");
 await f.send("markbot");await f.send("Sou anunciante");
 await f.send("Criar anúncio");
 const first=await f.send("Quero investir R$ 200 e divulgar dia "+day+" às 18h em Porto Alegre, mas ainda não escolhi o formato.");
 assert.equal(first.draft.budgetCents,20000);assert.equal(first.draft.localTime,"18:00");
 const old=JSON.stringify(first.draft);
 await f.send("Pode mostrar exemplos dos formatos?");
 assert.equal(JSON.stringify((await f.state()).draft),old);
 const s=await f.send("Quero um anúncio de comércio para minha loja de roupas. Texto: Confira nossas novidades! Botão de copiar cupom com rótulo Copiar cupom e código VERAO20.");
 assert.equal(s.flow_step,"REVIEW");assert.equal(s.draft.adFormat,"CTA");assert.equal(s.draft.ctaCopyCode,"VERAO20");assert.equal(s.draft.budgetCents,20000);
 const final=await f.send("OK");assert.equal(final.flow_step,"FINAL");assert.equal(final.pending.creative.ctaCopyCode,"VERAO20");
 const edited=await f.send("Altere o orçamento para R$ 250, por favor.");
 assert.equal(edited.draft.budgetCents,25000);assert.equal(edited.active_campaign_id,null);
 return {scenario:"anunciante com cupom: dados antecipados, exemplos, edição",passed:true};
}
async function admin(){
 const group={key:"fixture-comercio",id:"fixture@g.us",name:"Comércio Centro",members:250,kind:"GROUP",selected:true};
 const f=await persona("Administrador",[group]);
 await f.send("markbot");await f.send("Sou administrador");
 await f.send("Como ganho dinheiro com os meus grupos?");
 assert.equal((await f.state()).flow_role,"ADMIN");
 const s=await f.send("Quero configurar o grupo Comércio Centro: categoria comércio, em Gravataí RS, segunda a sexta, das 8h às 20h.");
 assert.equal(s.flow_step,"ENROLL_CONFIRM");assert.equal(s.pending.autoApprove,false);
 await f.send("Confirmar");
 const row=await one(db,"SELECT id,state,geo FROM destinations WHERE admin_id=$1",[f.a.id]);
 assert.ok(row);assert.equal(row.state,"ACTIVE");
 await f.send("Quais anúncios tenho para aprovar?");
 assert.ok((await f.state()).flow_role==="ADMIN");
 return {scenario:"administrador: orientação, configuração fora de ordem e propostas",passed:true};
}
async function mixed(){
 const f=await persona("Três botões");
 await f.send("markbot");await f.send("Quero criar um anuncio");
 let s=await f.send("pense em um pramin, quero 3 botoes um de acao um de link outro de copiar no mesmo anuncio me mostre uma previa");
 assert.equal(s.draft.buttonPlan?.length,3);assert.equal(new Set(s.draft.buttonPlan.map((b:any)=>b.type)).size,3);
 assert.equal(s.draft.text,"");assert.equal(f.visuals.length,1);assert.equal(s.pending,null);
 s=await f.send("Tenho orçamento de R$ 200.");
 assert.equal(s.draft.budgetCents,20000);assert.equal(s.draft.buttonPlan.length,3);
 s=await f.send("Minha loja de roupas. O anúncio deve dizer: Confira nossas novidades! O link é https://example.com/loja e o código para copiar é VERAO20. Categoria comércio, dia "+day+" às 9h, sem restrição de localização.");
 assert.equal(s.flow_step,"REVIEW");assert.equal(s.draft.budgetCents,20000);
 assert.equal(f.previews.at(-1)?.[7]?.mixedButtons?.length,3);
 s=await f.send("OK");assert.equal(s.flow_step,"FINAL");assert.equal(s.pending.campaign.budgetCents,20000);assert.equal(s.pending.creative.mixedButtons.length,3);
 assert.equal(s.active_campaign_id,null);
 return {scenario:"três botões: exemplo sem briefing, orçamento antecipado, anúncio e confirmação",passed:true};
}
async function ready(){
 const f=await persona("Anúncio pronto");
 await f.send("markbot");
 const s=await f.send("Já tenho meu anúncio pronto: Pão fresco todos os dias! Quero divulgar exatamente esse texto sem imagem, na categoria alimentação, dia "+day+" às 9h, sem filtro de localização. Tenho R$ 150 de orçamento.");
 assert.equal(s.flow_step,"REVIEW");assert.equal(s.draft.text,"Pão fresco todos os dias!");assert.equal(s.draft.budgetCents,15000);
 const final=await f.send("OK");assert.equal(final.flow_step,"FINAL");assert.equal(final.pending.campaign.budgetCents,15000);
 return {scenario:"anúncio pronto sem seleção de perfil nem formato prévio",passed:true};
}
try{
 // Sequential acceptance separates provider reliability from the isolated
 // concurrency/429 stress tests in gemini-quota.test.ts.
 const runs=process.argv.includes("--mixed")?[mixed,ready]:[advertiser,coupon,admin,mixed,ready];
 const results=[];for(const run of runs)results.push((await Promise.allSettled([run()]))[0]);
 const records=results.map((r,i)=>r.status==="fulfilled"?r.value:{scenario:runs[i].name,passed:false,error:String(r.reason?.message??r.reason).slice(0,250)});
 const sorted=latencies.sort((a,b)=>a-b);
 console.log("LIVE_LLM_REPORT",JSON.stringify({records,calls,failures,p50:sorted[Math.floor(sorted.length/2)]??0,p95:sorted[Math.ceil(sorted.length*.95)-1]??0}));
 if(records.some(r=>!r.passed))process.exitCode=1;
}finally{await db.close()}
