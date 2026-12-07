# MarkBot — revisão transversal da stack (07/12/2026)

Base: `fb3f677`. Testes isolados, sem WhatsApp, LLM, pagamentos reais ou dados de produção.

## Mudanças

| Camada | Alterações |
|---|---|
| Frontend | Polling sem sobreposição no dashboard, descarte de resultados de outra conta/rota, pausa em abas ocultas, limites de tempo, bloqueio de duplo clique, tratamento de resposta incerta sem reenvio automático de POST, consentimento associado ao ID do pareamento, listas de 50 itens com carregamento adicional e montagem de detalhes após abertura. Layout JohnBot e tema escuro preservados. |
| API | Autenticação antes de reservar conexão do snapshot de leitura; 404/400 para rotas/JSON inválidos, 503 para dependências indisponíveis; agrupamento de grupos com Set; overview do anunciante em lote usando o read side. |
| Backend | Locks ordenados campanha/destino para aprovação, lock por campanha para checkout, confirmação de pagamento, cancelamento e ack; proteção de autoaprovação concorrente; deduplicação atômica do evento de pagamento; consentimento do self-chat e checkout vinculado à identidade conectada autorizada. |
| PostgreSQL | Índices de estado, hold, expiração, notificações e campanhas em espera; matching evita buscar novamente o inventário a cada ocorrência; relatórios em sete consultas, independentemente do número de campanhas na leitura. |
| BullMQ | Relay não disputa o fence global do marketplace; atribuição de lote com predicado reavaliado sob concorrência; não envia lote vazio; preserva retries e IDs estáveis. |
| Worker | Relay imediato ao iniciar, shutdown aguarda relay em curso, limpeza periódica limitada a uma vez por minuto. |
| Redis | AOF com fsync a cada segundo e política explícita noeviction; volume persistente. |

## Bateria de carga

| Usuários | Requisições | RPS médio | P95 ms | P99 ms | Tempo s | Erros inesperados |
|---:|---:|---:|---:|---:|---:|---:|
| 2.000 | 24.159 | 1.477,15 | 705 | 1.258 | 16,36 | 0 |
| 5.000 | 60.295 | 1.551,80 | 1.786 | 3.063 | 38,85 | 0 |
| 10.000 | 345.783 | 2.489,53 | 3.177 | 4.081 | 138,90 | 0 |

Total: 430.237 requisições, 78/78 asserções de resultados, 96 testes de regressão
e 3.197 asserções de teste, typecheck e build web aprovados.
Na rodada de 10 mil: 5.000 grupos, 5.000 campanhas, 385 cancelamentos,
4.615 pares no fluxo comercial, 3.955 campanhas pagas/concluídas,
4.314 publicações liquidadas, 5.756 rejeições esperadas.
Zero divergências financeiras, reservas duplicadas, publicações reais, campanhas
presas em espera, jobs falhos ou sinais pendentes.
224.768 requisições de autenticação sustentadas por 60 s (P95 32 ms, P99 36 ms).

Comparação com a rodada anterior de 10 mil, também com limite lógico de 128 sockets
JSON e 60 s de autenticação sustentada:

| Indicador | Antes | Depois |
|---|---:|---:|
| P95 global (ms) | 6.374 | 3.177 |
| P99 global (ms) | 16.896 | 4.081 |
| Throughput médio (req/s) | 1.859,26 | 2.489,53 |
| Decisões (s) | 24,96 | 8,58 |
| Alterações/reenvios (s) | 6,26 | 3,22 |
| Checkout e pagamentos (s) | 39,29 | 10,38 |
| Aprovação P95 (ms) | 14.353 | 3.806 |
| Checkout P95 (ms) | 15.109 | 2.435 |
| Confirmação pagamento P95 (ms) | 19.139 | 4.325 |
| Matching P95 (ms) | 7.643 | 7.898 |
| Lock exclusivo (tempo acumulado ms) | 613.034,3 | 31.529,5 |
| Aquisições de lock exclusivo | 34.604 | 5.049 |

Os percentis agregados incluem autenticação sustentada. As rodadas de 2 e
5 mil anteriores tinham outro transporte, portanto comparação não estritamente
controlada. O primeiro teste de 2 mil ocorreu antes da mudança de relatórios em
lote; os de 5 e 10 mil já a incluem. O RSS máximo amostrado da API foi 202,91 MiB
e o final 183,67 MiB na rodada de 10 mil; não se conclui ausência de vazamento
de memória a longo prazo.

## Validação por camada

- Navegador real (Edge/Playwright): pareamento QR e código **mock**, consentimento
  associado ao ID, confirmação de desconexão, reload, tema escuro, 125 grupos e
  125 campanhas sintéticos, páginas de 50/100 itens, busca, montagem sob demanda,
  rastreabilidade Owner, viewport de 390 px. Sem exceções de página.
- Nginx + React + API + PostgreSQL + Redis reais em compose de validação:
  sessão local, endpoint de saúde, dashboard vazio, reload e viewport móvel.
  Foi necessário um bridge separado apenas para o web (porta local 39001);
  API/bancos/worker permanecem na rede interna.
- Réplica física PostgreSQL: 60 campanhas replicadas; escrita via read side
  rejeitada; 40 chamadas autenticadas concorrentes com réplica indisponível
  completadas pelo primário. Teste total do fallback/validação: 72 ms.
  Relatório de 60 campanhas: sete consultas. Não houve promoção de réplica.
- PostgreSQL concorrente: 100 campanhas com aprovação manual disputando
  um grupo e horários conflitantes, exatamente um hold; outras 100 pré-pagas
  com autoaprovação, exatamente um hold; nenhuma reserva sobreposta.
- Adversarial: 100 pares, 100 corridas de cadastro e de revisão, 100 chaves
  idempotentes, 100 acessos indevidos bloqueados, 50 corridas decisão, 31
  checkouts/pagamentos concorrentes, 100 tentativas de aprovação vencida
  e 25 conversas reiniciadas. Zero violações.
- BullMQ: 520 sinais, retry transitório, falha permanente retida,
  relay sem recriar job falho, retry manual com zero pendências.
- Worker real: campanha simulada preparada em relógio de teste anterior,
  publicação realizada pelo processo worker normal e confirmada após restart.
- Redis 8: verificação de appendonly=yes, appendfsync=everysec, noeviction;
  uma chave de teste persistiu após reinício do container.

## Nova análise e próximos limites

Principal gargalo deslocou-se para matching sob rajada (P95 7,898 s),
pagamento (P95 4,325 s) e decisões (P95 3,806 s). O lock global permanece
para transições que cruzam agregados e para o tick de publicação. Os resultados
de integridade não justificam remoção indiscriminada dessa proteção.
O matching em mercado de ampla sobreposição precisa de benchmark de escala
maior; o teste de 200 disputas valida exclusividade mas não capacidade de 10 mil
em um único mercado. A outbox ainda levou 11,82 s para drenar na rodada máxima;
o flush WhatsApp mantém jobs individuais por causa do limite de trabalho por
usuário. Os testes não medem WhatsApp/LLM reais, payloads de vídeo grandes,
concorrência física de 10 mil sockets, operação contínua por horas/dias,
failover automático com promoção, recuperação de desastre ou produção.
O modelo mantém um consentimento de self-chat ativo por administrador;
o pareamento de outro número não autoriza implicitamente os demais.

## Reprodução

Benchmark: `compose.load.yaml`, projeto `markbot-load-review`, base limpa por nível.
Executar `scripts/load-marketplace.ts`, `verify-load-results.ts`,
`load-adversarial.ts`, `load-queue-test.ts` e `load-contention.ts`.

Stack persistente: `docker compose -p markbot-infra-review -f compose.validation.yaml up -d postgres postgres-read redis api web`.
Executar runner `bun scripts/check-stack-review.ts`, depois runner
`bun scripts/check-stack-review.ts seed`, subir worker e executar runner
`bun scripts/check-stack-review.ts worker`. No host, `bun run build:web`,
`bun scripts/check-web.ts` e `bun scripts/check-web-stack.ts`.
Encerrar somente os projetos de teste; nunca apagar volumes de produção.

Relatórios locais: `.data/load-results/layers-{2000,5000,10000}.json`,
`adversarial-layers.json`, `contention-final.json`, `stack-review.json`,
`queue-final.json`, `layers-regression-complete.log`.
