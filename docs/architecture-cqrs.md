# MarkBot — CQRS, réplica e filas

## Medição e escolha dos bancos

Snapshot do PostgreSQL local, antes da migração: 86.507 transações confirmadas, 986.527 tuplas retornadas, 396.696 tuplas buscadas, 2.601 inseridas, 2.554 atualizadas e 169 excluídas. A estatística acumulada indica trabalho de leitura dominante, mas tuplas retornadas/buscadas podem se sobrepor e não representam quantidade de requisições nem throughput de produção. Não somar as duas medidas de leitura para calcular uma proporção de requisições.

O PostgreSQL primário continua a ser a fonte de verdade para campanhas, criativos, regras, consentimentos, pagamentos, ledger, outbox e configuração. Não há motivação medida para MongoDB ou outro NoSQL documental. JSONB já acomoda criativos e regras variáveis. Redis é infraestrutura de filas, não fonte de verdade de dinheiro ou grupos. Separar cache Redis em outra instância só quando as métricas justificarem; nunca compartilhar política de eviction de cache com BullMQ.

## CQRS

Web/WhatsApp -> API e autenticação primária -> comandos transacionais no PostgreSQL primário.

Consultas HTTP de campanhas, relatórios, grupos, conexões, propostas, notificações, saldo e visão do operador -> ReadSide -> réplica física PostgreSQL 17. Para garantir leitura após escrita, a API obtém o watermark WAL do primário, verifica replay na réplica e executa a consulta em snapshot read-only. Em atraso, erro ou indisponibilidade, usa snapshot read-only no primário. Autenticação, decisões financeiras, validações e matching continuam sempre no primário. Não roteamos um GET com efeitos colaterais, como obter a cotação, para a réplica.

A réplica é assíncrona no Docker local, não é failover automático nem backup. Possui volume separado e bootstrap via pg_basebackup. A configuração de replicação usa a conta PostgreSQL local de laboratório; produção precisa de role de replicação e role de consulta dedicadas, TLS, WAL/slot monitorado, PITR e restauração testada. Se a réplica perder o WAL necessário para continuar, rebootstrap apenas do volume da réplica, nunca do primário.

## BullMQ

- markbot-market: processamento de matching, alocações, publicações simuladas, liquidações, expirações e limpeza pelo worker dedicado.
- markbot-whatsapp: flush de notificações e checkout pendente no processo da API que possui o socket pareado; não se copia sessão do WhatsApp entre processos.
- Job schedulers persistentes com intervalo de 15s, concorrência global 1 por fila, backoff exponencial e cinco tentativas. Redis com AOF.
- SQL job_outbox persiste a intenção na mesma transação de eventos relevantes e notificações. Relay do worker a cada 2s usa jobId determinístico, podendo reexecutar após falha sem perder a intenção. A entrega é at-least-once; handlers continuam protegidos por restrições, estados e chaves idempotentes existentes. A execução remota de efeitos externos incertos continua sujeita a reconciliação, não a repetição cega.
- Jobs que esgotam tentativas permanecem no conjunto failed do BullMQ (dead-letter operacional); o registro job_failures persiste metadados no PostgreSQL. Operador pode consultar os jobs e solicitar retry; não há repetição infinita automática de um job terminal.
- POST /v1/operator/tick enfileira trabalho quando Redis está ativo. GET /v1/operator/infrastructure (autenticado como OPERATOR) fornece contadores HTTP, SQL no processo API, roteamento da réplica e contagens/IDs de jobs. POST /v1/operator/jobs/retry recebe queue e jobId de um job falho.

Ainda é CQRS por separação de comandos e consultas sobre o mesmo modelo relacional replicado, não event sourcing. O tick existente é um orquestrador de domínio e não uma fila isolada para cada fase individual. A trava transacional existente foi mantida para a integridade do sandbox; antes de escalar os workers por tipo de tarefa, será necessário particionar locks por agregado e medir concorrência real.

## Web: código original JohnBot

scripts/sync-johnbot-ui.ts copia os arquivos originais e sua árvore de dependências do checkout JohnBot, sem editar o conteúdo copiado. apps/web/johnbot/manifest.json guarda caminhos, dependências e hashes SHA-256. A build usa a mesma ponte React/Solid/Kobalte e catálogos lazy do JohnBot. Button, Card, Badge, Input, Checkbox, NativeSelect e Spinner são montados por componentes reais; o adapter integra seus elementos aos controllers existentes do MarkBot. Os estilos originais tokens e legacy são copiados; o layout e as operações específicas do marketplace continuam no MarkBot. Não se copia o produto JohnBot inteiro ou sua base de dados.

## Validação

- bun run typecheck
- bun test
- bun run build:web && bun scripts/check-web.ts (Chromium/Edge headless, API sintética, não usa a conta WhatsApp real)
- docker compose --env-file .data/docker.env up -d --build --wait
- docker compose --env-file .data/docker.env exec -T api bun scripts/check-infrastructure.ts (réplica real, fallback, bloqueio de escrita, Redis real, banco de teste em memória e namespace isolado de fila)

Todos os efeitos comerciais permanecem sandbox. Não foi executado teste de carga em escala de produção.
