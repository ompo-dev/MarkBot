import {readFile,writeFile,mkdir,rm} from "node:fs/promises";
import {createHash} from "node:crypto";
import {resolve,join} from "node:path";
import type {BunPlugin} from "bun";
const root=resolve("apps/web"),vendor=join(root,"johnbot"),manifest=JSON.parse(await readFile(join(vendor,"manifest.json"),"utf8"));
const aliases=Object.keys(manifest.aliases).sort((a,b)=>b.length-a.length);
const plugin:BunPlugin={name:"JohnBot original compatibility aliases",setup(build){build.onResolve({filter:/^\.\/(?:app-catalogs|source-catalogs|format-catalogs|locale-loading)$/},args=>{if(args.importer.replaceAll("\\","/").includes("/johnbot/src/i18n/"))return {path:join(vendor,"src/i18n/lazy-catalogs.ts")};});build.onResolve({filter:/^(?:solid-js|@solidjs\/web|@johnbot\/|@kobalte\/core|@norbert_bodziony\/bloub)/},args=>{
 if(args.path==="@johnbot/ui")return {path:join(root,"johnbot-ui-exports.ts")};
 if(args.path==="@johnbot/brand")return {path:join(root,"markbot-logo.tsx")};
 const key=aliases.find(k=>args.path===k||args.path.startsWith(k+"/"));if(!key)return;
 return {path:Bun.resolveSync(join(vendor,manifest.aliases[key]+args.path.slice(key.length)),root)};
})}};
const out=join(root,"dist");await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});
const result=await Bun.build({entrypoints:[join(root,"bootstrap.ts")],outdir:out,target:"browser",format:"esm",splitting:true,naming:{entry:"ui.js",chunk:"chunks/[name]-[hash].js",asset:"assets/[name]-[hash].[ext]"},minify:true,plugins:[plugin],define:{"process.env.NODE_ENV":JSON.stringify("production")}});
if(!result.success)throw Error(result.logs.map(String).join("\n"));
await mkdir(join(out,"assets"),{recursive:true});
await writeFile(join(out,"assets","markbot-social-v1.png"),await readFile(join(root,"markbot-social-v1.png")));
for(let i=0;i<3;i++)await writeFile(join(out,"assets",`mock-creative-${i}.svg`),await readFile(join(root,`mock-creative-${i}.svg`)));
// Same-origin synthetic preview video; no CSP exceptions needed.
await writeFile(join(out,"assets","mock-creative-video.mp4"),Buffer.from("AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAANLbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAnZ0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAKAAAABgAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAAAAABAAAAAAHubWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAUABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABmW1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAVlzdGJsAAAAuXN0c2QAAAAAAAAAAQAAAKlhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAKAAYABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAL2F2Y0MBQsAK/+EAF2dCwArZAo2wEQAAAwABAAADAAoPEiZIAQAFaMuDyyAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAJKAAAAAAAAAAYc3R0cwAAAAAAAAABAAAACgAACAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAACgAAAAEAAAA8c3RzegAAAAAAAAAAAAAACgAAAbIAAABJAAAACgAAAAoAAAAKAAAACgAAAAoAAAAKAAAACgAAAAkAAAAUc3RjbwAAAAAAAAABAAADewAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjEuNy4xMDMAAAAIZnJlZQAAAlJtZGF0AAABrmWIhB////BhFAAEBf+KAAICkcAAvCC7gACFH/AFEyIBDvNtTW1tbW1tbW1//EPgqoQINx/4ArIjAY7jbV6f//+C4nA4ABgAAQEwAxAPgH78AYbaJnVeFodXbb/tbW1tbX//9gtH4OAAZAAEBJTHwG68AYrSNlVe9PT/wh/sF3gAvMZhSihCrI2+N2kv4zKs0VV6MN2TKq8LQQ1TTbb/9ra+P/6oEongAJk2Ep4hA+nsQz//4fQKpUIATrFsW8HQjIOhGWuEP/8FQlCW2vGVSRIqr3/T0/8IfwYcwRGI4hWiVWEkzdr8AF5DMKXghRlNQ3a8FQCeZ8ZlJmiqvQGXtO1tC0EPVNP/DtbX+3/oFgn5MyCxFhgXi0NVDXbbTT/+AYLCC7AAplsxT0rFZqC6IJvPq8DpjlgGV6ezIDQQwThgGnrp6f+f/oFgWgAPCElKmpV6XK3qGPgL/u/Nc5M+1Da2tr/L/0GiGvwAKsOsQjldjEzUMiOiazfAqN3a+PphsNdP/CH/BUFEIFgY/4ArIyAYzzbV9ra2tra2tra8B//wVUIF3fwBRMzAQzjbV/4AAABFQZo4P4W5jcAJ0am5k51ELiFxC/BQbAcFcksDgrklsHBXNLdTcERYaqU9oQ/P9jEM+sQuIX4gSDhXpLDwr0lvHhXpLfDMAAAABkGaVA/g9gAAAAZBmmBvB7AAAAAGQZqAbwewAAAABkGaoF8HsAAAAAZBmsBfB7AAAAAGQZrgTwewAAAABkGbAPwewAAAAAVBmyHwew==","base64"));
const files=["johnbot/src/brand/tokens.css","johnbot/src/brand/tokens-light.css","johnbot/src/styles/legacy.css","markbot-layout.css"];
await writeFile(join(out,"style.css"),(await Promise.all(files.map(p=>readFile(join(root,p),"utf8")))).join("\n"));
const html=await readFile(join(root,"index.html"),"utf8");
for(const name of ["markbot-icon.svg","markbot-logo.svg"])await writeFile(join(out,name),await readFile(join(root,name)));
const version=async(name:string)=>createHash("sha256").update(await readFile(join(out,name))).digest("hex").slice(0,16);
const buildVersion=createHash('sha256').update(html).update(await readFile(join(out,'markbot-icon.svg'))).update(await readFile(join(out,'markbot-logo.svg'))).update(await readFile(join(out,'assets','markbot-social-v1.png'))).update(await readFile(join(out,'style.css'))).update(result.outputs.map(x=>x.hash??x.path).sort().join('|')).update(await readFile(join(out,'ui.js'))).digest('hex');
await writeFile(join(out,'build-version.json'),JSON.stringify({version:buildVersion}));
await writeFile(join(out,"index.html"),html.replace('</head>',`<meta name="markbot-build" content="${buildVersion}"></head>`).replace('href="/style.css"',`href="/style.css?v=${await version("style.css")}"`).replace('src="/ui.js"',`src="/ui.js?v=${await version("ui.js")}"`));
console.log("JohnBot UI built",result.outputs.length,"outputs;",result.outputs.find(x=>x.path.endsWith("ui.js"))?.size,"entry bytes");
