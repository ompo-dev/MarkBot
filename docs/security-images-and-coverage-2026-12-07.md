# MarkBot — auditoria de imagens e cobertura de segurança

Base: 6f7e723. Todos os testes ocorreram em bases e containers isolados,
sem publicação real, LLM, pagamentos, alterações de credenciais reais ou
implantação no ambiente em execução.

## API e configuração

- Autenticação obrigatória por padrão nas rotas privadas de leitura,
  além da barreira já existente para comandos. Preview remoto permanece
  em lista explícita, com confirmação MFA assinada pelo gateway.
- Regressão cobre automaticamente as 79 rotas privadas registradas:
  todas rejeitaram requisições anônimas e retornaram no-store.
- As 52 rotas privadas de alteração rejeitaram requisições cross-origin
  com credencial sintética válida, sem alteração do total de auditorias.
  Não é fuzzing autenticado de todas as variantes de cada endpoint.
- Perfil MARKBOT_MODE=production rejeita configuração insegura antes
  de abrir conexões ou iniciar servidor: onboarding local, schema não
  gerenciado, Redis sem autenticação, scanner obrigatório ausente,
  segredo de webhook por query, lab connector e configuração remota
  incompleta. Teste de 12 configurações inválidas. Não atesta a existência
  ou eficácia de serviços externos.
- 122 testes, 7.794 asserções, typecheck, build e navegador aprovados;
  bun audit sem alertas.

## Resistência local

120 intervalos de tráfego normal (126 segundos de execução real):
1.200/1.200 respostas legítimas 200, 120/120 entradas inválidas 400,
zero bloqueios indevidos. P50 3 ms, P95 7 ms, P99 19 ms.
Teste através do Nginx, Redis distribuído e API, sem desativar os limites.
O script aceita duração configurável de 30 a 7.200 intervalos. Não houve
execução de duas horas, teste comercial de 10 mil usuários com limites
ativos nem teste de DDoS distribuído.

## Auditoria local de imagens

Trivy 0.77.0, imagem oficial fixada por digest no script
check-image-vulnerabilities.ts. O scanner recebeu somente arquivos de
imagem exportados por docker save, montados read-only, sem Docker socket
ou acesso aos containers em execução. Download da base de CVEs em etapa
separada; análise offline com rede desabilitada. Nenhum filtro de CVE
individual ou exclusão de CVEs sem correção. Escopo: HIGH e CRITICAL.

| Imagem | High antes | Critical antes | High depois | Critical depois |
|---|---:|---:|---:|---:|
| API/worker | 54 | 0 | 0 | 0 |
| Frontend/Nginx | 13 | 0 | 0 | 0 |
| PostgreSQL | 39 | 1 | 0 | 0 |
| Redis | 7 | 0 | 0 | 0 |
| ClamAV | 7 | 0 | 0 | 0 |
| Total | 120 | 1 | 0 | 0 |

Ocorrências por pacote e alvo, não CVEs únicas. As 54 ocorrências da
API anterior estavam no sistema Debian. Nova base Bun Alpine com
atualizações do sistema. Nginx, PostgreSQL, Redis e ClamAV receberam
atualizações Alpine. PostgreSQL continha Go stdlib vulnerável no gosu:
substituído por su-exec nativo, compatível com as invocações usadas pelo
entrypoint. A primeira substituição por link e a segunda por cópia ainda
deixaram 26 achados atribuídos à camada antiga; remoção explícita em uma
camada e instalação do substituto em outra permitiram ao scanner reconhecer
a exclusão. Não houve supressão de alertas. As camadas históricas do
upstream não são executadas; não é promessa de inexistência de falhas
desconhecidas ou de severidades fora do escopo.

Identidades das imagens candidatas verificadas:

- API: sha256:919bd25507d1e71654eb535528656a4fc7f84d4dbdfefaf385aa8508aaa66907
- Web: sha256:4417c5dbc47627b2db3fea32e38f4ef31c6b110c8aaf994cc79c902cc9a7da2c
- PostgreSQL: sha256:c6bbdcf06a1a66ccf4fa678fcfc099c569d9acaa706c0900d9aa669bde01fb24
- Redis: sha256:995a049017fddb3c39a416e8aa2c2cbb7a4341b1c8ab2ea0647ddc7cb66a454f
- ClamAV: sha256:bc11f1cf0396967e956c7a3e2b3afc6b9c7c66277df5e0e3e81216b317e1cfee

As imagens foram testadas com compose.validation.yaml,
compose.antivirus.validation.yaml e compose.security-candidate.yaml.
Migração, 60 campanhas replicadas, 40 leituras em fallback, resumo/detalhe,
identidade dedicada, upload/download e EICAR, worker simulado e navegador
real aprovados. Após a última reconstrução do PostgreSQL, repetimos
replicação, fallback, navegador e admissão distribuída (8 admitidas,
24 limitadas em dois clientes, falha fechada na indisponibilidade).
O Compose operacional e a matriz CI foram atualizados para construir as
imagens corrigidas, não somente analisar as imagens upstream. A execução
remota do Actions ainda não foi confirmada. Uma futura construção pode
ter versões diferentes: repetir scan antes de implantação.

## Requisitos restantes

Continuam bloqueando aprovação pública: WAF/CDN e mitigação DDoS externa,
MFA real, teste explícito das permissões SQL anteriormente bloqueado,
rotação de credenciais reais, backup operacional automático e externo
com custódia de chave e PITR, fuzzing autenticado integral, alertas
externos, carga comercial de 10 mil sob políticas reais, teste de horas
e pentest independente. Não foi executada nenhuma operação de
implantação real nesta rodada.

Evidências locais: security-route-coverage.log, security-coverage-final.log,
security-release-regression.log, security-resilience.json,
security-images-local.json, security-images-patched.json (segunda análise,
PostgreSQL ainda com 26 achados), security-postgres-retest.json (última
análise do PostgreSQL), stack-review.json, security-antivirus.json,
distributed-admission.json.
