# Linguagem natural na IDE

> Status: Rascunho · Atualizado: 2026-12-19 · Relacionados: [roadmap](../roadmap.md#evolução-pós-feedback-decisões-do-eduardo-em-2026-12-19), [quickstart](quickstart.md), [guia do aprovador](guia-do-aprovador.md)

## Quando usar
Para pedir em texto comum ("execute a tarefa X", "em que etapa estamos?", "retome de onde parou") dentro do Claude Code ou do Copilot, com o mesmo fluxo e os mesmos gates da CLI.

## Pré-requisitos
- Projeto com `npx ezproof init` feito e o pacote `workflow-feature` 0.6.0 ou superior instalado (traz a skill `linguagem-natural`).
- Servidor MCP (protocolo que liga ferramentas ao agente) do EZProof registrado no ambiente.

## 1. Registrar o servidor
No `.mcp.json` do projeto (Claude Code) ou no `.vscode/mcp.json` (Copilot), com a entrada que roda `npx ezproof mcp serve` (comando `npx`, argumentos `ezproof`, `mcp`, `serve`). O servidor entrega as ferramentas `ez_status`, `ez_etapa`, `ez_retomar`, `ez_documento`, `ez_plano`, `ez_diagnostico`, `ez_validar`, `ez_listar`, `ez_custo`, `ez_benchmark`, `ez_perfil`, `ez_qualidade`, `ez_scan`, `ez_clarificar` (nota e perguntas da spec), `ez_rastrear` (critério → plano → tarefa → teste), `ez_analisar` (spec e plano contra o código alterado), `ez_principios` (regras da empresa em `specs/principios.md`), `ez_aprovar` e a busca da base (`search`, `open`, `map`).

## 2. Como funciona
Cada ferramenta chama o mesmo código do comando da CLI, e o ator é `agent`. Por isso: `ez_etapa` recusa G1 e G3 (aprovação humana); eles só entram por `ez_aprovar`, que abre um diálogo no seu cliente e grava só se **você** clicar em aprovar ([ADR-0045](../adr/0045-aprovacao-de-g1-e-g3-por-clique-na-ide.md)); sem suporte do cliente ou com recusa, nada é gravado e a CLI continua valendo; `add`, `remove`, `apply`, `update`, `export`, `import` e `audit repair` não existem como ferramenta e continuam só na CLI; o que o agente registra entra no log com ator `agent`; a aprovação por clique entra com ator `human` e `channel: mcp-elicitation`. Cuidado: um hook `Elicitation` do ambiente que aceite sozinho anula a prova; não configure isso.

## 3. Exemplo
Você escreve "execute a tarefa f6-exemplo". A skill chama `ez_status`, faz a etapa aceita, registra com `ez_etapa` e, ao chegar no G1, chama `ez_aprovar`: aparece um diálogo, você clica em aprovar e o gate é gravado como seu. Se o cliente não mostrar o diálogo, a skill mostra o comando da CLI.

## Verificação
`ez_ajuda` lista o mapa de pedidos; `ez_status` com um item novo responde `em-andamento`.
