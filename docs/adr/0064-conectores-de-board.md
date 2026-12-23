# ADR-0064: Conectores de board (Azure DevOps e Jira) e padrão da empresa como pacote

> Status: Aceito · Data: 2026-12-23 · Relacionados: [ADR-0027](0027-hooks-e-mcp-de-pacote-mesclados-em-arquivos-compartilhados.md), [ADR-0044](0044-policy-por-parametro-de-ferramenta-mcp.md), [ADR-0050](0050-pacotes-da-empresa-hosts-e-raizes-de-confianca.md), [ADR-0054](0054-separar-o-codigo-pago-em-repositorio-privado.md), [ADR-0060](0060-aprovacao-de-pacote-so-por-pessoa.md)

## Contexto
O Eduardo pediu (2026-12-23) que o EZProof se conecte ao board da empresa (Azure DevOps e outros) e que, na primeira vez, o agente peça o padrão de preenchimento das atividades, salve como pacote e suba no hub da empresa. O G1 foi aprovado por ele no mesmo dia (ficha: `tarefas/G1-conectores-boards/proposta-de-escopo.md` do projeto).

Fatos conferidos em 2026-12-22/23: o servidor MCP remoto do Azure DevOps (`mcp.dev.azure.com`) está em preview, só aceita Entra e não suporta Claude Code nem Copilot CLI; o servidor local oficial (`@azure-devops/mcp`) é o GA e aceita login interativo ou token. O Jira tem servidor remoto oficial (`mcp.atlassian.com/v2/mcp`, OAuth 2.1).

## Decisões
Cada decisão traz a recomendação (escolhida), o que muda no projeto, as outras formas e por que não.

- **D1. Quais boards.** Azure DevOps e Jira Cloud, com um catálogo único (`src/core/conectores/boards.ts`); novos boards entram só com mais uma entrada. Outras: só Azure DevOps (deixa metade do mercado de fora); todos de uma vez (sem teste real de cada); MCP genérico (sem catálogo não dá para classificar leitura e escrita).
- **D2. Como fala com o board.** Servidores MCP oficiais, projetados em `.mcp.json` com versão fixa (`@azure-devops/mcp@2.11.1`, só o domínio `work-items`) e segredo só por `${VAR}`. Outras: API REST própria (manutenção nossa, mais superfície de ataque); esperar o remoto da Microsoft (trava a entrega).
- **D3. Credencial.** Fica com o dev: login do próprio board ou o NOME de uma variável de ambiente (`--token-env`); o valor nunca é gravado. Para Azure DevOps com token o servidor lê `PERSONAL_ACCESS_TOKEN` (base64 de `email:pat`). Outras: token único da empresa (um vazamento expõe tudo e some a rastreabilidade); EZProof guardar o token (vira alvo).
- **D4. O que o agente pode fazer.** Leitura livre; escrita (criar, atualizar, comentar, ligar) pergunta à pessoa; apagar, desligar vínculo e mexer na estrutura (projeto, sprint, tela, quadro) é bloqueado. Implementado como `permissions` allow/ask/deny do Claude Code em `.claude/settings.json` (arquivo que a guarda do ADR-0062 já protege contra edição pela IA). Outras: tudo livre (risco de bagunçar o board); tudo com pergunta (irrita na leitura); só leitura (não preenche atividade).
- **D5. Quem aprova e publica o padrão.** O agente aprende o padrão com a pessoa (`ez_board_padrao_perguntas`) e salva um RASCUNHO (`ez_board_padrao_salvar` grava `SKILL.md` e `padrao.json` em `.harness/board/rascunho/<nome>/`; recusa texto que pareça segredo). Publicar é de pessoa: o Gestor confere, usa `package add` e `package sign` e sobe no hub/catálogo da empresa (ADR-0060 e ADR-0050). `board connect` também recusa agente e CI. Outras: agente publica sozinho (viola o ADR-0060).
- **D6. Grátis ou Empresa.** Grátis: conectar, ler, preencher com confirmação e salvar o padrão como pacote local (ADR-0054: pacote local é grátis). Empresa (pago, repositório privado `ezproof-empresa`): publicar o padrão no hub/catálogo, assinar com a chave da empresa, política central e a tela Conexões no painel. Outras: tudo grátis (perde o gancho de venda); tudo pago (o dev solo não experimenta).
- **D7. Tela Conexões no painel.** No `ezproof-empresa`, só leitura do estado (board, quem conectou, rascunhos, pacote ativo) e sem guardar segredo; entra depois do núcleo.

## Consequências
- O núcleo grátis ganha o comando `ezproof board connect|status|pattern` e 3 ferramentas MCP (`ez_board_status`, `ez_board_padrao_perguntas`, `ez_board_padrao_salvar`). `connect` NÃO é ferramenta MCP.
- Só Claude Code aplica `permissions`; em outros ambientes vale a configuração do board e a revisão do padrão. Um só board por projeto nesta versão (`.harness/board.json`).
- O nome do servidor (`ezproof-azure-devops`, `ezproof-jira`) é parte do contrato: as regras `mcp__<servidor>__<ferramenta>` dependem dele.
- Risco aceito: as listas de ferramentas vêm da documentação dos fornecedores em 2026-12; ferramenta nova não listada cai no comportamento padrão do Claude Code (pergunta). Gatilho de revisão: Azure DevOps remoto GA com suporte ao Claude Code; mudança dos nomes de ferramenta.
