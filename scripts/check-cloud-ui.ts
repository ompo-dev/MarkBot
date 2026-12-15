import {chromium} from "playwright-core";
import {existsSync} from "node:fs";
import assert from "node:assert/strict";
const edge="C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser=await chromium.launch({executablePath:existsSync(edge)?edge:undefined,headless:true});
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}}),errors:string[]=[],requests:string[]=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/v1/"))requests.push(r.method()+" "+new URL(r.url()).pathname)});
 await page.goto("http://127.0.0.1:39002");
 await page.locator("#workspace").waitFor({state:"visible"});
 await page.getByText("Demonstração · dados fictícios",{exact:true}).waitFor();
 assert.equal(await page.locator("#cloud-token").isVisible(),false);
 await page.getByRole("tab",{name:"Anunciante",exact:true}).click();
 await page.getByText("Visão do anunciante",{exact:true}).waitFor();
 await page.getByRole("tab",{name:"Owner",exact:true}).click();
 await page.getByText("Visão do Owner",{exact:true}).waitFor();
 await page.getByText("Acessar dados reais",{exact:true}).click();
 await page.locator("#cloud-token").waitFor({state:"visible"});
 assert.equal(await page.locator("#cloud-token").getAttribute("type"),"password");
 assert.deepEqual(requests,[]);
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
 assert.deepEqual(errors,[]);
 console.log("CLOUD UI: app shell, demo label, advertiser, owner, collapsed access, zero real API requests, mobile and JS errors passed");
}finally{await browser.close()}
