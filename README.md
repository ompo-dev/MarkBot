# MarkBot v6.0 — implementação inicial

**Infraestrutura atual:** execute `docker-local.cmd` ou `start-local.cmd` para usar o frontend, backend, PostgreSQL e Redis em Docker. Consulte [Docker local](docs/docker-local.md) e [referência OpenBot](docs/openbot-reference.md). As instruções nativas abaixo ficam como alternativa de desenvolvimento isolado.

Marketplace de publicidade em grupos existentes. WhatsApp é a interface principal planejada; painel web é auxiliar. **Ambiente sandbox, não produto em produção.** Nenhuma conta real vinculada, nenhuma mensagem real publicada em grupo, nenhum dinheiro movimentado.

## Executar no Windows

Requisitos: Bun e Node.js. O PostgreSQL embarcado (PGlite) permite rodar sem Docker. O mesmo schema SQL e repositório podem usar PostgreSQL externo via `DATABASE_URL`. Não execute dois processos PGlite sobre a mesma pasta.

```powershell
bun install
bun run setup:local
bun run dev
```

Abra .data/demo-credentials.json para consultar os tokens locais, um por papel. Abra http://127.0.0.1:3000. O painel contém conversa simulada, grupos, campanhas, propostas, pagamento e operação. Docs REST: http://127.0.0.1:3000/docs. Token de operador nunca deve ser compartilhado. O comando bun run seed é uma alternativa para gerar novos usuários de teste.

```powershell
bun run typecheck
bun test
bun run demo
```

O demo usa banco em memória, dados fictícios e relógio controlado; executa campanha de R$ 150 para mil participantes potenciais até liquidação e relatório. O worker roda a cada 15 segundos no servidor; pedidos só são executados dentro da janela contratada.

## Escopo implementado

- Banco relacional PostgreSQL, migrações SQL, papéis, tokens hash, transações e índices de exclusividade.
- Criativos imutáveis após aprovação, texto/link, upload privado de imagem/video via API, hash e referência por proprietário.
- Cadastro de grupo fictício ou assistido, verificação sandbox por operador, regras com cooldown, IAP, piso de viabilidade, matching e reservas.
- Notificações e aprovação por destino, TTL após leitura, cotação com hash e aceite, pagamento sandbox, agendamento, revogação, evidência, janela de disputa, ledger e pedido de repasse simulado.
- Máquina de conversa em português (anunciante/administrador), API REST Elysia/OpenAPI e interface web auxiliar.
- Meta Cloud API: verificação e assinatura de webhook, resposta a texto somente de testadores cadastrados/opt-in, habilitação explícita. Não suporta ingestão de mídia ou templates de proposta ainda.
- AbacatePay v2: adaptador opcional **somente Dev**, criação de Pix de teste, webhook com secret e HMAC e reconciliação por consulta autenticada; chave de produção rejeitada. Split/payout e estornos bancários reais ainda não implementados.
- Executor integrado ao fluxo de simulação: valida assinatura, identidade, revisão de consentimento, allowlist, lease/fencing simulado, prazo, conteúdo, revogação e replay. Transporte comercial atual FakeConnector; não conecta WhatsApp.
- Candidato de laboratório Baileys 7.0.0-rc14: pareamento temporário local, memória volátil, sem armazenamento de histórico, seleção de grupos comuns em que a conta administra e envio manual de uma única mensagem de teste identificada. Importação e tipos verificados; nenhuma conexão real testada.

## Testes externos opcionais (não executados nesta entrega)

C0/G0: verificar licença e política, autorização, riscos, ambiente de teste e privacidade. Não ativar com conta pessoal de terceiros ou dados reais de grupos antes de validação. Para DMs oficiais de laboratório, configure `META_TEST_DM_ENABLED=true`, `MARKBOT_MODE=development`, segredos Meta e lista de números **de testadores voluntários**. O cadastro do telefone é feito pelo operador local com bun run register:meta-tester (variáveis META_TESTER_PHONE, META_TESTER_ROLE e META_TESTER_CONSENT=YES); a integração só responde a uma mensagem recebida dentro da janela e não dispara propaganda privada. API oficial: https://developers.facebook.com/documentation/business-messaging/whatsapp/overview/.

Para Pix de teste, configure somente uma chave `ABACATE_DEV_KEY=abc_dev_...` e use as rotas de operador `/v1/operator/payments/:id/abacate-dev` e `/reconcile` após cobrança local. A rota /webhooks/payments exige secret de 32 caracteres e chave pública HMAC documentada, ambos configurados por ambiente. Nenhuma chave foi fornecida ou chamada externa feita. https://docs.abacatepay.com/pages/transparents/create e https://docs.abacatepay.com/pages/transparents/check.

Para avaliar o candidato de grupos em laboratório, somente após C0/G0 e com conta/grupo de teste voluntários, abra um terminal local, configure MARKBOT_LAB_APPROVED=I_HAVE_AUTHORIZATION e execute bun run lab:whatsapp. O programa solicita consentimento local, pareia por QR, apresenta apenas grupos comuns administrados e exige confirmação específica antes de qualquer envio. Não há execução automática, importação persistente de histórico ou integração com campanhas reais. Ao sair, tenta desvincular a sessão. Se falhar, remova o dispositivo vinculado diretamente no WhatsApp. O SDK pode tratar dados internamente; minimização ainda precisa de teste real.

## Decisões e pendências

- PGlite no desenvolvimento por Docker daemon indisponível. PostgreSQL remoto suportado pelo driver pg, não testado nesta execução. SQL direto em vez de Prisma nesta primeira implementação; painel HTML/CSS/JS leve em vez de Next.js. Filas via banco, sem Redis. São decisões reversíveis de implementação.
- Arquitetura atual não permite operação comercial real: verificação de titularidade e privacidade, candidato de pareamento/grupos validado em aparelho, armazenamento seguro de sessão persistente, tokens de executor reais, integração control-plane, revisão de políticas e testes são pendências C0–C5.
- Sandbox não faz reembolso/payout bancário; registra obrigações e solicitações. Reembolsos e disputas externas, templates e mídia via DM, armazenamento S3, moderação automatizada, taxonomia especializada, janelas geográficas fora de Brasília e antifraude do IAP ainda exigem implementação/validação. Apenas grupo comum é comercializável.
- Não expor servidor publicamente nem tratar o sandbox como produção. Autenticação de produção, limites por IP, observabilidade, recuperação operacional, RLS quando necessário e revisão de segurança são pendentes.
- A implementação não afirma cumprir todos os 74 cenários da arquitetura mestra. Veja os testes realmente presentes.

