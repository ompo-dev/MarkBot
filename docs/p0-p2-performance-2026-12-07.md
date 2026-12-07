# MarkBot — P0–P2: worker, cache, CQRS e frontend (07/12/2026)

Base: 2b42cdb. Trabalho e testes em ambientes isolados. Nenhuma publicação
WhatsApp, chamada LLM, pagamento real ou alteração de containers de produção.

## P0 — contenção e matching

- Worker divide campanhas pendentes em lotes de 32, com quatro executores
  por padrão. Cada lote mantém locks de campanha e destino, reconsulta
  autorização e reserva e preserva o journal do executor. A expiração,
  reconciliação e alocação upfront continuam com fence exclusivo.
- Aquisição de vários locks em uma instrução SQL. Pool configurável por
  processo, timeout de conexão, tratamento de erros em conexões ociosas.
- Índices parciais de disponibilidade e liquidação, atualizados pelo próprio
  PostgreSQL. Não há cache de reservas vivas nem cópia autoritativa do
  inventário no Redis.
- Cache do solver para 64–5.000 candidatos, com chave derivada de IDs,
  membros, preços, orçamento, alcance e modo de seleção. Cache limitado a
  128 resultados por processo (evicção por ordem de inserção), Redis com
  TTL de 60 s, timeout de 75 ms e fallback ao cálculo local.
  Os candidatos são sempre carregados e revalidados antes do cálculo.

Teste A/B de pool, 2.000 usuários, antes dos micro-lotes e da projeção:

| Conexões | RPS | P95 | Matching P95 |
|---:|---:|---:|---:|
| 10 | 1.774,40 | 685 ms | 863 ms |
| 20 | 1.747,80 | 687 ms | 881 ms |

10 conexões mantidas como padrão. Os resultados não justificam elevar
automaticamente o pool em todos os processos.

## P1 — filas, API e CQRS

- Claim independente por fila usando SKIP LOCKED, lotes de até 500 sinais
  de marketplace e cinco de WhatsApp, IDs duráveis, enqueue em lote.
  Flush WhatsApp continua serial e limitado por administrador, pois é um
  efeito externo; seus sinais são wake-ups, não confirmação de entrega.
- Projeção de ledger por conta/destino mantida por trigger transacional;
  backfill com marcador idempotente. Earnings usa a projeção e agrega
  payouts na mesma consulta. Autorização de saque continua consultando
  o ledger original.
- Resumos de campanhas por agregação SQL, resumos de grupos sem criativos
  e sem joins desnecessários de conteúdo. API envia 50 registros por padrão,
  com busca, filtros e ordenação; detalhes sob demanda com autorização.
  Endpoints antigos permanecem compatíveis. A paginação cumulativa tem
  limite de 5.000 registros; volumes superiores precisam de cursor.

## Benchmark comercial

| Usuários | Requisições | RPS | P95 ms | P99 ms | Matching P95 ms | Tempo s |
|---:|---:|---:|---:|---:|---:|---:|
| 2.000 | 24.153 | 1.906,97 | 678 | 740 | 892 | 12,67 |
| 5.000 | 60.280 | 1.973,35 | 1.744 | 1.913 | 2.215 | 30,55 |
| 10.000 | 346.266 | 3.029,18 | 2.898 | 3.541 | 4.688 | 114,31 |

430.699 requisições, zero inesperadas, 81/81 asserções dos resultados.
No nível máximo, 4.314 publicações liquidadas, 3.955 campanhas concluídas,
zero divergências financeiras ou da projeção, reservas duplicadas, jobs
pendentes e publicações reais. 225.792 requisições de autenticação no
benchmark anterior; a nova rodada também usou 60 s de autenticação sustentada.

| Indicador (10 mil) | Base | Atual |
|---|---:|---:|
| Maior tick (3 amostras) | 7.610 ms | 2.532 ms |
| Drenagem outbox | 11,80 s | 2,47 s |
| RPS | 2.676,04 | 3.029,18 |
| P95 global | 2.989 ms | 2.898 ms |
| Matching P95 | 4.675 ms | 4.688 ms |
| Espera máxima do pool | 150,22 ms | 129,20 ms |
| Instruções de escrita contabilizadas | 242.988 | 234.067 |

A nova rodada de carga antecedeu a criação dos endpoints compactos do
dashboard. Eles foram verificados separadamente em navegador, regressão
e na stack PostgreSQL real. Não atribuir ganhos comerciais à paginação.

Mercado amplo: 1.000 destinos, 712 elegíveis, 25 selecionados, alcance
10.000, custo de 202.838 centavos (mesmo resultado da referência no
mesmo fixture). Referência individual 766,39 ms e 2.258 leituras; cold
173,995 ms e quatro leituras; warm 10,09–13,46 ms, mediana 11,10 ms.
Matching persistido 46,59 ms e dez leituras. Sete hits locais, um miss.
Segundo cliente Redis reutilizou a seleção; pausa de grupo provocou miss.
A fronteira limitada permanece aproximada em mercados grandes.

## P2 — profiling frontend

Edge + Playwright, 5.000 grupos/campanhas sintéticos, 50 cartões renderizados.
CDP para heap e PerformanceResourceTiming para bytes iniciais de APIs.
Medidas anteriores registradas antes da compactação no mesmo ciclo.

| Indicador | Admin antes | Admin depois | Anunciante antes | Anunciante depois |
|---|---:|---:|---:|---:|
| Bytes API | 27.859.382 | 16.887 | 32.360.746 | 26.489 |
| Pronto (ms) | 2.283,05 | 245,56 | 6.849,67 | 364,84 |
| Busca (ms) | 14.360,52 | 202,99 | 74,03 | 192,75 |
| Heap JS (bytes) | 75.362.280 | 34.195.072 | 74.441.280 | 21.276.396 |
| Elementos DOM | 993 | 993 | 970 | 970 |

Correção do custo de Intl por proposta, resumos e gráficos calculados no
servidor, respostas compactas, busca debounced (150 ms), retenção da página
durante atualização apenas no mesmo escopo de conta e carregamento do
criativo ao abrir. O aumento da latência de busca do anunciante decorre
do debounce e consulta remota. Dados sintéticos e execução única não são
prova de desempenho absoluto em redes públicas.

Durante a refatoração inicial de memoização, o navegador detectou
referências fora do escopo; corrigidas e retestadas. O typecheck principal
não inclui todos os TSX do JohnBot; o build e o navegador são controles
adicionais indispensáveis.

## Validação

- Typecheck, 98 testes, 4.415 asserções; build e testes de navegador.
- 100 pares adversariais, 50 corridas de decisão, 37 corridas de checkout
  e pagamento, bloqueios de acesso indevido e versões obsoletas.
- 200 campanhas disputando dois grupos, exatamente um hold por grupo.
- Dois ticks concorrentes, 64 campanhas publicadas e liquidadas uma vez,
  64 journals, zero divergências. Backfill/restart da projeção duas vezes.
- 520 sinais de mercado com falhas e recuperação; 25 sinais WhatsApp
  agrupados em cinco flushes simulados com dois relays concorrentes.
- PostgreSQL primário/réplica: 60 campanhas replicadas, 40 leituras em
  fallback, página de 10/60 e detalhe único; worker real publicou
  campanha simulada. Nginx + API + Redis + banco + navegador integrados.
- Teste de navegador com QR/código mock, confirmação, 125 registros,
  busca, paginação, detalhes e rastreabilidade, viewport móvel.

## Limites

O matching P95 de rajadas independentes ainda é 4,688 s, distante da meta
de 500 ms. A otimização do solver aquece somente chaves repetidas; não
resolve contenção do banco em campanhas distintas. Não materializar
reservas vivas em cache por risco de inconsistência. Ainda existem
operações globais e o servidor agrega todos os grupos/campanhas da conta
antes de paginar a resposta; o próximo passo é paginação por cursor e
projeções de resumo mais amplas. Sem teste de horas, 10 mil sockets físicos,
integrações reais ou failover por promoção. O benchmark lógico usa 128
sockets JSON. Nenhuma implantação no ambiente real.

Resultados locais: .data/load-results/p0-pool10.json, p0-pool20.json,
p0p2-{2000,5000,10000}.json, matching-wide.json, worker-race.json,
adversarial-p0p2.json, queue-final.json, frontend-profile.json,
p0p2-final-regression.log e stack-review.json.
