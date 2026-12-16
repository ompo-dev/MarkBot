import {guides,site} from "../../apps/web/seo/content";
import {guideHtml,guideMarkdown} from "../../apps/web/seo/render";

export const dynamic="force-static";
export const dynamicParams=false;
export function generateStaticParams(){return guides.flatMap(g=>[{guide:g.slug},{guide:g.slug+".md"}]);}
export async function GET(_request:Request,{params}:{params:Promise<{guide:string}>}){
 const {guide}=await params,markdown=guide.endsWith(".md"),slug=markdown?guide.slice(0,-3):guide;
 const g=guides.find(item=>item.slug===slug);
 if(!g)return new Response("Not found",{status:404});
 const url=site+"/"+slug;
 return new Response(markdown?guideMarkdown(g):guideHtml(g),{headers:{"Content-Type":markdown?"text/markdown; charset=utf-8":"text/html; charset=utf-8","Link":'<'+site+'/llms.txt>; rel="describedby", '+(markdown?'<'+url+'>; rel="canonical"':'<'+url+'.md>; rel="alternate"; type="text/markdown"'),...(markdown?{"X-Robots-Tag":"noindex, follow"}:{})}});
}
