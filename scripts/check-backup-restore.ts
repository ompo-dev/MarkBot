import assert from "node:assert/strict";
import {randomBytes,createHash} from "node:crypto";
import {writeFile,mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {saveBackup,loadBackup} from "../services/backup-store";
// Fixed disposable project and database names; no production support here.
if(process.env.MARKBOT_BACKUP_ISOLATED!=="yes")throw Error("ISOLATION_REQUIRED");
const base=["docker","compose","-p","markbot-security-p0p2","-f","compose.validation.yaml","exec","-T"];
function run(args:string[],stdin?:Uint8Array,service="postgres"){
 const r=Bun.spawnSync([...base,service,...args],{stdin,stdout:"pipe",stderr:"pipe"});
 if(r.exitCode!==0)throw Error("BACKUP_DRILL_COMMAND_FAILED:"+args[0]);
 return r.stdout;
}
const query=(db:string,sql:string)=>run(["psql","-U","markbot","-d",db,"-Atc",sql]).toString().trim();
const summary="SELECT json_build_object('users',(SELECT count(*) FROM users),'campaigns',(SELECT count(*) FROM campaigns),'proposals',(SELECT count(*) FROM proposals),'ledger',(SELECT count(*) FROM ledger),'balance',(SELECT coalesce(sum(amount_cents),0) FROM ledger),'deliveries',(SELECT count(*) FROM deliveries),'audit',(SELECT count(*) FROM audit),'media',(SELECT count(*) FROM media),'outbox',(SELECT count(*) FROM job_outbox))";
const started=performance.now(),expected=JSON.parse(query("markbot_load",summary));
assert.ok(expected.campaigns>0,"DRILL_REQUIRES_SYNTHETIC_FIXTURES");
const dump=run(["pg_dump","-U","markbot","-Fc","--no-owner","--no-acl","markbot_load"]);
const key=randomBytes(32),dir=await mkdtemp(join(tmpdir(),"markbot-backup-drill-")),file=join(dir,"fixture.mbk");
const mediaRows=(db:string)=>JSON.parse(query(db,"SELECT coalesce(json_agg(x ORDER BY x.ref),'[]'::json) FROM (SELECT DISTINCT ref,bytes FROM media) x")) as {ref:string;bytes:number}[];
const rows=mediaRows("markbot_load"),entries:{name:string;bytes:Uint8Array}[]=[{name:"database.dump",bytes:dump}];
let mediaBytes=0,created=false;
try{
 for(const row of rows){
  assert.match(row.ref,/^[a-f0-9]{64}$/);assert.ok(row.bytes>0&&row.bytes<=16*1024*1024);
  mediaBytes+=row.bytes;assert.ok(mediaBytes+dump.length<=128*1024*1024);
  const data=run(["cat","/tmp/review-media/"+row.ref],undefined,"api");
  assert.equal(data.length,row.bytes);assert.equal(createHash("sha256").update(data).digest("hex"),row.ref);
  entries.push({name:"media-"+row.ref,bytes:data});
 }
 if(process.argv.includes("--with-media"))assert.ok(rows.length>0,"DRILL_REQUIRES_UPLOADED_MEDIA");
 const bytes=await saveBackup(file,entries,key),backupMs=performance.now()-started;
 const t=performance.now();
 run(["createdb","-U","markbot","markbot_restore_drill"]);created=true;
 const recovered=await loadBackup(file,key);
 run(["pg_restore","-U","markbot","--no-owner","--no-acl","--exit-on-error","-d","markbot_restore_drill"],recovered.find(e=>e.name==="database.dump")!.bytes);
 const restored=JSON.parse(query("markbot_restore_drill",summary));
 assert.deepEqual(restored,expected);
 assert.deepEqual(mediaRows("markbot_restore_drill"),rows);
 for(const row of rows){
  const item=recovered.find(e=>e.name==="media-"+row.ref);assert.ok(item);
  assert.equal(createHash("sha256").update(item.bytes).digest("hex"),row.ref);
  const target=join(dir,row.ref);await writeFile(target,item.bytes,{flag:"wx"});
  assert.equal(createHash("sha256").update(await Bun.file(target).bytes()).digest("hex"),row.ref);
 }
 const result={bytes,backupMs:Math.round(backupMs),restoreMs:Math.round(performance.now()-t),expected,restored,encrypted:true,persistentArchive:true,mediaFilesRestored:rows.length,mediaBytes,passed:true};
 await writeFile(".data/load-results/backup-restore-drill.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{try{if(created)run(["dropdb","-U","markbot","markbot_restore_drill"])}finally{key.fill(0);await rm(dir,{recursive:true,force:true});}}
