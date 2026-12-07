import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {writeFile} from "node:fs/promises";
import {sealBackup,openBackup} from "../services/backup-envelope";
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
const key=randomBytes(32),encrypted=sealBackup(dump,key),backupMs=performance.now()-started;
const t=performance.now();
run(["createdb","-U","markbot","markbot_restore_drill"]);
try{
 run(["pg_restore","-U","markbot","--no-owner","--no-acl","--exit-on-error","-d","markbot_restore_drill"],openBackup(encrypted,key));
 const restored=JSON.parse(query("markbot_restore_drill",summary));
 assert.deepEqual(restored,expected);
 const result={bytes:encrypted.length,backupMs:Math.round(backupMs),restoreMs:Math.round(performance.now()-t),expected,restored,encrypted:true,passed:true};
 await writeFile(".data/load-results/backup-restore-drill.json",JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{run(["dropdb","-U","markbot","markbot_restore_drill"]);key.fill(0);}
