// Copy source files byte-for-byte; no generated approximations of the UI.
import ts from "typescript";
import {readFile,writeFile,mkdir,copyFile,stat,readdir} from "node:fs/promises";
import {dirname,join,relative,resolve} from "node:path";
import {createHash} from "node:crypto";
const root=resolve(process.argv[2]??"../JohnBot"),target=resolve("apps/web/johnbot");
const pkg=JSON.parse(await readFile(join(root,"package.json"),"utf8"));
const aliases:Record<string,string>={"solid-js":"src/lib/solid-react-compat.tsx","solid-js/web":"src/lib/solid-web-compat.ts","@solidjs/web":"src/lib/solid-web-compat.ts","solid-js/store":"src/lib/solid-store-compat.ts"};
for(const k of ["alert-dialog","badge","button","combobox","dialog","listbox","polymorphic","progress"])aliases["@kobalte/core/"+k]="src/lib/kobalte-compat.tsx";
for(const k of ["context-menu","dropdown-menu","popover","radio-group","select","slider","switch","tabs","tooltip"])aliases["@kobalte/core/"+k]="src/lib/kobalte-"+(k==="slider"?"compat":k+"-compat")+".tsx";
aliases["@kobalte/core"]="src/lib/kobalte-compat.tsx";
aliases["@norbert_bodziony/bloub"]="src/lib/bloub-compat.tsx";
for(const [name,path] of Object.entries({ui:"components",features:"features",contracts:"contracts",brand:"brand",i18n:"i18n",logging:"logging","team-client":"team-client",telemetry:"telemetry","user-errors":"user-errors"}))aliases["@johnbot/"+name]="src/"+path;
const entries=["src/components/atoms/button.tsx","src/components/atoms/badge.tsx","src/components/atoms/surface.tsx","src/components/atoms/checkbox.tsx","src/components/molecules/form.tsx","src/components/atoms/typography.tsx","src/brand/tokens.css","src/brand/tokens-light.css","src/styles/legacy.css","src/i18n/lazy-catalogs.ts"];
entries.push("src/features/settings/IntegrationLayout.tsx","src/features/settings/brand-marks.tsx","src/brand/AppLogo.tsx","src/components/molecules/item.tsx","src/components/organisms/settings.tsx","src/components/molecules/alert.tsx","src/components/organisms/confirm-dialog.tsx","src/components/atoms/switch.tsx");
const seen=new Map<string,string>(),external=new Set<string>();
async function find(path:string){for(const f of [path,path+".ts",path+".tsx",path+".js",join(path,"index.ts"),join(path,"index.tsx")]){try{if((await stat(f)).isFile())return f;}catch{}}return null;}
async function visit(file:string){
 const rel=relative(root,file).replaceAll("\\","/");if(rel.startsWith("..")||seen.has(rel))return;
 const bytes=await readFile(file);seen.set(rel,createHash("sha256").update(bytes).digest("hex"));
 const dst=join(target,rel);await mkdir(dirname(dst),{recursive:true});await copyFile(file,dst);
 if(!/\.[jt]sx?$/.test(file))return;
 const ast=ts.createSourceFile(file,bytes.toString(),ts.ScriptTarget.Latest,true,file.endsWith("x")?ts.ScriptKind.TSX:ts.ScriptKind.TS);
 const imports=new Set<string>();
 function walk(n:ts.Node){
  if((ts.isImportDeclaration(n)||ts.isExportDeclaration(n))&&n.moduleSpecifier&&ts.isStringLiteral(n.moduleSpecifier)&&!(ts.isImportDeclaration(n)&&n.importClause?.isTypeOnly)&&!(ts.isExportDeclaration(n)&&n.isTypeOnly))imports.add(n.moduleSpecifier.text);
  if(ts.isCallExpression(n)&&n.expression.kind===ts.SyntaxKind.ImportKeyword&&n.arguments[0]&&ts.isStringLiteral(n.arguments[0]))imports.add(n.arguments[0].text);
  ts.forEachChild(n,walk);
 }walk(ast);
 for(const spec of imports){
  // The web host exposes only the original exports used by the integration layout.
  if(spec==="@johnbot/ui"||spec==="@johnbot/brand")continue;
  const alias=Object.keys(aliases).sort((a,b)=>b.length-a.length).find(k=>spec===k||spec.startsWith(k+"/"));
  if(spec.startsWith(".")||alias){const resolved=await find(spec.startsWith(".")?resolve(dirname(file),spec):join(root,aliases[alias!]+spec.slice(alias!.length)));if(!resolved)throw Error("Missing JohnBot import "+spec+" in "+rel);await visit(resolved);}
  else if(!spec.startsWith("node:"))external.add(spec.startsWith("@")?spec.split("/").slice(0,2).join("/"):spec.split("/")[0]);
 }
}
for(const e of entries){const f=await find(join(root,e));if(!f)throw Error(e);await visit(f);}
// Keep the entire upstream component library as source, even components not currently bundled.
// The runtime only imports components used by MarkBot, so unused app features do not enter the build.
async function copyLibrary(folder:string){
 for(const entry of await readdir(join(root,folder),{withFileTypes:true})){
  const rel=(folder+"/"+entry.name).replaceAll("\\","/");
  if(entry.isDirectory()){await copyLibrary(rel);continue;}
  if(!entry.isFile())continue;
  const file=join(root,rel),dst=join(target,rel);
  await mkdir(dirname(dst),{recursive:true});await copyFile(file,dst);
  seen.set(rel,createHash("sha256").update(await readFile(file)).digest("hex"));
 }
}
await copyLibrary("src/components");
const dependencies=Object.fromEntries([...external].sort().map(k=>{const v=pkg.dependencies?.[k]??pkg.devDependencies?.[k];if(!v)throw Error("Unknown dependency "+k);return [k,v==="catalog:"?pkg.workspaces.catalog[k]:v]}));
await writeFile(join(target,"manifest.json"),JSON.stringify({source:"JohnBot",files:Object.fromEntries(seen),aliases,dependencies},null,2)+"\n");
console.log("Copied",seen.size,"original files; dependencies:",dependencies);
