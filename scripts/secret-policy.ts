import {readFile} from "node:fs/promises";
// Report only path and rule; never report matched credential contents.
const rules=[
 {name:"private-key",pattern:/-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/},
 {name:"github-token",pattern:/\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/},
 {name:"aws-access-key",pattern:/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/},
 {name:"google-api-key",pattern:/\bAIza[A-Za-z0-9_-]{35}\b/},
 {name:"live-payment-key",pattern:/\b(?:sk_live_|abc_live_)[A-Za-z0-9_-]{16,}\b/}
];
const git=Bun.spawnSync(["git","ls-files","-z"]);
if(git.exitCode!==0)throw Error("GIT_LIST_FAILED");
const paths=git.stdout.toString().split("\0").filter(Boolean);
const findings:{path:string;rule:string}[]=[];
let scanned=0,skipped=0;
for(const path of paths){
 const file=Bun.file(path);
 if(!await file.exists()||file.size>4*1024*1024){skipped++;continue;}
 const bytes=await readFile(path);
 if(bytes.includes(0)){skipped++;continue;}
 const content=bytes.toString("utf8");scanned++;
 for(const rule of rules)if(rule.pattern.test(content))findings.push({path,rule:rule.name});
}
let history:{scanned:number;skipped:number;findings:{path:string;rule:string}[]}|undefined;
if(process.argv.includes("--history")){
 const list=Bun.spawnSync(["git","rev-list","--objects","--all"]);
 if(list.exitCode!==0)throw Error("GIT_HISTORY_FAILED");
 const objects=new Map<string,string>();
 for(const line of list.stdout.toString().split("\n")){
  const split=line.indexOf(" ");if(split<0)continue;
  const oid=line.slice(0,split);if(/^[a-f0-9]{40,64}$/.test(oid))objects.set(oid,line.slice(split+1));
 }
 const oids=[...objects.keys()];
 const types=Bun.spawnSync(["git","cat-file","--batch-check"],{stdin:Buffer.from(oids.join("\n")+"\n")});
 if(types.exitCode!==0)throw Error("GIT_OBJECT_CHECK_FAILED");
 history={scanned:0,skipped:0,findings:[]};
 const blobs:{oid:string;size:number}[]=[];
 for(const line of types.stdout.toString().split("\n")){
  const [oid,type,size]=line.split(" ");
  if(type!=="blob")continue;
  if(Number(size)>4*1024*1024){history.skipped++;continue;}
  blobs.push({oid,size:Number(size)});
 }
 for(let offset=0;offset<blobs.length;){
  const batch=[];let total=0;
  while(offset<blobs.length&&total+blobs[offset].size<16*1024*1024&&batch.length<500){const item=blobs[offset++];batch.push(item);total+=item.size;}
  const out=Bun.spawnSync(["git","cat-file","--batch"],{stdin:Buffer.from(batch.map(b=>b.oid).join("\n")+"\n"),maxBuffer:20*1024*1024});
  if(out.exitCode!==0)throw Error("GIT_OBJECT_READ_FAILED");
  let cursor=0;
  for(const item of batch){
   const end=out.stdout.indexOf(10,cursor);
   if(end<0||out.stdout.subarray(cursor,end).toString()!==item.oid+" blob "+item.size)throw Error("GIT_OBJECT_FORMAT");
   const content=out.stdout.subarray(end+1,end+1+item.size);cursor=end+2+item.size;
   if(content.includes(0)){history.skipped++;continue;}
   history.scanned++;
   const s=content.toString("utf8");for(const rule of rules)if(rule.pattern.test(s))history.findings.push({path:objects.get(item.oid)??"(unknown)",rule:rule.name});
  }
 }
}
console.log(JSON.stringify({scanned,skipped,findings,history}));
if(findings.length)process.exitCode=1;
if(history?.findings.length)process.exitCode=1;
