# Evolução do conector — P0 a P2

Status: implementação de laboratório e sandbox, não homologação comercial.

| Recurso | Implementação | Validação necessária |
|---|---|---|
| P0 seleção persistente | PostgreSQL por administrador e identidade, chave estável, remoção e pausa do inventário vinculado | Reabrir a sessão real e confirmar destinos |
| P0 comunidades | Identificar comunidade, subgrupo e avisos administrados; raiz não é destino de postagem | Aparelho e grupos voluntários |
| P0 mídia | DM Meta de testadores: baixar mídia autenticada, validar origem/tamanho/MIME, guardar hash; prévia interativa de mídia; encaminhar mídia aprovada para self-chat | Credenciais Meta e teste de renderização |
| P0 botões/listas/links | Builders oficiais, menus de DM e resposta por ID; candidato protobuf Baileys no self-chat; reações e comandos de texto como alternativa | Renderização e callbacks no dispositivo |
| P1 carrosséis | Criativo de 2–10 mídias do mesmo tipo com link; candidato de carrossel nativo de teste, preview de propostas por sequência de mídia; builder de template oficial ainda não ligado ao envio de campanhas | Teste real do formato e mapeamento de variantes |
| P1 publicação | Teste unitário de mensagem fixa, escopo de destino escolhido, confirmação explícita, diário persistente, ID de transporte e estado incerto sem retry cego | Verificar mensagem em destino autorizado |
| P1 reconexão | Backoff limitado, parada em erro fatal, timeout, recuperação de sessão e seleção persistente ao reconectar | Testes de queda real e disponibilidade |
| P1 multissessão | Sessões isoladas por administrador, limite local de 32, bloqueio de identidade ativa duplicada | Teste de carga e coordenação entre réplicas |
| P1 eficiência | Cache de metadados por 15s com invalidação e coalescência de gravação de credenciais | Benchmark comparativo sob carga real |
| P2 métricas | Recibos técnicos conhecidos no self-chat e envio de laboratório; sem contar participantes como impressões | Validar semântica dos eventos reais |
| P2 canais | Descoberta por link/código informado pelo titular, seleção apenas com função ADMIN/OWNER verificada | Confirmar retorno de viewer_metadata e postagem autorizada |

## Teste no painel

1. Atualize localhost:3000 e recupere a conexão. Em Você mesmo, ative o canal se necessário.
2. Em Formatos interativos, teste separadamente botões, lista, CTA e carrossel. Os builders do SDK geram mensagens, mas a aceitação do transporte não prova renderização. Habilite botões nas propostas somente após confirmar o funcionamento.
3. Selecione um destino administrado; configure inventário sandbox, categoria, localização, dias, horário e limite. A verificação pelo operador continua exigida.
4. Teste de publicação envia somente a mensagem fixa indicada, mediante autorização explícita do usuário, com cooldown e deduplicação. Use exclusivamente destino de laboratório com autorização dos participantes. Não envia campanhas pagas reais.
5. Métricas técnicas não são impressões, visualizações ou alcance comprovado.

Os pagamentos e o agendador comercial continuam simulados. Não há liberação de operação comercial real. A arquitetura utiliza Baileys instalado, não incorpora código de licença não comercial do OpenBot; a compatibilidade das extensões não oficiais precisa ser validada por dispositivo. As DMs oficiais exigem configuração externa e opt-in de testadores.
