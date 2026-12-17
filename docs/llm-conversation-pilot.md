# MarkBot — piloto conversacional por LLM

## Modo de operação

O modo `MARKBOT_CONVERSATION_MODE=llm` torna o atendimento conversacional
a experiência principal após a escolha informada de um perfil com IA.
O usuário continua chamando "markbot". Pode responder em texto livre,
informar vários dados em uma só mensagem, pedir exemplos, esclarecer dúvidas,
editar um rascunho e consultar anúncios, grupos e propostas.

O modelo interpreta a intenção e extrai campos validados em JSON.
O servidor controla a identidade, as permissões, o rascunho persistido,
os formatos permitidos, os dados obrigatórios, os preços, a disponibilidade,
as confirmações, a cobrança e a distribuição. O modelo não executa SQL,
não cria pagamentos e não pode fabricar aprovações. Perguntas durante uma
confirmação não consomem ou substituem o código. Edições de valor exigem
uma nova confirmação. A aprovação de propostas requer uma proposta entregue
ao próprio administrador e a confirmação vinculada ao pedido.

## Provedores

| Variável | Uso |
| --- | --- |
| MARKBOT_CONVERSATION_MODE | llm (piloto), legacy (comparação) |
| MARKBOT_LLM_PROVIDER | gemini ou deepseek |
| GEMINI_API_KEY | credencial exclusivamente de servidor |
| GEMINI_MODEL | gemini-3.1-flash-lite por padrão |
| GEMINI_FALLBACK_MODEL | fallback configurável do Gemini |
| DEEPSEEK_API_KEY | credencial exclusivamente de servidor, opcional |
| DEEPSEEK_MODEL | deepseek-flash por padrão |
| MARKBOT_AI_AVAILABLE | false desativa o acesso externo |

Não usar variáveis NEXT_PUBLIC para credenciais. Para trocar o provedor,
configurar a credencial correspondente na Vercel, alterar a seleção e
fazer redeploy do daemon. Não há fallback entre fornecedores automático.
O modo legado permanece disponível para rollback e comparação; a pessoa
pode revogar a autorização do uso de IA com "MarkBot desativar IA".
O atendimento com IA não encaminha chaves Pix, tokens, códigos de aprovação
ou referências de mídia ao fornecedor. A detecção de conteúdo sensível é
uma proteção complementar, não uma garantia de anonimização.

## Testes

`bun --no-env-file scripts/test-isolated.ts` usa provedores simulados.
`bun --no-env-file scripts/check-llm-conversations.ts` usa o provedor
configurado com perfis fictícios, PostgreSQL embarcado isolado, transporte
WhatsApp simulado e pagamentos locais não pagáveis. Não usar o banco de
produção. A aceitação cobre anunciante iniciante, cupom, dúvidas durante
confirmação, campos fora de ordem, edição do orçamento e configuração de
grupo. O teste de propostas cobre seleção, aprovação e replay.
O script registra latências por chamada; não equivalem à latência ponta a
ponta da entrega de uma mensagem WhatsApp. Comparar modelos em amostras
repetidas, medindo taxa de conclusão, correções, custo, P50/P95, precisão
de campos, recusas seguras e erros. Não incluir dados reais de usuários
nos fixtures, nem efetuar cobranças reais.
