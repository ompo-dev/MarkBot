// Copy the original frontend source, including complete screens, not just primitives.
import {cp,mkdir,readFile,writeFile,readdir} from "node:fs/promises";
import {resolve,join} from "node:path";
import {createHash} from "node:crypto";
const source=resolve(process.argv[2]??"../JohnBot","src"),target=resolve("apps/web/johnbot/src");
const directories=["components","features","templates","styles","brand","assets"];
for(const dir of directories){await mkdir(join(target,dir),{recursive:true});await cp(join(source,dir),join(target,dir),{recursive:true,force:true});}
for(const entry of await readdir(source,{withFileTypes:true}))if(entry.isFile()&&entry.name.endsWith(".tsx"))await cp(join(source,entry.name),join(target,entry.name));
const manifestPath=resolve("apps/web/johnbot/manifest.json"),manifest=JSON.parse(await readFile(manifestPath,"utf8"));
async function record(dir:string){for(const e of await readdir(join(target,dir),{withFileTypes:true})){const name=dir+"/"+e.name;if(e.isDirectory())await record(name);else if(e.isFile())manifest.files["src/"+name]=createHash("sha256").update(await readFile(join(target,name))).digest("hex");}}
for(const dir of directories)await record(dir);
for(const entry of await readdir(source,{withFileTypes:true}))if(entry.isFile()&&entry.name.endsWith(".tsx"))manifest.files["src/"+entry.name]=createHash("sha256").update(await readFile(join(target,entry.name))).digest("hex");
await writeFile(manifestPath,JSON.stringify(manifest,null,2)+"\n");
console.log("JohnBot screen source snapshot:",Object.keys(manifest.files).length,"files");
