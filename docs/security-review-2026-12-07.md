# MarkBot — revisão defensiva de segurança (07/12/2026)

Base: 420b3a5. Escopo: ambiente local isolado, sem integração real com WhatsApp,
pagamentos ou LLM. Nenhuma alteração de containers, volumes ou credenciais reais.

## Baseline e correções

A primeira bateria de seis testes apresentou uma aprovação e cinco falhas:
ausência de cabeçalhos privados, classificação do limite de JSON, alteração
cross-origin, confiança em identidade remota sem prova e erro de comparação
de assinaturas Unicode. A auditoria Bun identificou Zod transitivo vulnerável
(GHSA-mrhx-c7xc-m3w5, alta, CVSS 7,5) na cadeia do Swagger; o Zod direto
já estava atualizado. Removida a dependência Swagger e desabilitado /docs.
O reteste do lockfile retornou {} (nenhum alerta conhecido pelo scanner).

### API e identidade

- Cabeçalhos no-store, nosniff, DENY, Referrer-Policy, Permissions-Policy e
  Cross-Origin-Resource-Policy; CSP reforçada no Nginx.
- JSON limitado a 256 KiB, profundidade 24, 10.000 nós e 1.000 chaves por
  coleção; bloqueio de chaves perigosas, content encoding inesperado,
  URI longa e tipos não suportados. Webhooks usam leitura limitada a 1 MB.
  Upload multipart limitado a 17 MiB de requisição e 16 MiB por arquivo.
- Autenticação de comandos antes da interpretação do corpo. O hint de
  credencial já vista permite aplicar quota antes do banco, mas não substitui
  a autorização no banco. Tokens inativos continuam rejeitados.
- Sessões locais com expiração de sete dias no servidor, cookies HttpOnly e
  SameSite=Strict, renovação controlada e revogação do token no logout.
  Cookies locais não aceitam credenciais de outros papéis.
- Preview remoto fecha por padrão sem prova adicional do gateway confiável.
  O gateway deve verificar a identidade, retirar cabeçalhos do cliente e
  injetar prova exclusivamente do servidor. Não expor a porta web à internet.
  A configuração antiga de preview remoto exige adaptação; a integração
  com o gateway Tailscale real não foi validada nesta rodada.
- Comparação de assinaturas por bytes, em tempo constante para comprimentos
  iguais. JSON de webhooks inválido é rejeitado sem erro interno. Segredo
  de pagamento em query desativado por padrão; compatibilidade legada
  exige configuração explícita. Logs Nginx não incluem query string.
- Arquivos com tipos permitidos, verificação de integridade SHA-256 e
  limites transacionais de 1.000 arquivos e 128 MiB por conta, 2 GiB de
  armazenamento lógico total. Não substitui antivírus ou decodificação
  completa de arquivos.

### Admissão e proteção de disponibilidade

Nginx: 40 req/s por IP (burst 80 nas APIs comuns), 2.000 req/s globais,
32 conexões por IP e 256 globais; rotas de onboarding, webhook, upload e
redirect com limites próprios. Timeouts de cabeçalho/corpo e de proxy.
A API usa limites por processo, peer real do socket, credencial, conta e
operação cara; não confia em X-Forwarded-For. Limites de autenticação
desconhecida e cooldown após falhas. O mapa em memória tem capacidade
limitada e expiração. Os limites escolhidos são conservadores e precisam
de calibração para clientes atrás de NAT ou proxy compartilhado.
O modo de benchmark test desabilita os limites de volume por padrão;
os testes específicos habilitam explicitamente os controles.

Teste HTTP via Nginx em 127.0.0.1:39001 (projeto isolado):
128 requisições sem credencial, em lotes de até 16; 12 HTTP 401,
68 HTTP 429 da API, 48 HTTP 429 do Nginx, nenhum acesso autorizado.
Sessão legítima respondeu 200 após a contenção. Payload excessivo 413,
cross-origin 403, /docs 404. Não é um teste de DDoS distribuído ou de
saturação de link de rede.

### Infraestrutura e dados

- Rede de banco/Redis interna separada do proxy web; API e worker sem
  capabilities Linux adicionais; no-new-privileges nos serviços.
- Redis com autenticação; novas credenciais geradas localmente pelo
  docker-env.ts somente quando faltarem. Secrets reais não são exibidos.
- Serviço de migração separado com credencial administrativa; runtime
  e leitura usam contas distintas sem superuser. Escrita em pricing,
  marcador de migração e projeção revogada do runtime; ledger, audit
  e eventos com permissões de inserção/leitura, não alteração/exclusão.
  Trigger da projeção SECURITY DEFINER com search_path fixo.
- A aplicação inicia somente após marcador de migração presente.
  API saudável com nova configuração; migrador saiu com código 0.
- A replicação física ainda utiliza a credencial administrativa no
  container de réplica (separar a conta de replicação é trabalho pendente).
- O teste explícito de negação de privilégios SQL/Redis não foi executado:
  a ferramenta bloqueou a operação. Não declarar aprovação desse teste.
  O script check-db-security.ts está incluído como teste isolado pendente.

## Validação executada

110 testes, 4.468 asserções, zero falhas; typecheck aprovado.
12 testes dedicados de segurança: controle de acesso e sessão, credenciais
inválidas/inativas, quotas de requisição, payload, origem, assinatura,
propriedade e integridade de mídia, limites e entradas literais.
Regressões existentes cobrem lógica financeira, idempotência, concorrência,
executor, controle de consentimento, isolamento de contas e privacidade.

Stack isolada real com Redis autenticado e migração/contas separadas:
60 campanhas replicadas, 40 chamadas em fallback (77 ms de teste total),
resumos e detalhes autorizados, worker publicou campanha simulada,
Nginx + navegador: sessão, health, dashboard, reload, mobile aprovados.

## Limites e condições de implantação

Não há garantia de imunidade absoluta. Sem teste de saturação distribuída,
pentest independente, fuzzing prolongado, análise completa de imagens Docker,
auditoria integral de segredos do histórico Git, restauração de desastre,
MFA/SSO, integração real de terceiros, revisão de segurança física ou
proteção de borda externa. Rate limiting em processo não é rate limiting
distribuído entre réplicas. Para exposição pública, exigir TLS, WAF/CDN
com mitigação de DDoS, identidade forte, proxy autenticado, observabilidade
e política de retenção/quotas de dados, além de teste de carga autorizado.
Não foi repetido o benchmark comercial de 10 mil usuários com as novas
políticas ativas. Não extrapolar os números anteriores para essa versão.

As alterações de implantação exigem backup prévio e migração controlada.
docker-local.cmd prepara as credenciais faltantes. Não executar em
produção automaticamente. A configuração de acesso remoto antigo e
webhook secret por query requer revisão explícita antes de atualizar.

Resultados locais: security-before.log, security-first-fix.log,
security-extended.log, security-final-regression.log, security-edge.json,
security-dependencies-before.json, stack-review.json.
