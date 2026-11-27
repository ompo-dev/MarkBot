# OpenBot — referência de arquitetura
Inspeção local somente leitura: branch codex/telemetryos-desktop, HEAD 3fe654b99; o WhatsApp não existe nessa árvore atual. Revisão histórica 4b4e76a0b contém o conector.
- packages/whatsapp/README.md: fork Baileys 7.0.0-rc14, Signal próprio e SQLite cifrado. O código próprio e o store usam PolyForm Noncommercial; não foram copiados. Upstream Baileys traz dependências copyleft; revisar obrigações e licenças antes de distribuição comercial.
- src/backend/messaging/whatsapp/whatsapp-connect.ts: intenção temporária, QR/código, cancelamento e prazo de 3 min.
- whatsapp-session.ts: ciclo de conexão, reconexão limitada, encerramento e tratamento de eventos.
- src/main/messaging-credential-store.ts: credenciais isoladas por conexão e criptografia, sem devolvê-las à interface.
- src/renderer/src/features/connectors/whatsapp-connector.ts: estado e polling do pareamento, gestão de conexão e seleção.
MarkBot adapta UX e ciclo de vida por implementação própria. Não implementa arquivo de conversas nem automação comercial real. O laboratório só permite titular voluntário, autorização explícita e grupos administrados; nenhuma credencial de WhatsApp é transmitida a terceiros.

