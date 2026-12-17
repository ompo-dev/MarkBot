import {chromium} from "playwright-core";
import {existsSync,mkdirSync} from "node:fs";
import assert from "node:assert/strict";
const edge="C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser=await chromium.launch({...(existsSync(edge)?{executablePath:edge}:{}),headless:true});
const root=process.env.MARKBOT_TEST_URL??"http://127.0.0.1:39003";
mkdirSync(".data/contact-review",{recursive:true});
const results=[];
try{
 for(const width of [320,390,1440]){
  const page=await browser.newPage({viewport:{width,height:850},reducedMotion:"reduce"});
  const errors:string[]=[],submitted:unknown[]=[];
  let connectionId:string|null=null;
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/v1/**",r=>{
   const path=new URL(r.request().url()).pathname;
   if(path.endsWith("/link")){submitted.push(r.request().postDataJSON());return r.fulfill({json:{id:"pairing-fixture",status:"WAITING"}});}
   return r.fulfill({json:path.endsWith("/capabilities")?{owner:false}:path==="/v1/connector/whatsapp"?{status:connectionId?"CONNECTED":"IDLE",enabled:true,connections:connectionId?[{id:connectionId,status:"CONNECTED",saved:true,accountName:"Conta teste",maskedNumber:"+•••••••••0000"}]:[]}:{earnings:{earnedCents:0,availableCents:0,pendingCents:0},earningsSeries:[],groups:[]}});
  });
  await page.goto(root);
  await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).click();
  assert.equal(await page.getByRole("link",{name:"Abrir WhatsApp"}).getAttribute("href"),"https://wa.me/555121850797?text=markbot");
  await page.getByText("Código de pareamento",{exact:true}).click();
  const input=page.locator('input[type="tel"]');
  assert.equal(await input.inputValue(),"+55");
  await input.fill("51999990000");assert.equal(await input.inputValue(),"+55 (51) 99999-0000");
  await input.fill("+55 (55) 3333-0000");assert.equal(await input.inputValue(),"+55 (55) 3333-0000");
  await page.getByRole("checkbox",{name:/Sou titular da conta/}).check();
  await input.fill("+44 7700 900123");
  const submit=page.getByRole("button",{name:"Obter código",exact:true});
  await submit.click();
  await page.getByText("Informe um DDD válido e o número brasileiro (+55).",{exact:true}).waitFor();
  assert.equal(submitted.length,0);
  await input.fill("5551999990000");
  assert.equal(await input.inputValue(),"+55 (51) 99999-0000");
  await page.screenshot({path:".data/contact-review/"+width+"-pair.png",animations:"disabled"});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
  await Promise.all([page.waitForRequest(r=>r.method()==="POST"&&new URL(r.url()).pathname.endsWith("/link")),submit.click()]);
  await page.waitForTimeout(200);
  assert.deepEqual(submitted,[{consent:true,phone:"5551999990000"}]);
  connectionId="00000000-0000-4000-8000-000000000001";await page.reload();
  const contact=page.getByRole("link",{name:"Abrir WhatsApp"});
  await contact.waitFor();
  assert.equal(await contact.getAttribute("href"),"https://wa.me/555121850797?text=markbot");
  await page.screenshot({path:".data/contact-review/"+width+"-connected.png",animations:"disabled"});
  connectionId="00000000-0000-4000-8000-000000000002";await page.reload();await contact.waitFor();
  assert.equal(await contact.getAttribute("href"),"https://wa.me/555121850797?text=markbot");
  connectionId=null;await page.reload();await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).waitFor();
  assert.equal(await contact.getAttribute("href"),"https://wa.me/555121850797?text=markbot");
  assert.deepEqual(errors,[]);
  results.push({width,mask:true,invalidBlocked:true,normalizedSubmission:true,officialContact:true,availableWithoutPairing:true,errors:errors.length});
  await page.close();
 }
}finally{await browser.close();}
console.log("WHATSAPP_CONTACT_UI",JSON.stringify(results));
