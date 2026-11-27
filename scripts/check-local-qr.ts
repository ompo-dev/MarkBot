export {};
const base="http://127.0.0.1:3000";
const open=await fetch(base+"/v1/local/qr",{method:"POST",headers:{"X-MarkBot-Onboarding":"1",Origin:base}});
const state=await open.json();
console.log("Onboarding",open.status,state.status??state.error);
if(!open.ok)process.exit(1);
const cookie=open.headers.get("set-cookie")?.split(";")[0];
if(!cookie)throw new Error("Cookie missing");
try{
 for(let n=0;n<15;n++){
  const r=await fetch(base+"/v1/connector/whatsapp",{headers:{cookie}});
  const s=await r.json();
  console.log("Pairing",r.status,s.status,s.qrAvailable,s.error);
  if(s.qrAvailable){
   const png=await fetch(base+"/v1/connector/whatsapp/qr",{headers:{cookie}});
   const bytes=new Uint8Array(await png.arrayBuffer());
   if(png.status!==200||png.headers.get("content-type")!=="image/png"||bytes[0]!==137)throw new Error("Invalid QR PNG");
   console.log("Real upstream pairing QR received; PNG validated.");
   break;
  }
  if(s.status==="FAILED"){process.exitCode=1;break;}
  if(n===14)process.exitCode=1;
  await Bun.sleep(1500);
 }
}finally{await fetch(base+"/v1/local/logout",{method:"POST",headers:{cookie,"X-MarkBot-Onboarding":"1",Origin:base}})}
