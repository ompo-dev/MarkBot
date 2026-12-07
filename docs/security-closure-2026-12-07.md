# MarkBot — fechamento da validação local de segurança

Base a71cd9c. Nenhum serviço de produção alterado.

## Resultados executados

Suite inicial: 116 testes, 7.555 asserções, zero falhas.
Suite após as novas alterações: 119 testes, 7.567 asserções, zero falhas.
Typecheck, build web, auditoria Bun sem alertas, navegador real e integração
Nginx/API/PostgreSQL/Redis isolada aprovados. O último ajuste no script de
backup foi validado pela execução real do próprio exercício.

Scanner local de segredos: 2.510 arquivos atuais, 2.889 blobs históricos,
zero achados nos cinco padrões configurados; três itens ignorados em
cada conjunto. Não é garantia de ausência de credenciais.

## Controles adicionados

- Alertas por janela de pelo menos 60 segundos para falhas de autenticação,
  pressão de admissão, corpo/origem inválidos, cooldown e indisponibilidade
  de Redis. Exposição apenas ao operador, sem dados de credenciais.
  Ainda não há entrega externa, centralização ou SIEM.
- Adaptador de ClamAV via socket Unix local, limite de dois scans em curso,
  timeout de dez segundos e resposta fail-closed quando obrigatório.
  Não envia arquivos a serviços externos. O scanner é opcional no sandbox;
  para exigir o serviço, configurar MARKBOT_ANTIVIRUS_REQUIRED=true e
  MARKBOT_CLAMD_SOCKET com um socket montado e acessível apenas à API.
  Testes de serviço ausente aprovados; nenhum daemon real foi provisionado.
  Não reativar uploads públicos até validar um scanner real e sua atualização.
- Workflow image-security para API, frontend, PostgreSQL e Redis, com
  scanner Trivy preso ao commit da release v0.36.0, permissões read-only
  e credenciais de checkout não persistidas. Falha com CVEs altas/críticas.
  Resultado do workflow remoto não confirmado; não confundir configuração
  do scanner com ausência de CVEs.
- Arquivo de backup AES-256-GCM versionado, manifesto SHA-256 por entrada,
  limite de 128 MiB de dados originais, fsync e publicação sem sobrescrita.
  Testes de integridade, chave incorreta, duplicidade e nomes inválidos.
  Exercise real em PostgreSQL descartável: 145.603 bytes, backup 397 ms,
  restore 1.129 ms; 3 usuários, 1 campanha, 1 proposta, 2 registros de
  ledger, saldo zero, 1 entrega, 3 auditorias; mídia sintética idêntica.
  O arquivo e chave efêmeros foram removidos após o exercício.
  Não é ainda backup agendado real, externo, incremental ou PITR.

## Pendências que não podem ser consideradas concluídas

WAF/CDN e DDoS distribuído, configuração MFA em provedor real, prova
explícita de permissões SQL anteriormente bloqueada, conta de replicação
dedicada, rotação operacional de segredos, resultado da análise de imagens,
antivírus real, fuzzing completo dos endpoints, alertas externos, backup
integral agendado com chave custodiada, testes sustentados de horas e
pentest independente. O benchmark de 10 mil com políticas ativas ainda
não foi validado. Não implantar publicamente até obter evidências.

Resultados: .data/load-results/security-closure-regression.log,
security-closure-final.log, backup-restore-drill.json. Consulte também
security-release-gates.md e security-p0-p2-2026-12-07.md.
