import {expect,test} from "bun:test";
import {guides,homeLinks,site,statusNote} from "../apps/web/seo/content";
import {guideHtml,guideMarkdown,homeSchema,homeNavigation,llms,llmsFull,robots,sitemap} from "../apps/web/seo/render";
import {GET,generateStaticParams} from "../app/[guide]/route";

test("public SEO pages and Markdown mirrors share the same content and links",async()=>{
 expect(guides).toHaveLength(4);expect(generateStaticParams()).toHaveLength(8);
 for(const g of guides){
  const url=site+"/"+g.slug,html=guideHtml(g),md=guideMarkdown(g);
  expect(html).toContain('<link rel="canonical" href="'+url+'">');
  expect(html).toContain('rel="alternate" type="text/markdown" href="'+url+'.md"');
  expect(html).toContain("<h1>"+g.title+"</h1>");expect(md).toContain("# "+g.title);
  expect(html).toContain(statusNote);expect(md).toContain(statusNote);
  const raw=html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)![1];
  expect(JSON.parse(raw)["@graph"].some((n:any)=>n["@type"]==="BreadcrumbList")).toBe(true);
  expect(html).not.toContain("AggregateRating");expect(html).not.toContain('script src=');
  expect((await GET(new Request(url),{params:Promise.resolve({guide:g.slug})})).headers.get("Content-Type")).toContain("text/html");
  const m=await GET(new Request(url+".md"),{params:Promise.resolve({guide:g.slug+".md"})});
  expect(m.headers.get("Content-Type")).toContain("text/markdown");expect(m.headers.get("X-Robots-Tag")).toContain("noindex");expect(await m.text()).toBe(md);
  expect(llms()).toContain(url+".md");expect(llmsFull()).toContain(md);
  expect(sitemap()).toContain("<loc>"+url+"</loc>");
 }
 expect((await GET(new Request(site+"/unknown"),{params:Promise.resolve({guide:"unknown"})})).status).toBe(404);
 expect(sitemap()).not.toContain(".md</loc>");
 expect(sitemap()).not.toContain("/v1/");
 expect(homeLinks.every(l=>homeNavigation().includes('href="'+l.href+'"'))).toBe(true);
 expect(JSON.parse(homeSchema())["@graph"]).toHaveLength(3);
});
test("search crawler groups preserve private path exclusions and sitemap discovery",()=>{
 for(const group of robots().trim().split("\n\n").filter(s=>s.startsWith("User-agent:"))){
  for(const path of ["/v1/","/webhooks/","/health","/markbot-shell.html","/r/"])expect(group).toContain("Disallow: "+path);
  expect(group).toContain("Allow: /");
 }
 for(const bot of ["OAI-SearchBot","Claude-SearchBot","Googlebot","Bingbot"])expect(robots()).toContain("User-agent: "+bot);
 expect(robots()).toContain("Sitemap: "+site+"/sitemap.xml");
 expect(llms().startsWith("# MarkBot\n\n> ")).toBe(true);
 expect(llms()).toContain("Não há garantia de renda");
});
