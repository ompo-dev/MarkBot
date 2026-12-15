import {cp,mkdir,readFile,writeFile,rm} from "node:fs/promises";
await mkdir("public",{recursive:true});
for(const file of ["ui.js","style.css","build-version.json","markbot-icon.svg","markbot-logo.svg","chunks","assets"]){
 await rm("public/"+file,{recursive:true,force:true});
 await cp("apps/web/dist/"+file,"public/"+file,{recursive:true});
}
const html=await readFile("apps/web/dist/index.html","utf8");
await writeFile("public/markbot-shell.html",html.replace("</head>",'<meta name="markbot-cloud" content="true"></head>'));
