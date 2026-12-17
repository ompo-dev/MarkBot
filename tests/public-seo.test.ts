import {expect,test} from "bun:test";
import {guides,homeLinks,legalLinks,site,statusNote} from "../apps/web/seo/content";
import {guideHtml,guideMarkdown,homeSchema,homeNavigation,legalNavigation,llms,llmsFull,robots,sitemap} from "../apps/web/seo/render";
import {legalResponse} from "../apps/web/seo/legal";
import {GET,generateStaticParams} from "../app/[guide]/route";
import {GET as getTerms} from "../app/termos-de-servico/route";
import {GET as getPrivacy} from "../app/politica-de-privacidade/route";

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
test("legal pages are public, discoverable, and have working document navigation",async()=>{
 for(const [i,response] of [getTerms(),getPrivacy()].entries()){
  const page=legalLinks[i],html=await response.text();
  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toContain("text/html");
  expect(response.headers.has("Set-Cookie")).toBe(false);
  expect(html).toContain('<link rel="canonical" href="'+site+page.href+'">');
  expect(html).toContain("<h1>"+page.label+"</h1>");
  expect(html).toContain('href="'+legalLinks[1-i].href+'"');
  expect(html).toContain('id="contato"');
  for(const [,anchor] of html.matchAll(/href="#([^"]+)"/g))expect(html).toContain('id="'+anchor+'"');
  expect(legalNavigation()).toContain('href="'+page.href+'"');
  expect(sitemap()).toContain("<loc>"+site+page.href+"</loc>");
 }
 const html=await legalResponse("privacy",{
  MARKBOT_LEGAL_NAME:"Equipe <Exemplo>",
  MARKBOT_LEGAL_CNPJ:"12.345.678/0001-91",
  MARKBOT_PRIVACY_EMAIL:"privacidade@example.com",
  MARKBOT_CONTACT_PHONE:"5551999999999",
 }).text();
 expect(html).toContain("Equipe &lt;Exemplo&gt;");
 expect(html).toContain("CNPJ 12.345.678/0001-91");
 expect(html).toContain('href="mailto:privacidade@example.com"');
 expect(html).toContain('href="https://wa.me/5551999999999?text=');
 expect(html).not.toContain("<Exemplo>");
});
