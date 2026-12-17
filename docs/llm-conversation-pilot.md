# MarkBot — piloto conversacional por LLM

## Modo de operação

O modo `MARKBOT_CONVERSATION_MODE=llm` torna o atendimento conversacional
a experiência principal após a escolha informada de um perfil com IA.
O usuário continua chamando "markbot". Pode responder em texto livre,
informar vários dados em uma só mensagem, pedir exemplos, esclarecer dúvidas,
editar um rascunho e consultar anúncios, grupos e propostas.
As mensagens comuns são texto simples, sem botões nem menus numerados.
Os criativos de exemplo e prévias mantêm os formatos nativos. A primeira
mensagem apresenta o assistente e informa brevemente o uso de IA, com
link de privacidade e opção de recusa por texto.
No chat consigo mesmo, o relay de um payload interativo não comprova
renderização. Por isso a prévia conversacional usa uma imagem PNG dos
botões, com detalhes na legenda e fallback de texto. A prévia web é
interativa. O payload nativo continua disponível para teste do transporte;
não confundir imagem ilustrativa com botão nativo funcional no celular.
Até três botões mistos (resposta, link HTTPS e cópia) são aceitos no mesmo
criativo. Exemplos sem briefing não são persistidos como conteúdo aprovado.
O assistente pode perguntar primeiro pelo orçamento ou receber um anúncio
pronto; campos ausentes são validados antes da confirmação financeira.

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
| GEMINI_TEXT_MODELS | pool de modelos de texto, separados por vírgula |
| GEMINI_RPM_PER_MODEL | limite local por minuto, 15 por padrão |
| GEMINI_RPD_PER_MODEL | limite local por janela móvel de 24 h, 500 por padrão |
| GEMINI_FALLBACK_MODEL | fallback configurável do Gemini |
| DEEPSEEK_API_KEY | credencial exclusivamente de servidor, opcional |
| DEEPSEEK_MODEL | deepseek-flash por padrão |
| MARKBOT_AI_AVAILABLE | false desativa o acesso externo |

Não usar variáveis NEXT_PUBLIC para credenciais. Para trocar o provedor,
configurar a credencial correspondente na Vercel, alterar a seleção e
fazer redeploy do daemon. Não há fallback entre fornecedores automático.
O modo legado permanece disponível para rollback e comparação; a pessoa
pode revogar a autorização do uso de IA com "MarkBot desativar IA".
O pool padrão contém Gemini 3.1 Flash Lite e Gemini 3.5 Flash Lite.
O daemon reserva cotas antes das chamadas, troca de modelo quando a cota
local está esgotada ou há erros temporários e respeita Retry-After/RetryInfo.
O controle é compartilhado em memória no daemon único: não é uma cota
global distribuída e reinicia junto com o processo. O provedor permanece
a autoridade sobre RPM, TPM e RPD. Não adicionamos modelos sem cota.
O roteamento e a extração de dados de campanha podem compartilhar uma
única resposta JSON; a extração separada existe apenas como fallback.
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
