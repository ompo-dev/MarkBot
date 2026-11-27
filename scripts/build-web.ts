import {readFile,writeFile,mkdir,copyFile,rm} from "node:fs/promises";
import {resolve,join} from "node:path";
import type {BunPlugin} from "bun";
const root=resolve("apps/web"),vendor=join(root,"johnbot"),manifest=JSON.parse(await readFile(join(vendor,"manifest.json"),"utf8"));
const aliases=Object.keys(manifest.aliases).sort((a,b)=>b.length-a.length);
const plugin:BunPlugin={name:"JohnBot original compatibility aliases",setup(build){build.onResolve({filter:/^\.\/(?:app-catalogs|source-catalogs|format-catalogs|locale-loading)$/},args=>{if(args.importer.replaceAll("\\","/").includes("/johnbot/src/i18n/"))return {path:join(vendor,"src/i18n/lazy-catalogs.ts")};});build.onResolve({filter:/^(?:solid-js|@solidjs\/web|@johnbot\/|@kobalte\/core|@norbert_bodziony\/bloub)/},args=>{
 const key=aliases.find(k=>args.path===k||args.path.startsWith(k+"/"));if(!key)return;
 return {path:Bun.resolveSync(join(vendor,manifest.aliases[key]+args.path.slice(key.length)),root)};
})}};
const out=join(root,"dist");await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
const result=await Bun.build({entrypoints:[join(root,"bootstrap.ts")],outdir:out,target:"browser",format:"esm",splitting:true,naming:{entry:"ui.js",chunk:"chunks/[name]-[hash].js",asset:"assets/[name]-[hash].[ext]"},minify:true,plugins:[plugin],define:{"process.env.NODE_ENV":JSON.stringify("production")}});
if(!result.success)throw Error(result.logs.map(String).join("\n"));
await copyFile(join(root,"index.html"),join(out,"index.html"));
const files=["johnbot/src/brand/tokens.css","johnbot/src/brand/tokens-light.css","johnbot/src/styles/legacy.css","markbot-layout.css"];
await writeFile(join(out,"style.css"),(await Promise.all(files.map(p=>readFile(join(root,p),"utf8")))).join("\n"));
console.log("JohnBot UI built",result.outputs.length,"outputs;",result.outputs.find(x=>x.path.endsWith("ui.js"))?.size,"entry bytes");
