import {chromium} from "playwright-core";
import {existsSync} from "node:fs";
const url=process.env.MARKBOT_REVIEW_WEB_URL??"http://127.0.0.1:39001";
if(url!=="http://127.0.0.1:39001")throw Error("ISOLATED_WEB_ONLY");
const edge=process.env.CHROMIUM_PATH??"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser=await chromium.launch({executablePath:existsSync(edge)?edge:undefined,headless:true,args:["--no-first-run"]});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}}),errors:string[]=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto(url);await page.locator("#workspace").waitFor({state:"visible",timeout:20000});
 const me=await page.evaluate(async()=>{const r=await fetch("/v1/me");return {status:r.status,actor:await r.json()}});
 if(me.status!==200||me.actor.role!=="ADMIN")throw Error("REAL_SESSION_FAILED");
 const health=await page.evaluate(async()=>{const r=await fetch("/health");return {status:r.status,body:await r.json()}});
 if(health.status!==200||health.body.redis!=="connected")throw Error("REAL_HEALTH_FAILED");
 await page.getByRole("tab",{name:"Anunciante"}).click();
 await page.getByText("Nenhum anúncio criado",{exact:true}).waitFor();
 await page.reload();await page.locator("#workspace").waitFor();
 await page.setViewportSize({width:390,height:844});
 if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2))throw Error("REAL_MOBILE_OVERFLOW");
 if(errors.length)throw Error(errors.join("\n"));
 console.log("REAL NGINX + WEB + API + POSTGRES + REDIS: session, health, dashboard, reload and mobile passed");
}finally{await browser.close()}
