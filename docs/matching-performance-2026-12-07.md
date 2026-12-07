# MarkBot — matching e redução de round trips (07/12/2026)

Base: 2ff62cd. Nenhuma integração externa real ou dado de produção utilizado.

## Implementação

- Inventário, regra efetiva e conexão válida carregados juntos; reservas
  consultadas em lote por janela. Regras de elegibilidade compartilhadas
  entre estimativa, matching e aprovação. Autoaprovação conserva os locks
  por destino e reconsulta as regras após adquirir os locks.
- Seleção de inventário por merge linear das fronteiras ordenadas, sem
  sort repetido. Limite e indicador de aproximação preservados.
- Reutilização de formatadores Intl e dos fatores de preço por ocorrência.
- Demanda agregada por anunciante no PostgreSQL, com fallback para geo
  legado; índices auxiliares para candidatos e demanda ativa.
- Registro de proposta, snapshot e evento explícito em uma instrução CTE;
  criação da notificação e sinal da outbox em outra instrução atômica.
- Pagamento usa conteúdo já carregado, atualização de propostas agrupada
  e ledger em lote. Liquidação do worker agrupa ledger e estados em
  lotes de 500 dentro da transação original.
- Evita consulta de links quando o criativo não contém URLs.

## Benchmarks finais

| Usuários | Requisições | RPS | P95 global ms | P99 global ms | Matching P95 ms | Duração s |
|---:|---:|---:|---:|---:|---:|---:|
| 2.000 | 24.159 | 1.645,65 | 693 | 754 | 873 | 14,68 |
| 5.000 | 60.295 | 1.748,78 | 1.739 | 1.914 | 2.201 | 34,48 |
| 10.000 | 346.809 | 2.676,04 | 2.989 | 3.638 | 4.675 | 129,60 |

Total 431.263 requisições, zero falhas inesperadas, 78/78 verificações
de integridade. A rodada de 10 mil inclui 225.792 requisições autenticadas
em 60 s, P95 31 ms, P99 35 ms, e 5.756 rejeições intencionais.
4.314 publicações liquidadas, zero reservas duplicadas, saldo inconsistente,
publicações reais, jobs falhos ou outbox pendente.

| P95 ms, 10 mil | Base | Novo |
|---|---:|---:|
| Matching | 7.898 | 4.675 |
| Matching após revisão | 1.168 | 643 |
| Confirmação de pagamento | 4.325 | 3.185 |
| Pagamento duplicado | 4.224 | 3.097 |
| Notificações | 773 | 522 |
| Orçamento | 1.770 | 1.586 |
| Aprovação | 3.806 | 3.604 |
| Checkout | 2.435 | 2.346 |
| Worker tick | 7.914 | 7.610 |

Total de instruções SQL de escrita contabilizadas pelo driver:
298.343 -> 242.988. Leituras: 708.230 -> 689.621, apesar da diferença
de quantidade de requisições de autenticação sustentada.
Contabilização atual reconhece CTEs de escrita. Espera máxima de aquisição
de conexão: 215,18 -> 150,22 ms; espera acumulada 2.288.224 -> 2.001.544 ms.
Pico RSS amostrado da API: 206,55 MiB, contra 202,91 MiB na base.

## Mercado amplo

1.000 destinos sintéticos, 712 elegíveis, 33 selecionados, alcance 10.000
e preço 202.837 centavos. Comparação com busca individual de regras e
reservas usando o mesmo solver atual, não uma execução integral do
commit anterior. Referência 655,94 ms e 2.258 leituras. Sete estimativas
em lote: 150,89–227,50 ms, mediana 166,60 ms, quatro leituras cada.
Matching com persistência: 315,18 ms, dez leituras. Resultados de custo,
alcance, quantidade e flag de aproximação iguais à referência.
O solver atingiu o limite de fronteira; não há garantia de ótimo global
neste mercado amplo. Nos 300 casos pequenos comparados com enumeração
exaustiva, todos os custos e alcances foram ótimos.

## Validação

Typecheck, 97 testes, 4.397 asserções. Teste de disputa manual de 100
campanhas e automática de outras 100: um hold por grupo e zero
sobreposições. Adversarial de 100 pares: zero violações, 50 corridas de
decisão, 28 corridas de checkout e pagamento; proteção contra revisão
obsoleta, acesso cruzado, expiração e cancelamento indevido.
BullMQ: 520 sinais, retries e recuperação manual sem perda. A primeira
tentativa do teste de fila foi interrompida pela pré-condição de base vazia
após os testes de inventário; repetição em base limpa passou.

## Limites e próximos gargalos

- Sob rajada de 4.615 matchings, P95 ainda é 4,675 s; espera do pool é
  acumulada entre concorrentes, não tempo de uma requisição.
- Worker permanece com processamento de publicação serial sob fence
  exclusivo. Drenagem de outbox 11,80 s praticamente igual à base.
- Algumas leituras e edições não melhoraram: relatório 2.993 -> 3.133 ms,
  listagem de grupos 3.712 -> 3.748 ms, edição de criativo 3.674 -> 3.715 ms,
  ack de notificação 1.804 -> 1.962 ms. Medições únicas não demonstram
  regressão causal, mas exigem investigação.
- O limite de 128 sockets HTTP JSON permanece; usuários são concorrência
  lógica. O teste amplo é uma campanha, não 10 mil campanhas competindo
  por 1.000 destinos. Não houve soak de horas, testes reais de WhatsApp/LLM
  ou nova medição de frontend nesta rodada.

## Reprodução

Usar compose.load.yaml, projeto isolado markbot-match-review, base nova
para cada nível. Runner com MARKBOT_LOAD_TIERS=2000/5000/10000,
MARKBOT_LOAD_SOAK_SECONDS=60 na última rodada. Rodar verify-load-results.ts.
Executar load-matching-wide.ts, load-contention.ts, load-queue-test.ts
(base vazia) e load-adversarial.ts. Resultados locais em .data/load-results:
match-2000-final.json, match-5000.json, match-10000.json,
matching-wide.json, matching-regression-final.log e adversarial-matching.json.
