# MarkBot — validação adicional de infraestrutura de segurança

Base 829849b. Todos os testes foram executados no projeto Docker descartável
markbot-security-p0p2, com WhatsApp, LLM e pagamentos externos desativados.
O ambiente real não foi modificado.

## Replicação com privilégio dedicado

- O migrador provisiona markbot_replication com LOGIN e REPLICATION, sem
  superuser, criação de banco/role ou herança. Usa credencial distinta.
- O primário restringe o HBA à identidade de replicação, com rejeição
  explícita de conexões comuns dessa identidade. Remove a regra legada.
- A réplica recebe somente a credencial dedicada, mantém passfile privado
  e usa primary_conninfo explícito. Espera o migrador antes do basebackup.
- Inicialização, 60 campanhas replicadas, 40 leituras em fallback,
  reinício e navegador aprovados. A consulta pg_stat_replication confirmou
  markbot_replication em estado streaming. Worker publicou campanha simulada.
- A validação de negações diretas de privilégios SQL, bloqueada numa rodada
  anterior, permanece pendente; a inspeção de identidade não a substitui.
  A migração de uma réplica legada real requer backup e janela de manutenção.

## Antivírus

ClamAV 1.5 real, imagem oficial baixada, digest
sha256:cc5dfc094ba3afcec914ce00a860e9263d24ac6625131fc69c943cdd2bae5f56.
Socket Unix compartilhado apenas com os consumidores autorizados, sem
publicar TCP. O scanner é obrigatório quando o overlay é habilitado.
O overlay operacional mantém volume de assinaturas e rede própria para
atualizações. A validação foi isolada, com assinaturas presentes na imagem
e atualizações externas desabilitadas. Reservar 4 GiB de RAM para o scanner.
Não instalar o overlay no ambiente real sem planejar capacidade e atualização.

Teste real: amostra benigna aceita, EICAR (amostra inofensiva padronizada)
rejeitado, PNG enviado e recuperado pela API com bytes idênticos; 130 ms
no total. Após parar o daemon, upload retornou 503 e zero registros de
mídia foram criados. O cliente também não aceita confirmação OK prematura.
O workflow de imagens inclui ClamAV. Resultado da análise de CVEs ainda
não confirmado. Nenhuma execução Actions foi retornada para 829849b.

## Restauração com mídia efetivamente armazenada

Worker isolado parado durante o exercício, sem clientes externos.
Arquivo cifrado de 161.152 bytes; backup 818 ms, restauração 1.529 ms.
7 usuários, 121 campanhas, 1 proposta, 2 lançamentos contábeis, saldo
zero, 1 entrega, 3 auditorias, 1 mídia e 4 registros de outbox restaurados.
PNG de 68 bytes efetivamente enviado à API foi recuperado e verificado
por SHA-256 contra a referência no banco restaurado. O banco descartável,
arquivo e chave efêmera foram removidos. Não prova recuperação de Redis,
sessões externas ou operação contínua; backup real agendado, externo e
PITR ainda requerem implantação, retenção e custódia de chaves.

## Reproduzir

Use exclusivamente compose.validation.yaml e compose.antivirus.validation.yaml
com o projeto de teste markbot-security-p0p2. Scripts:
check-stack-review.ts, check-media-antivirus.ts (inclusive modo
--unavailable após parar clamav), check-backup-restore.ts --with-media.
O overlay compose.antivirus.yaml é configuração operacional, não foi
aplicado ao projeto real. Imagens e assinaturas precisam de revisão periódica.

## Pendências externas e de validação

WAF/CDN, mitigação DDoS distribuída, MFA real, teste explícito de
permissões SQL, rotação de credenciais reais, execução e aprovação
do scanner de imagens, fuzzing amplo de todos os endpoints, alertas externos,
backup agendado e completo, teste sustentado de horas, carga de 10 mil
usuários sob políticas ativas e pentest independente. Nenhum desses itens
deve ser marcado como concluído por ter apenas configuração ou documentação.

Evidências locais: stack-review.json, security-antivirus.json,
security-antivirus-outage.json, backup-restore-drill.json,
security-replica-antivirus-regression.log.
