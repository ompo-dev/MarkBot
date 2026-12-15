import {readFile} from "node:fs/promises";
import {join} from "node:path";
export const dynamic="force-dynamic";
export async function GET(){
 const html=await readFile(join(process.cwd(),"public","markbot-shell.html"),"utf8");
 const phone=process.env.MARKBOT_CONTACT_PHONE;
 const shell=phone&&/^\d{8,15}$/.test(phone)?html.replace("</head>",'<meta name="markbot-contact-phone" content="'+phone+'"></head>'):html;
 return new Response(shell,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
}
