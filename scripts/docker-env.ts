import {mkdir,writeFile,readFile,appendFile} from "node:fs/promises";
import {randomBytes} from "node:crypto";
await mkdir(".data",{recursive:true});
try{await writeFile(".data/gemini.key","",{flag:"wx",mode:0o600})}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e}
try{await writeFile(".data/docker.env","POSTGRES_PASSWORD="+randomBytes(32).toString("hex")+"\nMARKBOT_CONNECTOR_LAB=false\n",{flag:"wx",mode:0o600});console.log("Docker environment initialized.");}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;console.log("Existing Docker environment preserved.");}
const current=await readFile(".data/docker.env","utf8"),missing:string[]=[];
for(const key of ["REDIS_PASSWORD","MARKBOT_RUNTIME_DB_PASSWORD","MARKBOT_READ_DB_PASSWORD","MARKBOT_REPLICATION_DB_PASSWORD"]){
 const entries=current.split(/\r?\n/).filter(line=>line.startsWith(key+"="));
 if(entries.length>1||entries.length===1&&!/^[a-f0-9]{64}$/.test(entries[0].slice(key.length+1)))throw Error("INVALID_EXISTING_SECRET_"+key);
 if(!entries.length)missing.push(key+"="+randomBytes(32).toString("hex"));
}
if(missing.length){await appendFile(".data/docker.env","\n"+missing.join("\n")+"\n");console.log("Additional service credentials initialized.");}

