import {readFile,writeFile} from "node:fs/promises";
const file=".data/docker.env";
const previous=await readFile(file,"utf8");
const next=previous.replace(/^MARKBOT_CONNECTOR_LAB=.*$/m,"MARKBOT_CONNECTOR_LAB=true");
if(next===previous&&!previous.includes("MARKBOT_CONNECTOR_LAB=true"))throw new Error("Lab setting not found");
await writeFile(file,next);
console.log("Local connector laboratory enabled. Pairing still requires explicit consent.");

