import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {writeFile,mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {saveBackup,loadBackup} from "../services/backup-store";
// Fixed disposable project and database names; no production support here.
if(process.env.MARKBOT_BACKUP_ISOLATED!=="yes")throw Error("ISOLATION_REQUIRED");
const base=["docker","compose","-p","markbot-security-p0p2","-f","compose.validation.yaml","exec","-T","postgres"];
function run(args:string[],stdin?:Uint8Array){
 const r=Bun.spawnSync([...base,...args],{stdin,stdout:"pipe",stderr:"pipe"});
 if(r.exitCode!==0)throw Error("BACKUP_DRILL_COMMAND_FAILED:"+args[0]);
 return r.stdout;
}
const query=(db:string,sql:string)=>run(["psql","-U","markbot","-d",db,"-Atc",sql]).toString().trim();
const summary="SELECT json_build_object('users',(SELECT count(*) FROM users),'campaigns',(SELECT count(*) FROM campaigns),'proposals',(SELECT count(*) FROM proposals),'ledger',(SELECT count(*) FROM ledger),'balance',(SELECT coalesce(sum(amount_cents),0) FROM ledger),'deliveries',(SELECT count(*) FROM deliveries),'audit',(SELECT count(*) FROM audit))";
const started=performance.now(),expected=JSON.parse(query("markbot_load",summary));
assert.ok(expected.campaigns>0,"DRILL_REQUIRES_SYNTHETIC_FIXTURES");
const dump=run(["pg_dump","-U","markbot","-Fc","--no-owner","--no-acl","markbot_load"]);
const key=randomBytes(32),dir=await mkdtemp(join(tmpdir(),"markbot-backup-drill-")),file=join(dir,"fixture.mbk");
const media=Buffer.from("synthetic media recovery fixture");
const bytes=await saveBackup(file,[{name:"database.dump",bytes:dump},{name:"media-fixture",bytes:media}],key),backupMs=performance.now()-started;
const t=performance.now();
run(["createdb","-U","markbot","markbot_restore_drill"]);
try{
 const recovered=await loadBackup(file,key);
 assert.deepEqual(recovered.find(e=>e.name==="media-fixture")?.bytes,media);
 run(["pg_restore","-U","markbot","--no-owner","--no-acl","--exit-on-error","-d","markbot_restore_drill"],recovered.find(e=>e.name==="database.dump")!.bytes);
 const restored=JSON.parse(query("markbot_restore_drill",summary));
 assert.deepEqual(restored,expected);
 const result={bytes,backupMs:Math.round(backupMs),restoreMs:Math.round(performance.now()-t),expected,restored,encrypted:true,persistentArchive:true,syntheticMediaRestored:true,passed:true};
 await writeFile(".data/load-results/backup-restore-drill.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{try{run(["dropdb","-U","markbot","markbot_restore_drill"])}finally{key.fill(0);await rm(dir,{recursive:true,force:true});}}
