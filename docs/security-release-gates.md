# MarkBot — gates de segurança e operação pública

O perfil atual é um sandbox privado, com porta web vinculada ao loopback.
Não mudar para uma interface pública apenas porque os testes locais passaram.

## P0 — requisitos de borda, identidade e segredos

- Contratar/configurar uma borda gerenciada com TLS, WAF, mitigação L3/L4/L7,
  limites por cliente e proteção da origem. Permitir acesso à origem apenas
  pelo gateway autenticado; bloquear exposição direta do IP da origem.
- Negar rotas /v1/local/* e /docs na borda pública. Liberar webhooks somente
  quando o provedor estiver configurado, com autenticação de mensagem.
- A identidade remota exige MFA real em provedor de identidade, sessão
  verificada pelo gateway, remoção de cabeçalhos de identidade/prova vindos
  do cliente e assinatura no servidor com remoteProof(). A prova é vinculada
  ao host, identidade, administrador e momento da autenticação MFA. Não
  interpretar uma sessão Tailscale como evidência automática de MFA.
- A janela de cinco minutos não é uma proteção de uso único: o gateway
  deve proteger o transporte e nunca expor prova ou segredo ao navegador.
- Manter segredos distintos por ambiente e função, com armazenamento em
  secret manager, logs sem valores, inventário de responsáveis e data de
  rotação. Nenhuma chave real deve entrar em arquivos rastreados pelo Git.
- Rotação operacional: obter backup e janela aprovada, provisionar nova
  credencial de menor privilégio, validar em instância de teste, atualizar
  os consumidores, verificar saúde e fluxos, revogar a antiga e registrar
  evidências. Para Redis, preparar ACL/credenciais paralelas antes de trocar
  os consumidores; não trocar senha em produção de forma unilateral.
- A conta de replicação deve ser dedicada; a prova explícita de privilégios
  SQL da rodada anterior permanece pendente e não é substituída pela
  integração funcional.

## P1 — monitoramento, dependências e arquivos

- Monitorar taxas 401/403/429/503, saturação de pool, latências, Redis,
  filas e alarmes de disponibilidade. Separar rejeições esperadas de falhas.
  As métricas locais do operador não são ainda um SIEM nem alertas externos.
- CI verifica dependências, histórico alcançável do Git, compilação e
  regressões. O scanner de padrões locais não substitui um scanner
  de segredos especializado, revogação de credenciais ou análise manual.
- Exigir relatório de vulnerabilidades de todas as imagens efetivamente
  implantadas (incluindo bases), SBOM e correção de achados críticos/altos.
  A autenticação exigida pelo Docker Scout não foi fornecida nesta rodada.
- Validar mídia antes da publicação. O screening estrutural limita PNG,
  JPEG e MP4, mas não verifica todos os codecs, CRCs, conteúdo malicioso
  ou anexos poliglotas. Exigir decodificador isolado/antivírus e quarentena
  antes de permitir uploads de usuários não confiáveis em produção.

## P2 — continuidade e auditoria

- Definir RPO/RTO e periodicidade de backups com o proprietário. Guardar
  chaves separadamente das cópias. Backup de produção deve abranger banco,
  mídias, configurações, referências de segredos, credenciais de serviço
  e mecanismo de retomada das filas; não restaurar uma sessão WhatsApp
  automaticamente nem repetir publicações com resultado incerto.
- Testar restauração em ambiente descartável, comparar integridade de
  ledger, auditoria, projeções, campanhas e entregas; executar testes
  funcionais com integrações externas desativadas. O exercício local
  usa dump sintético cifrado em memória e não constitui backup persistente.
- Antes de liberar a borda pública, realizar teste prolongado de tráfego
  autorizado com mistura de leituras/escritas, quotas reais, falhas
  controladas, recuperação, carga de mídia e usuários distribuídos.
- Contratar revisão/pentest independente com escopo e autorização
  documentados. Nenhum teste local conduzido pelo mesmo implementador
  equivale a uma certificação ou pentest independente.

Não declarar uma etapa aprovada sem evidência. Nenhuma proteção absoluta
contra DDoS, falhas desconhecidas ou comprometimento de credenciais pode
ser garantida por este conjunto de controles.
