import {readFile,writeFile} from "node:fs/promises";
// Remove sensitive diagnostic object dumps from the pinned libsignal dependency.
const path="node_modules/libsignal/src/session_record.js";
const original=await readFile(path,"utf8");
let source=original;
for(const [from,to] of [
 ['console.warn("Session already closed", session);','console.warn("Session already closed");'],
 ['console.info("Closing session:", session);','console.info("Closing session");'],
 ['console.info("Opening session:", session);','console.info("Opening session");'],
 ['console.info("Removing old closed session:", oldestSession);','console.info("Removing old closed session");'],
] as const){
 if(source.includes(from))source=source.replaceAll(from,to);
 else if(!source.includes(to))throw new Error("Unexpected libsignal version; review diagnostics");
}
if(source!==original)await writeFile(path,source);
console.log("Signal session diagnostic object dumps disabled.");
