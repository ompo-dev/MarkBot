# MarkBot — validação de carga P0–P2 (07/12/2026)

## Escopo e ambiente

API Bun/Elysia, PostgreSQL 17, Redis 8 e BullMQ em projeto Docker independente
`markbot-load-final`, rede interna, banco em tmpfs e conector simulado.
Nenhum WhatsApp real, LLM, pagamento real ou banco de produção foi utilizado.
Os níveis foram executados em bases limpas; usuários, mídias e tokens são sintéticos.
O pico informado é de requisições lógicas pendentes no gerador, não de sockets
TCP simultaneamente ativos. A repetição final usou um agente HTTP persistente
com limite configurado de 128 sockets para JSON; os uploads mantiveram fetch.

## P0: correções e integridade

- Fence global compartilhado para transações independentes e exclusivo para
  operações que ainda cruzam agregados; lock por campanha, destino ou ID externo.
- Chave geográfica normalizada, backfill de registros existentes e índices GIN;
  matching pré-filtra candidatos, conserva a verificação de geografia em JS e
  evita duplicar propostas para a mesma revisão, destino e horário.
- Campanhas sem propostas válidas deixam WAIT_ADMIN/QUOTE_READY; rematch seguro,
  cancelamento persistente e idempotente antes de cobrança. Campanhas com
  pagamento não são canceladas por essa rota.
- Outbox de mercado agrupada em lotes duráveis, relay em lote e retry preservado.
  A fila WhatsApp mantém jobs individuais porque o flush tem limites por usuário.
- Telemetria de aquisição de pool/lock, CPU e RSS; controle de transporte no
  gerador; validador das 26 asserções de cada resultado.

`bun run typecheck`: aprovado. `bun test`: 94 aprovados, zero falhas,
3.188 asserções. PostgreSQL real exercitado nos testes de carga e adversariais.

## P1: bateria integral

| Métrica | 2.000 | 5.000 | 10.000 (reteste) |
|---|---:|---:|---:|
| Pico lógico | 2.000 | 5.000 | 10.000 |
| Requisições | 24.159 | 60.295 | 347.322 |
| Respostas 2xx | 23.002 | 57.417 | 341.566 |
| Rejeições esperadas | 1.157 | 2.878 | 5.756 |
| Erros inesperados | 0 | 0 | 0 |
| Campanhas criadas / grupos verificados | 1.000 | 2.500 | 5.000 |
| Campanhas canceladas | 77 | 193 | 385 |
| Pares elegíveis no fluxo comercial | 923 | 2.307 | 4.615 |
| Recusas conciliadas | 135 | 330 | 660 |
| Solicitações de alteração reprocessadas | 136 | 330 | 660 |
| Campanhas pagas/publicadas/concluídas | 788 | 1.977 | 3.955 |
| Publicações liquidadas | 860 | 2.157 | 4.314 |
| Tempo total (s) | 22,18 | 55,20 | 186,81 |
| RPS médio | 1.089,30 | 1.092,21 | 1.859,26 |
| P50 global (ms) | 409 | 980 | 26 |
| P95 global (ms) | 2.053 | 5.191 | 6.374 |
| P99 global (ms) | 2.472 | 6.346 | 16.896 |
| Drenagem da outbox (s) | 2,60 | 5,86 | 11,81 |
| Asserções de resultado | 26/26 | 26/26 | 26/26 |

As três rodadas aprovadas somam 431.776 requisições, incluindo as rejeições
intencionais e a carga sustentada de autenticação. As rodadas de 2 e 5 mil
usaram fetch limitado; o reteste de 10 mil usou o novo agente HTTP e incluiu
60 segundos adicionais de autenticação. Não comparar os percentis globais
diretamente como se a composição das cargas fosse idêntica.

Em todas as rodadas: zero desequilíbrios de ledger, valores financeiros
inválidos, reservas duplicadas, publicações reais, campanhas presas em espera,
jobs falhos ou sinais pendentes. Os sete formatos de criativo e os quatro
tipos de destino são exercitados; recorrência, edição, recusa, reenvio,
cancelamento, pagamento duplicado, relatórios, pausa e revogação também.

## P2: estabilidade, falhas e concorrência

A primeira execução integral de 10 mil completou os fluxos comerciais, mas a
fase sustentada registrou 35.175 erros de transporte (33 EADDRNOTAVAIL e
35.142 ECONNREFUSED). API permaneceu saudável, sem OOM ou reinício. Não foi
comprovada a causa exata no sistema operacional. A hipótese de problema no
gerador motivou a mudança para agente HTTP persistente e limitado.
O teste de saúde isolado completou 100.352/100.352 requisições em 4,84 s.

Reteste integral: 226.304 requisições autenticadas em 60 s, aproximadamente
3.772 RPS, zero falhas, P50 19 ms, P95 31 ms, P99 34 ms e máximo 45 ms.
RSS máximo amostrado da API durante as fases: 200,23 MiB; RSS final:
172,82 MiB. CPU acumulada da API: 46,35 s em modo usuário e 32,67 s em modo
sistema. Sem evidência de crescimento persistente de RSS nessa janela curta.

Teste adversarial PostgreSQL independente: 100 pares preparados e 100 ofertas.
100 corridas de cadastro de grupo, 100 criações idempotentes, 100 corridas
de revisão, 100 aprovações obsoletas bloqueadas, 100 acessos de administrador
indevido bloqueados, 50 corridas aprovar/recusar com exatamente uma vencedora,
43 corridas de checkout e 43 de pagamento idempotente, 43 cancelamentos de
campanha paga bloqueados, 50 aprovações expiradas bloqueadas antes e depois
do worker, 25 conversas reiniciadas. Zero falhas e zero violações dos checks.

Teste BullMQ: 500 sinais agrupados em um tick, falha transitória injetada
e recuperação na segunda tentativa. Segundo lote de 20 sinais falhou duas
vezes, preservou o job falho e os sinais pendentes; relay não o recriou.
Retry manual completou o lote. Total: 520 sinais, 5 invocações do handler,
zero sinais pendentes no final.

## Segunda rodada de análise: gargalos remanescentes

Comparação P95 por operação contra a linha de base de 10 mil com coorte de 140
pares (ms). A nova coorte tem 4.615 pares e todos os 5 mil destinos ativos;
o gerador também mudou, portanto não atribuir todo o ganho ao servidor.

| Operação | Antes | Depois |
|---|---:|---:|
| Criação de campanha | 3.855 | 2.327 |
| Cadastro de grupo | 5.248 | 2.405 |
| Regras de grupo | 7.687 | 3.165 |
| Criação de criativo | 7.690 | 3.632 |
| Edição de criativo | 7.631 | 3.628 |
| Listagem de grupos | 7.828 | 3.657 |
| Prévia | 7.544 | 3.608 |
| Upload sintético | 7.724 | 507 |
| Matching | 4.507 | 7.643 |
| Aprovação de proposta | 347 | 14.353 |
| Checkout | 193 | 15.109 |
| Confirmação de pagamento | 345 | 19.139 |

1. Principal gargalo: 34.604 locks exclusivos somaram 613.034,3 ms
   (17,716 ms em média). Os 41.825 locks compartilhados somaram 4.474 ms
   (0,107 ms em média). São tempos acumulados concorrentes, não duração de
   parede. Próxima otimização: locks ordenados por campanha e destino nas
   reservas, decisões e pagamentos, preservando idempotência e constraints.
2. Matching agora processa mais de 32 vezes a coorte anterior. A consulta
   de destinos totalizou 6.477 chamadas, 6.848,9 ms, média 1,057 ms. O
   cenário usa cidades sintéticas distintas; mercados com alta sobreposição
   exigem testes adicionais de competição por inventário.
3. Checkout/quote/payment devem ser priorizados. No teste de 10 mil,
   a confirmação de pagamento atingiu P95 19,139 s e P99 19,202 s; a
   arquitetura ainda não é adequada para SLO interativo agressivo nessas rajadas.
4. A fila de mercado processou 21 jobs concluídos, mas os contadores BullMQ de
   conclusão de WhatsApp retêm somente os últimos 1.000. A prova de drenagem
   é o banco (zero linhas pendentes), não o contador retido.
5. O banco e a API permanecem em uma única máquina; não houve teste de
   replicação, failover, disco persistente, rede pública, vídeos reais, IA ou
   WhatsApp. A carga sustentada de 60 s é uma verificação curta, não certificação
   de operação contínua por horas/dias.

## Reproduzir

Usar uma imagem de dependências compatível (`markbot-api:latest` local).
O compose monta código atualizado somente para leitura; não publica portas.
Executar uma base nova por nível para não acumular dados:

```sh
docker compose -p markbot-load-final -f compose.load.yaml up -d postgres redis api
docker compose -p markbot-load-final -f compose.load.yaml run --rm -e MARKBOT_LOAD_TIERS=10000 -e MARKBOT_LOAD_RESULT=final-10000-retest.json -e MARKBOT_LOAD_SOAK_SECONDS=60 runner
bun scripts/verify-load-results.ts .data/load-results/final-10000-retest.json
docker compose -p markbot-load-final -f compose.load.yaml down
```

Em nova base vazia, subir os três serviços e executar:

```sh
docker compose -p markbot-load-final -f compose.load.yaml run --rm runner bun scripts/load-queue-test.ts
docker compose -p markbot-load-final -f compose.load.yaml run --rm runner bun scripts/load-adversarial.ts
docker compose -p markbot-load-final -f compose.load.yaml down
```

Artefatos brutos preservados em `.data/load-results/`: `final-2000.json`,
`final-5000.json`, `final-10000.json` (execução com falha de transporte),
`final-10000-retest.json`, `queue-final.json`, `adversarial-final.json`,
`regression-final.log`. Não apagar os resultados da execução que falhou.
