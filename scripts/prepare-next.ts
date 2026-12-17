import {cp,mkdir,readFile,writeFile,rm} from "node:fs/promises";
import {homeIntro} from "../apps/web/seo/content";
import {escapeHtml,homeSchema,homeNavigation,legalNavigation,llms,llmsFull,robots,sitemap} from "../apps/web/seo/render";
await mkdir("public",{recursive:true});
for(const file of ["ui.js","style.css","build-version.json","markbot-icon.svg","markbot-logo.svg","chunks","assets"]){
 await rm("public/"+file,{recursive:true,force:true});
 await cp("apps/web/dist/"+file,"public/"+file,{recursive:true});
}
const html=await readFile("apps/web/dist/index.html","utf8");
const seoHead='<link rel="describedby" href="https://markbot-one.vercel.app/llms.txt"><script type="application/ld+json">'+homeSchema()+'</script>';
const shell=html.replace("</head>",'<meta name="markbot-cloud" content="true">'+seoHead+"</head>").replace('<div id="markbot-root">','<div id="markbot-root"><section class="mb-public-intro"><h1>MarkBot</h1><p>'+escapeHtml(homeIntro)+'</p>'+homeNavigation()+legalNavigation()+'</section>');
await writeFile("public/markbot-shell.html",shell);
await Promise.all([writeFile("public/llms.txt",llms()),writeFile("public/llms-full.txt",llmsFull()),writeFile("public/robots.txt",robots()),writeFile("public/sitemap.xml",sitemap()),cp("apps/web/seo/markbot-guides.css","public/markbot-guides.css")]);
