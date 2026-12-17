import {chromium} from "playwright-core";
import {existsSync,mkdirSync} from "node:fs";
import assert from "node:assert/strict";
import QRCode from "qrcode";
const edge="C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser=await chromium.launch({executablePath:existsSync(edge)?edge:undefined,headless:true});
const base="http://127.0.0.1:39002",root="/v1/advertiser/web-campaigns",id="fixture-checkout";
const code="MARKBOT-TESTE-NAO-PAGAVEL:"+id,qr=await QRCode.toDataURL(code);
const campaign={id,title:"Oferta Pix",status:"PREVIEW_READY",mode:"SIMULATED",budget_cents:15000,scheduled_at:new Date(Date.now()+86400000*3).toISOString(),preview:{text:"Confira a oferta",presentation:"TEXT"},groupsTotal:0,groupsPublished:0,groupsActive:0,potentialReach:0,publicationsTotal:0,publicationsPublished:0,simulatedPublications:0,verifiedRealPublications:0};
try{
 mkdirSync(".data/mobile-review",{recursive:true});
 for(const width of [320,390,1440]){
  const page=await browser.newPage({viewport:{width,height:900},permissions:["clipboard-read","clipboard-write"]});
  page.setDefaultTimeout(12000);
  let state="PREVIEW_READY",payment:string|null=null,payCalls=0;
  const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/v1/**",async r=>{
   const p=new URL(r.request().url()).pathname;
   let body:any={};
   if(p==="/v1/connector/whatsapp")body={status:"CONNECTED",enabled:true,connections:[{id:"fixture",status:"CONNECTED",saved:true}]};
   else if(p==="/v1/dashboard/capabilities")body={owner:false};
   else if(p==="/v1/advertiser/overview")body={campaigns:[{...campaign,status:state}],summary:{totalCampaigns:1,totalGroups:0,publishedGroups:0,potentialReach:0,totalBudgetCents:15000}};
   else if(p===root+"/"+id)body={status:state,whatsapp:"SENT",revisionId:"r",hash:"a".repeat(64),payment:payment?{status:payment,simulation:true}:null};
   else if(p===root+"/"+id+"/approve"){state="CREATIVE_APPROVED";body={status:state};}
   else if(p===root+"/"+id+"/checkout"){state="WAIT_PAYMENT";payment="PENDING";body={status:payment,amountCents:15000,simulation:true,code,qr,expiresAt:new Date(Date.now()+1800000).toISOString()};}
   else if(p===root+"/"+id+"/pay-demo"){payCalls++;state="CREATIVE_APPROVED";payment="PAID";body={status:"PAID",simulation:true};}
   else body={groups:[],earnings:{earnedCents:0,pendingCents:0,availableCents:0}};
   await r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(body)});
  });
  async function open(){
   await page.getByRole("tab",{name:"Anunciante",exact:true}).click();
   await page.getByRole("button",{name:/Oferta Pix/}).click();
   await page.getByRole("tab",{name:"Anúncio",exact:true}).click();
  }
  await page.goto(base);await open();
  await page.getByRole("button",{name:"Aprovar e continuar para pagamento"}).click();
  const panel=page.locator(".mb-pix-checkout");
  await panel.getByRole("button",{name:"Pagar (fake)"}).waitFor();
  assert.equal(await panel.getByLabel("Pix copia e cola").inputValue(),code);
  assert.equal(await panel.locator("img").evaluate((img:HTMLImageElement)=>img.complete&&img.naturalWidth>0),true);
  await panel.getByRole("button",{name:"Copiar código Pix"}).click();
  await panel.getByRole("button",{name:"Copiado!"}).waitFor();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),code);
  await panel.scrollIntoViewIfNeeded();
  const bounds=await panel.boundingBox();assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width+1);
  assert.equal(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+2),true);
  await page.screenshot({path:".data/mobile-review/"+width+"-pix-checkout.png"});
  await page.reload();await open();
  await panel.getByRole("button",{name:"Pagar (fake)"}).click();
  await panel.getByText("Pagamento aprovado",{exact:true}).waitFor();
  assert.equal(payCalls,1);assert.equal(await panel.getByRole("button",{name:"Pagar (fake)"}).count(),0);
  assert.deepEqual(errors,[]);
  await page.close();console.log("Pix checkout, clipboard, reload, payment and layout OK:",width);
 }
}finally{await browser.close()}
