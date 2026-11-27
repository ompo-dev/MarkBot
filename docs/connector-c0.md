# C0 — seleção de conector

A v6.0 remove o MarkWA Native. A implantação preferida é executor local controlado pelo titular, com credenciais fora do marketplace. O OpenBot é referência de UX e arquitetura; seu código não comercial não foi copiado.

Candidatos: Baileys (MIT declarado no repositório https://github.com/WhiskeySockets/Baileys), Zapo, outras implementações com licença adequada. Baileys 7.0.0-rc14 foi fixado como candidato de laboratório, com importação e tipos verificados. A seleção de produção depende de auditoria de dependências, teste de sincronização mínima, segurança e conformidade. Não há motor real selecionado para produção nesta revisão.

Gates: comprovar autorização da plataforma e da conta; conectar somente conta de laboratório voluntária; não importar histórico nem contatos; verificar autoridade administrativa; mostrar apenas grupos selecionados; validar revogação, isolamento, mídia, identidade, consentimento, receipt e reconnect; interromper em restrição. Não compartilhar credenciais, evitar rotação para contornar bloqueio. Sem garantia de uso comercial.

O executor local atual verifica comandos em laboratório e usa simulação. lab.ts contém o candidato de pareamento e grupo comum, isolado do scheduler, sem persistir sessão ou histórico, com envio único manual e gate explícito. Para C1/C2 comerciais, validar o driver real e cofre local, pareamento autenticado, verificação de identidade, revogação e inventário minimizado. A integração deve ficar desabilitada até aprovação dos gates.

