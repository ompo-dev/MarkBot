import {mkdir,writeFile} from "node:fs/promises";
import {randomBytes} from "node:crypto";
await mkdir(".data",{recursive:true});
try{await writeFile(".data/gemini.key","",{flag:"wx",mode:0o600})}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e}
try{await writeFile(".data/docker.env","POSTGRES_PASSWORD="+randomBytes(32).toString("hex")+"\nMARKBOT_CONNECTOR_LAB=false\n",{flag:"wx",mode:0o600});console.log("Docker environment initialized.");}catch(e){if((e as NodeJS.ErrnoException).code!=="EEXIST")throw e;console.log("Existing Docker environment preserved.");}

