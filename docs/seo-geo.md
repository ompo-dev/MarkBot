# SEO e GEO do MarkBot

## Objetivo e fonte editorial

Público inicial: Brasil, em português. Intenções principais: anunciar em
grupos do WhatsApp; divulgar empresas locais; monetizar grupos e comunidades;
entender custos, consentimento, alcance e o modelo de marketplace.
O conteúdo público vive em `apps/web/seo/content.ts`; HTML e Markdown são
gerados da mesma fonte, sem depender de JavaScript ou banco de dados.
Atualizar a data de revisão apenas quando o conteúdo for efetivamente revisto.

## Descoberta

- /llms.txt: índice Markdown segundo a proposta llmstxt.org.
- /llms-full.txt: versão consolidada, complementar.
- /robots.txt: descoberta pública e restrições a rotas operacionais.
- /sitemap.xml: apenas URLs HTML canônicas; espelhos Markdown com noindex.
- Quatro guias públicos HTML e Markdown; dados estruturados Organization,
  WebSite, WebPage e BreadcrumbList, sem avaliações ou ofertas inventadas.
- Links de navegação na interface principal e nos guias.
- Metadados Open Graph e Twitter Cards com a identidade existente.

Robots.txt não substitui autenticação. A proteção das APIs permanece no
backend. A permissão de rastreamento público não implica recomendação
garantida. A política de treinamento dos crawlers não foi restringida nesta
rodada: o conteúdo público pode ser rastreado, sem acesso a dados privados.

## Próximas etapas de aquisição e mensuração

1. Verificar a propriedade no Google Search Console e Bing Webmaster Tools;
   enviar /sitemap.xml e inspecionar as URLs publicadas. Não adicionar um
   token de verificação inventado. Usar conta autorizada.
2. Acompanhar semanalmente impressões, cliques, CTR e consultas por intenção,
   páginas indexadas, tráfego de referência de mecanismos de busca e IA
   e conversão em pareamentos consentidos. Não identificar usuários sem
   consentimento. Medir a taxa de conversão em etapas reais, não mock.
3. Validar respostas de busca por IA com amostras de perguntas neutras
   (ex.: "como monetizar grupos de WhatsApp?"), registrar data, fontes,
   se o MarkBot é citado e se a descrição é correta. Não manipular avaliações.
4. Publicar evidências reais de pilotos autorizados, resultados verificáveis,
   documentação de privacidade e termos revisados e preços quando liberados.
   Buscar referências editoriais legítimas de comunidades, parceiros e
   publicações; não comprar backlinks nem gerar páginas regionais repetitivas.
5. Migrar canonical, sitemap, llms e metadados juntos se houver domínio
   próprio. Não prometer renda nem apresentar dados sandbox como resultados.

Referências: https://llmstxt.org/ ;
https://developers.google.com/search/docs/fundamentals/ai-optimization-guide ;
https://developers.openai.com/api/docs/bots ;
https://www.bing.com/webmasters/help/webmaster-guidelines-30fba23a .
