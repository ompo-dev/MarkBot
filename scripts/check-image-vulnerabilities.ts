import assert from "node:assert/strict";
import {mkdir,writeFile,unlink} from "node:fs/promises";
import {resolve} from "node:path";
// Audit image archives only, not running containers or the host Docker socket.
const scanner="aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36";
const patched=process.argv.includes("--patched");
const postgresOnly=process.argv.includes("--postgres-only");
const images=postgresOnly?["markbot-postgres:security-candidate"]:["markbot-api:security-candidate","markbot-web:security-candidate",...(patched?["markbot-postgres:security-candidate","markbot-redis:security-candidate","markbot-clamav:security-candidate"]:["postgres:17-alpine","redis:8-alpine","clamav/clamav:1.5"])];
const out=resolve(".data/load-results"),archive=resolve(out,"security-image-scan.tar"),cache="markbot-trivy-review-cache";
await mkdir(out,{recursive:true});
function docker(args:string[]){
 const p=Bun.spawnSync(["docker",...args],{stdout:"pipe",stderr:"pipe",maxBuffer:32*1024*1024});
 if(p.exitCode!==0)throw Error("DOCKER_SCAN_FAILED "+args[0]+": "+p.stderr.toString().slice(-2000));
 return p.stdout.toString();
}
const common=["run","--rm","--cap-drop=ALL","--security-opt=no-new-privileges","--mount","type=volume,source="+cache+",target=/cache"];
docker([...common,scanner,"image","--cache-dir","/cache","--download-db-only","--timeout","5m"]);
const results=[];
for(const image of images){
 const t=performance.now();
 try{
  const identity=docker(["image","inspect",image,"--format","{{.Id}}"]).trim();
  docker(["save","-o",archive,image]);
  const data=JSON.parse(docker([...common,"--network=none","--mount","type=bind,source="+archive+",target=/image.tar,readonly",scanner,"image","--cache-dir","/cache","--input","/image.tar","--scanners","vuln","--severity","HIGH,CRITICAL","--skip-db-update","--skip-java-db-update","--offline-scan","--format","json","--timeout","5m"]));
  assert.ok(Array.isArray(data.Results),"SCAN_RESULTS_REQUIRED");
  const findings=data.Results.flatMap((r:any)=>(r.Vulnerabilities??[]).map((v:any)=>({target:r.Target,id:v.VulnerabilityID,package:v.PkgName,installed:v.InstalledVersion,fixed:v.FixedVersion??null,severity:v.Severity})));
  const summary={image,identity,high:findings.filter((v:any)=>v.severity==="HIGH").length,critical:findings.filter((v:any)=>v.severity==="CRITICAL").length,findings,ms:Math.round(performance.now()-t)};
  results.push(summary);
  await writeFile(resolve(out,postgresOnly?"security-postgres-retest.json":patched?"security-images-patched.json":"security-images-local.json"),JSON.stringify(results,null,2));
  console.log(JSON.stringify({...summary,findings:undefined}));
 }finally{await unlink(archive).catch(()=>{});}
}
if(results.some(r=>r.high||r.critical))process.exitCode=1;
