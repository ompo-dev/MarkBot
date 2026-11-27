// Local UI smoke test with JohnBot's existing jsdom development dependency.
const assert=require("node:assert/strict"),fs=require("node:fs");
const {JSDOM}=require("../../JohnBot/node_modules/jsdom");
const html=fs.readFileSync("apps/web/index.html","utf8"),js=fs.readFileSync("apps/web/app.js","utf8");
async function main(){
 const dom=new JSDOM(html,{url:"http://127.0.0.1:3000/",runScripts:"outside-only"});
 const w=dom.window,d=w.document;
 w.matchMedia=()=>({matches:false});
 w.fetch=async(path)=>{
  const data=path==="/v1/me"?{id:"test",name:"Test admin",role:"ADMIN"}:path==="/v1/connector/whatsapp"?{status:"CONNECTED",enabled:true}:path==="/v1/connector/whatsapp/self"?{enabled:true,connected:true,nativeButtons:false}:path.endsWith("/metrics")?{accepted:0,serverAck:0,deviceDelivered:0,readReported:0,uncertain:0}:path==="/v1/chat"?{reply:"Menu de teste"}:path==="/v1/admin/earnings"?{availableCents:1234}:path==="/v1/connector/whatsapp/groups"?[{key:"test",kind:"GROUP",name:"Grupo de teste",members:25,selected:false}]:[];
  return {ok:true,json:async()=>data};
 };
 try{
  w.eval(js);await new Promise(r=>setTimeout(r,100));
  assert.equal(d.querySelector("#workspace").hidden,false);
  assert.equal(d.querySelector("#view-connections").hidden,false);
  assert.equal(d.querySelector("#connector-self").hidden,false);
  assert.match(d.querySelector("#connector-groups").textContent,/Grupo de teste/);
  assert.equal(d.querySelector("#self-rich-actions").children.length,4);
  d.querySelector('[data-view="operations"]').click();
  assert.equal(d.querySelector("#view-operations").hidden,false);
  assert.equal(d.querySelector("#view-connections").hidden,true);
  d.querySelector('[data-view="conversation"]').click();
  assert.equal(d.querySelector("#view-conversation").hidden,false);
  d.querySelector("#theme-toggle").click();
  assert.equal(d.documentElement.dataset.johnbotColorScheme,"dark");
  assert.equal(w.localStorage.getItem("markbot-theme"),"dark");
  console.log("UI smoke: login, destinations, self-chat, 4 format controls, navigation and theme passed.");
 }finally{w.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
