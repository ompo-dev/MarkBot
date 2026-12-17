import {legalLinks,site} from "./content";
import {escapeHtml,legalNavigation} from "./render";
import {privacy,terms,type LegalDocument,type LegalLink} from "./legal-content";
import {MARKBOT_OFFICIAL_PHONE} from "../../../packages/domain/official-contact";

const e=escapeHtml;
const date="2026-12-17";
const pages={
 terms:{document:terms,path:"/termos-de-servico"},
 privacy:{document:privacy,path:"/politica-de-privacidade"},
} satisfies Record<string,{document:LegalDocument;path:string}>;

const link=(item:LegalLink)=>'<a href="'+e(item.href)+'">'+e(item.label)+'</a>';

function contact(page:keyof typeof pages,env:Record<string,string|undefined>){
 const name=env.MARKBOT_LEGAL_NAME?.trim();
 const cnpj=env.MARKBOT_LEGAL_CNPJ?.trim();
 const email=env.MARKBOT_PRIVACY_EMAIL?.trim();
 const phone=env.MARKBOT_CONTACT_PHONE?.trim()||MARKBOT_OFFICIAL_PHONE;
 const links:LegalLink[]=[];
 if(email&&/^[a-z0-9.!_+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)){
  links.push({href:"mailto:"+email,label:"Enviar e-mail a "+email});
 }
 if(phone&&/^\d{8,15}$/.test(phone)){
  const message=page==="privacy"?"Olá, preciso de atendimento sobre a privacidade no MarkBot.":"Olá, tenho uma dúvida sobre os Termos de Serviço do MarkBot.";
  links.push({href:"https://wa.me/"+phone+"?text="+encodeURIComponent(message),label:"Falar com o MarkBot no WhatsApp"});
 }
 return {
  name:name?name+(cnpj?" · CNPJ "+cnpj:""):undefined,
  links:links.length?links:[{href:"/",label:"Ver o contato no painel do MarkBot"}],
 };
}

export function legalResponse(page:keyof typeof pages,env:Record<string,string|undefined>=process.env){
 const {document,path}=pages[page],info=contact(page,env);
 const title=document.title+" | MarkBot";
 const sections=document.sections.map(section=>`
  <section aria-labelledby="${section.id}">
    <h2 id="${section.id}">${e(section.title)}</h2>
    ${section.paragraphs.map(p=>"<p>"+e(p)+"</p>").join("")}
    ${section.items?.length?"<ul>"+section.items.map(p=>"<li>"+e(p)+"</li>").join("")+"</ul>":""}
    ${section.links?.map(item=>"<p>"+link(item)+"</p>").join("")??""}
  </section>`).join("");
 const related=legalLinks.find(item=>item.href!==path)!;
 const html=`<!doctype html>
<html lang="pt-BR">
<head>
 <meta charset="utf-8">
 <meta name="viewport" content="width=device-width, initial-scale=1">
 <meta name="theme-color" content="#191919">
 <title>${e(title)}</title>
 <meta name="description" content="${e(document.intro)}">
 <link rel="canonical" href="${site+path}">
 <link rel="icon" type="image/svg+xml" href="/markbot-icon.svg">
 <link rel="stylesheet" href="/markbot-guides.css">
</head>
<body>
 <header>
  <a href="/" aria-label="MarkBot, início"><img src="/markbot-logo.svg" alt="MarkBot" width="132" height="39"></a>
  <a class="cta" href="/">Abrir painel</a>
 </header>
 <main class="legal-document">
  <article>
   <h1>${e(document.title)}</h1>
   <p class="review">Atualização em <time datetime="${date}">17 de dezembro de 2026</time></p>
   <p class="intro">${e(document.intro)}</p>
   ${info.name?"<p><strong>"+(page==="privacy"?"Controlador dos dados":"Responsável pelo serviço")+"</strong> · "+e(info.name)+"</p>":""}
   <nav class="legal-index" aria-labelledby="indice">
    <h2 id="indice">Nesta página</h2>
    <ul>${document.sections.map(section=>"<li>"+link({href:"#"+section.id,label:section.title})+"</li>").join("")}<li><a href="#contato">Contato</a></li></ul>
   </nav>
   ${sections}
   <section aria-labelledby="contato">
    <h2 id="contato">Contato</h2>
    <p>${page==="privacy"?"Use este canal para fazer perguntas sobre o tratamento e exercer seus direitos de proteção de dados.":"Use este canal para dúvidas, cancelamentos, contestação de medidas e denúncia de abuso."}</p>
    ${info.links.map(item=>"<p>"+link(item)+"</p>").join("")}
   </section>
  </article>
  <p class="related"><a href="/">Voltar ao painel</a> · ${link(related)}</p>
 </main>
 <footer>${legalNavigation()}</footer>
</body>
</html>`;
 return new Response(html,{headers:{
  "Content-Type":"text/html; charset=utf-8",
  "Cache-Control":"no-store",
  "Content-Security-Policy":"default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options":"nosniff",
  "Referrer-Policy":"no-referrer",
 }});
}
