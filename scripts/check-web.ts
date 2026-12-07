import {chromium} from "playwright-core";
import {existsSync} from "node:fs";
import {resolve} from "node:path";
const edge=process.env.CHROMIUM_PATH??"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const browser=await chromium.launch({executablePath:existsSync(edge)?edge:undefined,headless:true,args:["--no-first-run"]});
const errors:string[]=[];
let status="IDLE",method="",disconnects=0,consents=0;
const root=resolve("apps/web/dist"),server=Bun.serve({hostname:"127.0.0.1",port:0,fetch(req){
 const path=new URL(req.url).pathname;
 const json=(v:unknown)=>Response.json(v);
 if(path==="/v1/local/session")return json({ok:true});
 if(path==="/v1/local/qr"||path==="/v1/connector/whatsapp")return json({status,enabled:true,qrAvailable:status==="WAITING"&&method==="qr",code:status==="WAITING"&&method==="code"?"ABCD1234":null});
 if(path==="/v1/connector/whatsapp/qr")return new Response(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG0kAAAAASUVORK5CYII=","base64"),{headers:{"Content-Type":"image/png"}});
 if(path==="/v1/connector/whatsapp/disconnect"){disconnects++;status="IDLE";return json({status});}
 if(path==="/v1/connector/whatsapp/self/consent"){consents++;return json({enabled:true});}
 if(path==="/v1/connector/whatsapp/link")return req.json().then((v:any)=>{method=v.phone?"code":"qr";status="WAITING";return json({status});});
 if(path==="/v1/connector/whatsapp/cancel"){status="IDLE";return json({status});}
 if(path==="/v1/me")return json({id:"demo",name:"Administrador teste",role:"ADMIN"});
 if(path==="/v1/chat")return json({reply:"Olá!"});
 if(path==="/v1/connector/whatsapp/self")return json({enabled:true,connected:true,nativeButtons:false});
 if(path==="/v1/connector/whatsapp/self/metrics")return json({accepted:0,serverAck:0,deviceDelivered:0,readReported:0,uncertain:0});
 if(path==="/v1/connector/whatsapp/groups")return json([{key:"demo",name:"Grupo teste",kind:"GROUP",members:20,selected:false}]);
 if(path==="/v1/admin/earnings")return json({earnedCents:0,availableCents:0});
 if(path.startsWith("/v1/"))return json([]);
 if(path.includes(".."))return new Response(null,{status:404});
 const file=Bun.file(resolve(root,"."+ (path==="/" ? "/index.html":path)));
 if(!existsSync(file.name!))return new Response(null,{status:404});
 return new Response(file,{headers:{"Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' blob:"}});
}});
try{
 const page=await browser.newPage({viewport:{width:1280,height:900}});
 await page.addInitScript(()=>localStorage.setItem("markbot-theme","light"));
 page.on("pageerror",e=>errors.push(e.message));
 // Verify the actual deployed static assets while keeping WhatsApp actions isolated.
 const deployed=process.env.MARKBOT_WEB_TEST_URL;
 if(deployed)await page.route("**/v1/**",async route=>{
  const req=route.request(),url=new URL(req.url());
  const response=await fetch(new URL(url.pathname+url.search,server.url),{method:req.method(),headers:{"Content-Type":"application/json"},body:req.postData()??undefined});
  await route.fulfill({status:response.status,contentType:response.headers.get("content-type")??"application/json",body:Buffer.from(await response.arrayBuffer())});
 });
 await page.goto(deployed??server.url.href);
 await page.locator("#workspace").waitFor({state:"visible",timeout:20000});
 if(!await page.locator(".settings-page .settings-modal.settings-modal-page").count())throw Error("Original settings shell not mounted");
 if(await page.locator(".workspace-shell,#connector-legacy-host,.self-card").count())throw Error("Old hand-written layout is still mounted");
 await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).waitFor({state:"visible"});
 if(await page.locator('[data-view],#theme-toggle,input[type=password]').count())throw Error("Legacy navigation or login mounted");
 if(await page.locator(".settings-page-nav").isVisible())throw Error("Sidebar visible");
 if(await page.locator("html").getAttribute("data-johnbot-color-scheme")!=="dark")throw Error("Theme not fixed to dark");
 if(await page.getByText(/^(Operações|Simulador|Sair do painel)$/).count())throw Error("Legacy screens visible");
 status="CONNECTED";
 if(!await page.locator(".integration-detail-header .integration-status[data-slot=badge]").count())throw Error("Original Badge not mounted");
 await page.locator(".integration-detail-header").getByText("Conectado",{exact:true}).waitFor();
 await page.locator(".settings-modal-row").getByRole("button",{name:/Desconectar/}).first().click();
 await page.getByText("Manter vinculado",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Manter vinculado",exact:true}).click();
 if(disconnects)throw Error("Cancel triggered disconnect");
 await page.locator(".settings-modal-row").getByRole("button",{name:/Desconectar/}).first().click();
 await page.locator(".integration-wizard-dialog").getByRole("button",{name:"Desconectar",exact:true}).click();
 await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).waitFor();
 await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).click();
 await page.getByRole("button",{name:"Mostrar código QR",exact:true}).waitFor();
 await page.getByText("Código de pareamento",{exact:true}).click();
 await page.locator(".integration-wizard-dialog input[type=tel]").fill("5551999999999");
 await page.locator(".integration-wizard-dialog input[type=checkbox]").check();
 await page.getByRole("button",{name:"Obter código",exact:true}).click();
 await page.getByText("ABCD-1234",{exact:true}).waitFor();
 await page.getByRole("button",{name:"Cancelar",exact:true}).click();
 await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).waitFor();
 await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).click();
 await page.locator(".integration-wizard-dialog input[type=checkbox]").check();
 await page.getByRole("button",{name:"Mostrar código QR",exact:true}).click();
 await page.getByAltText("Código QR para vincular o WhatsApp").waitFor();
 await page.waitForFunction(()=>Array.from(document.images).some(i=>i.alt==="Código QR para vincular o WhatsApp"&&i.naturalWidth>0));
 status="CONNECTED";
 await page.getByText("WhatsApp vinculado",{exact:true}).waitFor();
 await page.waitForFunction(()=>sessionStorage.getItem("markbot-pair-consent")===null);
 if(consents!==1)throw Error("Pairing consent not applied exactly once");
 await page.reload();
 await page.locator(".integration-detail-header").getByText("Conectado",{exact:true}).waitFor();
 if(await page.getByRole("button",{name:"Vincular WhatsApp",exact:true}).count())throw Error("Connect action visible while connected");
 if(await page.getByRole("button",{name:/Pausar/}).count())throw Error("Pause action visible");
 await page.setViewportSize({width:390,height:844});
 if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2))throw Error("Horizontal overflow on mobile");
 if(errors.length)throw Error(errors.join("\n"));
 console.log("MarkBot: single screen, fixed dark theme, QR/code pairing, consent, session reload, disconnect confirmation and mobile viewport passed");
}finally{server.stop(true);await browser.close();}
