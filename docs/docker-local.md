# MarkBot local — Docker Compose

Execute `docker-local.cmd` (ou `start-local.cmd`) com Docker Desktop ativo. O endereço é http://127.0.0.1:3000.

| Serviço | Runtime | Exposição |
|---|---|---|
| web | Nginx / frontend estático | 127.0.0.1:3000 |
| api | Bun / Elysia | Rede interna do Compose |
| postgres | PostgreSQL 17 Alpine | Rede interna; banco markbot_app |
| redis | Redis 8 Alpine | Rede interna; persistência AOF |

Os volumes guardam dados, mídia e sessões cifradas. PostgreSQL é a fonte de verdade; Redis coordena o lease do worker, não substitui transações do banco. O arquivo .data/docker.env contém configuração privada e senha aleatória, não deve entrar em Git. Não execute compose down -v.

## Migração desta instalação

O PGlite original permaneceu em .data/postgres. O export privado .data/local-export.json preserva as três contas iniciais (demais tabelas de negócio vazias na origem). A primeira execução da suíte no container gravou fixtures no banco markbot por herdar DATABASE_URL. O banco ativo markbot_app foi criado e importado novamente a partir do export original; markbot ficou isolado, sem apagar dados. Os testes agora usam PGlite em memória explicitamente; MARKBOT_TEST_DATABASE_URL é opcional e só deve apontar a banco descartável. O demo também usa memória.

As credenciais locais originais continuam no arquivo .data/demo-credentials.json. Nenhum token foi alterado na migração. Para migrações futuras com mídia, copie os arquivos correspondentes e valide os hashes antes de disponibilizar o banco; nesta origem não havia mídia.

## Conector WhatsApp

No painel de administrador, confirme a titularidade da conta de teste e selecione QR ou código. Estados, timeout, cancelamento, reconexão, seleção de grupos e desligamento seguem o padrão de experiência observado no OpenBot histórico. A integração real permanece em modo de laboratório: não envia campanhas comerciais. QR/código apenas ao administrador autenticado. As credenciais de sessão ficam em um volume local, em envelope AES-256-GCM vinculado ao ID do titular; a chave está no mesmo volume (não é cofre de sistema operacional). Não copiar o volume ou expor o painel fora do loopback. Nenhuma conversa particular é persistida pelo MarkBot; o SDK pode tratar dados internamente e necessita auditoria. A seleção de grupos é volátil nesta etapa e precisa ser refeita após pausa/reconexão. Não há integração com inventário comercial real. Desconectar com sessão offline apaga o vínculo local, mas pode exigir remoção manual do dispositivo no WhatsApp.

Para ativar apenas o laboratório local: bun scripts/enable-connector-lab.ts e docker compose --env-file .data/docker.env up -d api web. O pareamento depende de ação explícita do titular. Não ativar publicação comercial antes dos gates C0–C5.

## Operação

### Caixa de aprovações — Você mesmo

Após vincular a conta, o painel mostra o destino privado "Você mesmo", separado do inventário publicitário. Ative explicitamente o canal e use "Enviar mensagem de teste" para verificar no aparelho. Propostas sandbox pendentes são encaminhadas apenas para a própria conta, com prévia textual, valor, horário e ID. Responda MARKBOT APROVAR <id>, MARKBOT RECUSAR <id>, MARKBOT ALTERAR <id> ou MARKBOT AJUDA. O sistema não importa histórico, ignora chats de terceiros e mensagens que não correspondem ao formato de comando. Consentimento vinculado à identidade da conta e recibos persistentes bloqueiam reenvios automáticos e processamento duplicado. Mídias da proposta ainda exigem consulta no painel. Entregas com resultado incerto não são repetidas automaticamente. Campanhas e dinheiro permanecem em sandbox.

    docker compose --env-file .data/docker.env ps
    docker compose --env-file .data/docker.env logs --tail 100 api
    docker compose --env-file .data/docker.env exec -T api bun test
    docker compose --env-file .data/docker.env stop

Não executar o servidor nativo simultaneamente na porta 3000.
