import {chromium,webkit} from "playwright-core";
import {existsSync,mkdirSync} from "node:fs";
import assert from "node:assert/strict";
const edge="C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const engine=process.env.MARKBOT_MOBILE_ENGINE==="webkit"?webkit:chromium;
const browser=await engine.launch({...(engine===chromium&&existsSync(edge)?{executablePath:edge}:{}),headless:true});
const root=process.env.MARKBOT_TEST_URL??"http://127.0.0.1:39002";
const widths=process.argv.slice(2).map(Number).filter(n=>n>=320);
const output=".data/mobile-review";
mkdirSync(output,{recursive:true});
const failures:string[]=[];
try{
 for(const width of widths.length?widths:[320,375,390,430,768,1440]){
  const page=await browser.newPage({viewport:{width,height:width<500?780:900},isMobile:width<500,hasTouch:width<500,deviceScaleFactor:1,reducedMotion:"reduce"});
  page.setDefaultTimeout(10000);
  page.on("pageerror",e=>failures.push(width+": "+e.message));
  await page.route("**/v1/**",r=>r.fulfill({status:200,contentType:"application/json",body:JSON.stringify(new URL(r.request().url()).pathname==="/v1/dashboard/capabilities"?{owner:true}:{status:"IDLE",enabled:true,connections:[]})}));
  await page.route(root+"/",async r=>{const response=await r.fetch();const html=(await response.text()).replace("</head>",'<meta name="markbot-contact-phone" content="15550100000"></head>');await r.fulfill({response,body:html});});
  await page.goto(root);
  await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).waitFor();
  async function check(name:string,selector:string){
   const el=page.locator(selector).first();
   await el.waitFor();await el.scrollIntoViewIfNeeded();await page.waitForTimeout(160);
   const result=await el.evaluate((root)=>{
    const r=root.getBoundingClientRect(),bad:string[]=[];
    // Inspect local clipping too: the root document's scrollWidth alone misses
    // overflow inside the settings scroll container and accordion clip.
    for(const n of [root,...root.querySelectorAll("*")]){
     if(!(n instanceof HTMLElement)||!n.getClientRects().length)continue;
     const b=n.getBoundingClientRect(),s=getComputedStyle(n);
     if(b.width<2||b.height<2||s.visibility==="hidden"||s.display==="none"||n.closest(".wa-carousel,.ui-chart,.recharts-wrapper,.sr-only"))continue;
     if(b.left<r.left-2||b.right>r.right+2)bad.push(n.tagName+"."+String(n.className).slice(0,80)+" "+Math.round(b.left)+":"+Math.round(b.right));
     if(n.clientWidth>0&&n.scrollWidth>n.clientWidth+3&&!["auto","scroll"].includes(s.overflowX)&&!n.closest(".ui-select-value")&&s.textOverflow!=="ellipsis")bad.push("inner "+n.tagName+"."+String(n.className).slice(0,80)+" "+n.scrollWidth+"/"+n.clientWidth);
    }
    return {width:Math.round(r.width),bad:[...new Set(bad)].slice(0,20),viewport:innerWidth,document:document.documentElement.scrollWidth};
   });
   if(result.bad.length||result.document>result.viewport+2)failures.push(width+" "+name+" "+JSON.stringify(result));
   await page.screenshot({path:output+"/"+width+"-"+name+".png",animations:"disabled"});
   console.log(width,name,JSON.stringify(result));
  }
  await check("home",".mb-workspace-grid");
  await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).click();
  await check("pair",".integration-wizard-dialog");
  await page.getByText("Código de pareamento",{exact:true}).click();
  await check("pair-code",".integration-wizard-dialog");
  await page.locator(".integration-dialog-close").click();
  await page.locator(".integration-wizard-dialog").waitFor({state:"hidden"});
  await page.getByRole("checkbox",{name:"Dados mock"}).check();
  await page.getByText("Meus grupos",{exact:true}).waitFor();
  await check("admin",".mb-workspace-marketplace");
  const group=page.locator(".mb-accordion-item > .mb-accordion-trigger").first();
  await group.click();await check("group",".mb-accordion-item");
  const offer=page.locator(".mb-accordion-panel .mb-ad-trigger").first();
  if(await offer.count()){await offer.click();await check("proposal",".mb-accordion-panel .mb-ad-accordion");}
  await page.getByRole("tab",{name:"Anunciante",exact:true}).click();
  await page.locator(".mb-campaign-accordion").first().waitFor();
  await check("advertiser",".mb-workspace-marketplace");
  const campaign=page.locator(".mb-campaign-accordion").filter({hasText:"Academia — plano de verão"});
  await campaign.getByRole("button",{name:/Academia — plano de verão/}).click();
  await campaign.getByLabel("Resumo da campanha",{exact:true}).getByRole("progressbar").waitFor();
  await check("overview",".mb-campaign-accordion");
  await campaign.getByRole("tab",{name:"Anúncio",exact:true}).click();
  await campaign.locator(".wa-preview").waitFor();
  await check("creative",".mb-campaign-accordion .wa-preview");
  await campaign.getByRole("tab",{name:"Desempenho",exact:true}).click();
  await check("performance",".mb-campaign-accordion");
  if(width<=430){
   await campaign.getByRole("button",{name:/Academia — plano de verão/}).click();
   for(const [title,kind] of [["Festival de ofertas de dezembro","carousel"],["Natal no comércio local","list"],["Semana da tecnologia","buttons"],["Desconto em serviços","video"],["Café especial — lançamento","image"],["Feira de empreendedores","text"]]){
    const ad=page.locator(".mb-campaign-accordion").filter({hasText:title});
    await ad.locator(".mb-ad-trigger").click();
    await ad.getByRole("tab",{name:"Anúncio",exact:true}).click();
    await check(kind, ".mb-campaign-accordion .wa-preview:visible");
    if(kind==="carousel"){
     await ad.getByRole("button",{name:"Próximo cartão"}).click();
     await page.waitForTimeout(300);
     assert.ok(await ad.locator(".wa-carousel").evaluate(el=>el.scrollLeft>0));
    }
    if(kind==="list"){
     await ad.getByRole("button",{name:"Selecionar",exact:true}).click();
     await check("list-dialog",".wa-dialog[open]");
     await page.getByRole("button",{name:"Fechar prévia"}).click();
    }
    await ad.locator(".mb-ad-trigger").click();
   }
  }
  await page.getByRole("tab",{name:"Owner",exact:true}).click();
  await page.getByText("Rastreabilidade das campanhas",{exact:true}).waitFor();
  await check("owner",".mb-workspace-marketplace");
  const trace=page.locator(".mb-ad-accordion").filter({hasText:"Festival de ofertas de dezembro"}).last();
  await trace.getByRole("button",{name:/Festival de ofertas de dezembro/}).click();
  await trace.locator(".mb-trace-trigger").first().click();
  await trace.locator("summary").filter({hasText:"Precificação e identificadores"}).click();
  await check("trace",".mb-trace");
  await page.close();
 }
}finally{await browser.close()}
console.log("MOBILE REVIEW",JSON.stringify({failures}));
if(!process.env.MARKBOT_MOBILE_REPORT_ONLY)assert.deepEqual(failures,[]);
