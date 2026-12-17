import {chromium} from "playwright-core";
import {existsSync,mkdirSync} from "node:fs";
import assert from "node:assert/strict";
const edge="C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser=await chromium.launch({executablePath:existsSync(edge)?edge:undefined,headless:true});
try{
 mkdirSync(".data/mobile-review",{recursive:true});
 for(const width of [320,1440]){
  const page=await browser.newPage({viewport:{width,height:900},permissions:["clipboard-read","clipboard-write"]});
  page.setDefaultTimeout(10000);
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/v1/**",r=>{
   const p=new URL(r.request().url()).pathname;
   const body=p==="/v1/connector/whatsapp"?{status:"CONNECTED",enabled:true,connections:[{id:"fixture",status:"CONNECTED",saved:true}]}:p==="/v1/dashboard/capabilities"?{owner:false}:p.endsWith("/estimate")?{centsPerThousand:15000,estimatedCents:15000}:p==="/v1/advertiser/overview"?{campaigns:[],summary:{totalCampaigns:0,totalGroups:0,publishedGroups:0,potentialReach:0,totalBudgetCents:0}}:{groups:[],earnings:{earnedCents:0,pendingCents:0,availableCents:0}};
   return r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(body)});
  });
  await page.goto("http://127.0.0.1:39002");
  await page.getByRole("tab",{name:"Anunciante",exact:true}).click();
  await page.getByRole("button",{name:"Criar anúncio",exact:true}).click();
  await page.getByText("Formato",{exact:true}).first().locator("..").locator("button").first().click();
  await page.getByText("Botão de ação",{exact:true}).last().click();
  await page.getByText("Tipo de botão",{exact:true}).locator("..").locator("button").first().click();
  await page.getByText("Copiar e colar",{exact:true}).last().click();
  await page.getByLabel("Texto do anúncio",{exact:true}).fill("Use nosso cupom de desconto.");
  await page.getByLabel(/Texto do botão/).fill("Copiar cupom");
  await page.getByLabel("Conteúdo para copiar").fill("VERAO20\nAB-123");
  assert.equal(await page.getByLabel("Link HTTPS").count(),0);
  const preview=page.locator(".mb-compose .wa-preview");
  await preview.getByRole("button",{name:"Copiar cupom"}).click();
  const dialog=page.locator(".wa-dialog[open]");
  assert.equal(await dialog.getByLabel("Código para copiar").inputValue(),"VERAO20\nAB-123");
  await dialog.getByRole("button",{name:"Copiar conteúdo"}).click();
  await dialog.getByRole("button",{name:"Copiado!"}).waitFor();
  // Windows native clipboard normalizes LF to CRLF.
  assert.equal((await page.evaluate(()=>navigator.clipboard.readText())).replaceAll("\r\n","\n"),"VERAO20\nAB-123");
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
  await page.screenshot({path:".data/mobile-review/"+width+"-copy-button.png"});
  await dialog.getByRole("button",{name:"Fechar prévia"}).click();
  await page.getByText("Tipo de botão",{exact:true}).locator("..").locator("button").first().click();
  await page.getByText("Abrir link",{exact:true}).last().click();
  await page.getByLabel("Link HTTPS").waitFor();
  assert.equal(await page.getByLabel("Conteúdo para copiar").count(),0);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("Copy action, clipboard, URL switch and layout OK:",width);
 }
}finally{await browser.close()}
