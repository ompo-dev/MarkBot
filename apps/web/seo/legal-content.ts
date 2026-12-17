export type LegalLink={href:string;label:string};
type LegalSection={id:string;title:string;paragraphs:string[];items?:string[];links?:LegalLink[]};
export type LegalDocument={title:string;intro:string;sections:LegalSection[]};

const whatsappTerms={href:"https://www.whatsapp.com/legal",label:"Termos e políticas do WhatsApp"};
const lgpd={href:"https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm",label:"Lei Geral de Proteção de Dados Pessoais"};
const anpd={href:"https://www.gov.br/anpd/pt-br/canais_atendimento/cidadao-titular-de-dados/denuncia-peticao-de-titular-referente-lgpd",label:"Denúncia e petição de titular na ANPD"};

export const terms:LegalDocument={
 title:"Termos de Serviço",
 intro:"Estes termos regem o uso do site, do painel e dos recursos do MarkBot para anunciantes, administradores de comunidades e participantes dos testes.",
 sections:[
  {id:"servico",title:"O que o MarkBot oferece",paragraphs:[
   "O MarkBot é um projeto independente voltado a conectar anunciantes e administradores de grupos e comunidades existentes no WhatsApp. O painel permite montar anúncios, revisar a prévia, informar condições de distribuição e acompanhar propostas e métricas.",
   "A versão atual é um ambiente de validação. Pagamentos, repasses e distribuição exibidos no painel são simulados. Use os QR Codes e códigos Pix exclusivamente no ambiente de teste. Os valores exibidos servem para validar o fluxo. Uma eventual oferta comercial será apresentada com preço, condições, regras de cancelamento e identificação do fornecedor antes da contratação."
  ]},
  {id:"conta",title:"Acesso, conta e pareamento",paragraphs:[
   "O uso dos recursos de conta é destinado a maiores de 18 anos. Se você atua em nome de uma organização, tenha autorização para representá-la. Forneça informações corretas e vincule somente uma conta do WhatsApp que você tenha direito de usar.",
   "O pareamento utiliza QR Code ou código de pareamento e exige sua autorização. Guarde esses códigos, proteja sua sessão e comunique acessos indevidos. Você pode desconectar a conta pelo painel ou revogar o dispositivo vinculado no próprio WhatsApp."
  ],links:[whatsappTerms]},
  {id:"anunciantes",title:"Campanhas de anunciantes",paragraphs:[
   "O anunciante é responsável pelo criativo, pelos links, pela veracidade da oferta, pelo atendimento às pessoas interessadas e pelas permissões para usar textos, imagens, sons, marcas e demais materiais.",
   "Ao criar um anúncio, você pode conferir a prévia no painel ou na conversa com o número oficial do MarkBot (+55 51 2185-0797). Vincule sua conta para criar, editar, confirmar campanhas e receber propostas. Não é necessário um comando de entrada ou saída para conversar. A aprovação do criativo e a solicitação de Pix de teste exigem confirmação.",
   "O preço de referência por mil pessoas pode aumentar com a especificidade da segmentação. Estimativas também dependem das condições de horário, disponibilidade e alcance potencial. Uma proposta de distribuição depende de inventário compatível e da autorização aplicável. Alcance potencial soma membros das alocações e pode contar uma pessoa mais de uma vez. O MarkBot não garante visualizações, cliques, conversões ou vendas."
  ]},
  {id:"administradores",title:"Grupos e comunidades",paragraphs:[
   "Administre somente espaços para os quais você tenha autorização. Informe regras, horários, limites e categorias compatíveis com a proposta da comunidade. Comunique aos membros as práticas de publicidade e identifique as divulgações patrocinadas de forma clara.",
   "Você pode analisar, aprovar, pedir alterações ou recusar propostas segundo as regras aplicáveis. As propostas e os repasses desta etapa servem para validar a operação. O painel do anunciante mostra a distribuição de forma agregada."
  ]},
  {id:"regras",title:"Uso permitido e conteúdo",paragraphs:[
   "Use o MarkBot em conformidade com a legislação, as regras de cada comunidade e os termos aplicáveis do WhatsApp. O MarkBot é um projeto independente. WhatsApp e Meta são marcas de seus respectivos titulares."
  ],items:[
   "É proibido enviar spam, disparar mensagens privadas sem autorização, coletar ou vender listas de contatos ou reutilizar dados de participantes para outras finalidades.",
   "São proibidos fraude, phishing, personificação, publicidade enganosa, conteúdo discriminatório, abusivo, ilegal ou que viole direitos de terceiros.",
   "Não inclua dados sensíveis ou dados pessoais de terceiros sem fundamento legal e sem as permissões exigidas. Não direcione anúncios a menores.",
   "Não contorne controles de acesso ou de consentimento, não use contas alheias e não interfira no funcionamento da plataforma."
  ]},
  {id:"criativos",title:"Propriedade intelectual e uso dos criativos",paragraphs:[
   "Você mantém os direitos sobre o conteúdo que envia. Autoriza o MarkBot a armazená-lo, ajustar sua apresentação e transmiti-lo na medida necessária para exibir a prévia, analisar a proposta e executar a distribuição que você aprovar, quando disponível.",
   "Marcas e materiais de terceiros pertencem aos respectivos titulares. A autorização para usar o serviço não transfere direitos sobre a marca ou a interface do MarkBot."
  ]},
  {id:"ia",title:"Assistente de IA e serviços de terceiros",paragraphs:[
   "O atendimento conversacional do MarkBot usa inteligência artificial para interpretar mensagens, responder dúvidas, sugerir criativos e auxiliar no cadastro de grupos. Você pode fornecer informações em qualquer ordem, pedir exemplos e revisar as sugestões. Ao iniciar o atendimento, informamos o uso de IA e disponibilizamos a Política de Privacidade. Você pode recusar esse tratamento dizendo 'continuar sem IA' ou revogar sua escolha com 'MarkBot desativar IA', sem perder o acesso ao painel.",
   "O modelo pode cometer erros ou ficar temporariamente indisponível. O MarkBot pode alternar entre modelos de texto configurados do mesmo provedor para lidar com limites de uso. Preços, permissões, disponibilidade, aprovações e pagamentos são verificados pelo sistema, não decididos pelo modelo. Revise o criativo, as condições e o valor antes de confirmar.",
   "O funcionamento do serviço depende de plataformas externas, incluindo o WhatsApp. Mudanças nessas plataformas, falhas de conexão ou manutenção podem afetar recursos e prazos. Sites de terceiros abertos por links têm suas próprias regras."
  ]},
  {id:"cancelamento",title:"Cancelamento, moderação e suspensão",paragraphs:[
   "É possível interromper o uso e desvincular a conta. Rascunhos e propostas podem ser cancelados conforme seu estado. Se uma mensagem já tiver sido publicada, sua retirada e a exclusão de cópias feitas por outras pessoas dependem dos recursos do WhatsApp e da comunidade.",
   "O MarkBot pode suspender acessos, remover conteúdo ou interromper campanhas diante de abuso, violação destes termos, risco à segurança ou obrigação legal. Você pode usar o atendimento para pedir esclarecimentos ou revisão.",
   "A legislação brasileira rege estes termos. Direitos e garantias obrigatórios, inclusive os previstos no Código de Defesa do Consumidor quando aplicável, permanecem assegurados."
  ]},
  {id:"alteracoes",title:"Alterações destes termos",paragraphs:[
   "Esta página indica a data da revisão. Mudanças relevantes serão comunicadas por meio adequado ao seu alcance e impacto. Uma nova autorização será solicitada quando for necessária."
  ],links:[{href:"/politica-de-privacidade",label:"Leia a Política de Privacidade"}]}
 ],
};

export const privacy:LegalDocument={
 title:"Política de Privacidade",
 intro:"Saiba quais dados o MarkBot usa no site, no painel e na integração opcional com o WhatsApp, por que os utiliza e como exercer seus direitos.",
 sections:[
  {id:"escopo",title:"A quem esta política se aplica",paragraphs:[
   "Esta política abrange visitantes do site, anunciantes, administradores de grupos, participantes da validação e pessoas que entram em contato com o MarkBot. Também explica o uso limitado de informações sobre grupos vinculados e interações com campanhas.",
   "O MarkBot determina as finalidades do tratamento necessário para operar o painel e a integração. Administradores e anunciantes são responsáveis pelo tratamento que realizam por conta própria em suas comunidades, ofertas e páginas de destino."
  ]},
  {id:"dados",title:"Dados tratados e de onde vêm",paragraphs:[
   "Os dados vêm do seu navegador, das informações que você fornece, da conta do WhatsApp que autoriza, das interações com o serviço e dos prestadores usados para operá-lo."
  ],items:[
   "Acesso e suporte. Identificadores de conta e sessão, nome informado, papel no painel, telefone quando necessário ao pareamento e conteúdo das solicitações de atendimento.",
   "Conexão do WhatsApp. Dados de pareamento, identificadores e informações da conta vinculada, estado da conexão, registros de autorização e material necessário para manter a sessão vinculada.",
   "Grupos cadastrados. Identificador, nome, imagem disponível, quantidade de membros, vínculo com o administrador, regras, categorias e janelas de publicação. A integração pode consultar metadados do grupo para verificar permissões. O painel de anunciantes recebe informações agregadas de alocação, sem uma lista de participantes ou de contatos.",
   "Campanhas. Texto, links, mídias quando o recurso estiver disponível, categoria, região de distribuição, orçamento de teste, horários, propostas, aprovações, comprovantes de estado e métricas. A região indicada descreve o público pretendido e não exige GPS do visitante.",
   "Interações e segurança. Comandos enviados ao MarkBot e conteúdo usado no atendimento ou em funções autorizadas, status das mensagens, eventos técnicos, identificadores de requisição, horários e registros de acesso que podem incluir endereço IP. Quando habilitados, links rastreados registram acessos e as conversões podem ser informadas pelo anunciante.",
   "Pagamentos de teste. Valores, identificadores, estados de cobrança e conciliação dos testes. O ambiente atual não recebe pagamentos comerciais. Em ambientes de teste que oferecem configuração de repasse, uma chave Pix informada para esse fim é tratada separadamente."
  ]},
  {id:"finalidades",title:"Para que usamos os dados e quais bases se aplicam",paragraphs:[
   "Usamos os dados necessários para disponibilizar o serviço solicitado e executar procedimentos preliminares a seu pedido. Isso inclui criar e acessar sua conta, montar a campanha, enviar a prévia autorizada, verificar a elegibilidade dos grupos e mostrar os resultados disponíveis.",
   "Pedimos autorização específica para parear a conta do WhatsApp e usar funções opcionais, conforme o recurso. A revogação impede os usos futuros baseados nessa autorização, observada a necessidade de conservar registros por outras bases legais.",
   "Quando aplicável e respeitados os direitos dos titulares, usamos o legítimo interesse para proteger contas, limitar abusos, detectar falhas e manter a qualidade do serviço. Também tratamos dados para cumprir obrigações legais e para exercer direitos em processos ou disputas, quando necessário.",
   "Usamos informações de campanha para estimar preço e compatibilidade com inventário, horários e regras dos grupos. Você pode pedir esclarecimentos sobre os critérios e solicitar a revisão de decisões automatizadas que afetem seus interesses, quando aplicável."
  ],links:[lgpd]},
  {id:"whatsapp",title:"Pareamento, mensagens e dados de membros",paragraphs:[
   "O pareamento associa a conta do WhatsApp ao painel mediante autorização. O número oficial do MarkBot recebe mensagens, envia prévias, propostas e confirmações; a identidade verificada do remetente determina a conta autorizada. A conexão pessoal vinculada permite consultar os grupos administrados e, quando o recurso estiver disponível, publicar somente nos espaços selecionados e autorizados. Não utilizamos o número oficial para publicar em grupos de clientes.",
   "Administradores devem respeitar a privacidade dos membros e informar as regras de publicidade de seus grupos. A venda de listas de contatos de membros é proibida. Distribuição e relatórios do anunciante usam dados agregados.",
   "Você pode desligar a integração no painel ou remover o dispositivo em «Dispositivos conectados» no WhatsApp. A desvinculação é diferente de um pedido de exclusão do histórico e dos dados da conta."
  ],links:[whatsappTerms]},
  {id:"compartilhamento",title:"Compartilhamento e prestadores",paragraphs:[
   "Usamos provedores de infraestrutura para hospedagem, armazenamento e filas, incluindo Vercel, Supabase e o serviço Redis contratado para a implantação. O WhatsApp processa as mensagens e o pareamento conforme suas próprias políticas. Se você usar o preenchimento de endereço, o CEP informado é enviado ao serviço de consulta dos Correios ou ao ViaCEP para obter os dados de localização.",
   "Para analisar uma proposta, o administrador do espaço pode receber o criativo, a categoria, as condições e o horário da campanha. As informações de distribuição exibidas ao anunciante são agregadas. Dados também podem ser compartilhados quando houver obrigação legal ou requisição válida de autoridade competente.",
   "Quando você escolhe continuar o atendimento após o aviso de uso de IA, o MarkBot pode enviar ao provedor configurado (atualmente Google Gemini; DeepSeek é uma alternativa configurável) a mensagem necessária ao pedido, trechos do histórico recente e campos pertinentes do rascunho, como texto, categoria, local de divulgação, datas, horários e orçamento. O sistema pode alternar entre modelos de texto do mesmo provedor em caso de limite ou indisponibilidade. A escolha de fornecedor não implica envio simultâneo aos dois fornecedores.",
   "No canal oficial de WhatsApp (+55 51 2185-0797), o contexto recente do atendimento é separado por contato e armazenado de forma criptografada por até 24 horas após a última atualização. O identificador técnico do contato é utilizado para encaminhar as respostas e impedir duplicidades. Não concedemos acesso a grupos, campanhas ou informações financeiras de outra conta por meio desse atendimento. Você pode pedir para desativar a IA; nesse caso, o histórico conversacional do canal é descartado.",
   "O tratamento tem a finalidade de prestar o atendimento solicitado. Você pode optar pelo atendimento sem IA ou revogar a autorização a qualquer momento com 'MarkBot desativar IA'. Não envie senhas, documentos, chaves Pix ou dados pessoais de terceiros ao assistente. O sistema restringe os campos enviados e procura excluir conteúdo sensível; essa filtragem não garante anonimização completa. Os fornecedores podem processar dados conforme seus próprios termos e condições, inclusive fora do Brasil. Quando houver um intermediador de pagamento em sandbox, ele pode receber os dados necessários para criar e conciliar a cobrança de teste, como o identificador e o valor."
  ]},
  {id:"transferencias",title:"Transferências internacionais",paragraphs:[
   "Prestadores com infraestrutura ou suporte no exterior podem processar dados fora do Brasil. Quando houver transferência internacional, a operação deve usar uma hipótese de tratamento e um mecanismo de transferência admitidos pela LGPD e pela regulamentação da ANPD. Você pode pedir detalhes sobre os países, prestadores e mecanismos aplicáveis pelo canal de privacidade."
  ],links:[{href:"https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd/resolucao-cd-anpd-no-19-de-23-de-agosto-de-2024",label:"Regulamento de transferência internacional da ANPD"}]},
  {id:"cookies",title:"Cookies e armazenamento de sessão",paragraphs:[
   "O painel usa um cookie de sessão para identificar o navegador autorizado e preservar o acesso. Na versão hospedada, esse cookie é protegido e tem validade de até sete dias. Dados temporários do pareamento também podem ficar na sessão da aba enquanto a conexão é concluída.",
   "Você pode apagar ou bloquear o cookie nas configurações do navegador. As páginas informativas continuam disponíveis, mas o login e o pareamento podem parar de funcionar. Links de campanha, quando habilitados, registram acessos no servidor para produzir métricas de campanha."
  ]},
  {id:"retencao",title:"Retenção, exclusão e segurança",paragraphs:[
   "Contas, autorizações, campanhas e registros de teste são mantidos enquanto necessários para operar o serviço, analisar incidentes, prestar atendimento, cumprir obrigações ou defender direitos. A validade do cookie é independente da retenção desses dados. Sessões temporárias e eventos do assistente têm expiração e limpeza periódica.",
   "Credenciais persistidas da conexão são armazenadas de forma criptografada na versão hospedada. Usamos restrições de acesso, autenticação e medidas técnicas para proteger os dados. O desligamento da conexão impede seu uso futuro pelo MarkBot. Você pode pedir a exclusão de dados pelo canal de privacidade.",
   "Ao encerrar a finalidade, os dados são eliminados ou anonimizados, salvo quando a guarda continuar autorizada pela legislação. Mensagens já enviadas podem permanecer no WhatsApp ou nos dispositivos de seus destinatários, conforme os controles desses serviços."
  ]},
  {id:"direitos",title:"Seus direitos e como exercê-los",paragraphs:[
   "Nos termos da LGPD, você pode solicitar confirmação do tratamento, acesso, correção e informação sobre compartilhamentos. Também pode solicitar anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em desconformidade, portabilidade conforme regulamentação, e a exclusão de dados tratados com consentimento, observadas as exceções legais.",
   "Você pode saber quando o consentimento é opcional e quais são as consequências de recusá-lo, revogá-lo e opor-se ao tratamento nas hipóteses da lei. A solicitação é gratuita. Podemos pedir informações proporcionais para confirmar que você é o titular ou representante autorizado.",
   "Ao entrar em contato, diga qual direito deseja exercer e informe o mínimo necessário para localizarmos sua conta ou interação. Evite enviar senhas, códigos de pareamento ou documentos completos no primeiro contato. Se a solicitação não for resolvida, você pode recorrer à ANPD ou aos órgãos de defesa do consumidor, conforme o caso."
  ],links:[anpd]},
  {id:"menores",title:"Crianças e adolescentes",paragraphs:[
   "As funções de conta do MarkBot são destinadas a adultos. Não devem ser usadas para segmentar anúncios a menores ou enviar dados pessoais de crianças e adolescentes. Se você identificar dados de menores tratados indevidamente, avise o MarkBot pelo canal de privacidade."
  ]},
  {id:"alteracoes",title:"Revisões desta política",paragraphs:[
   "A data da revisão aparece no topo desta página. Mudanças relevantes nas finalidades ou nos dados tratados serão divulgadas. Quando a lei exigir, pediremos novo consentimento antes de aplicar a alteração."
  ],links:[{href:"/termos-de-servico",label:"Leia os Termos de Serviço"}]}
 ],
};
