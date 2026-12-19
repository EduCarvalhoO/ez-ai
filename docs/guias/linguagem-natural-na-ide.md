# Linguagem natural na IDE

> Status: Rascunho · Atualizado: 2026-12-19 · Relacionados: [roadmap](../roadmap.md#evolução-pós-feedback-decisões-do-eduardo-em-2026-12-19), [quickstart](quickstart.md), [guia do aprovador](guia-do-aprovador.md)

## Quando usar
Para pedir em texto comum ("execute a tarefa X", "em que etapa estamos?", "retome de onde parou") dentro do Claude Code ou do Copilot, com o mesmo fluxo e os mesmos gates da CLI.

## Pré-requisitos
- Projeto com `npx ez-ai init` feito e o pacote `workflow-feature` 0.6.0 ou superior instalado (traz a skill `linguagem-natural`).
- Servidor MCP (protocolo que liga ferramentas ao agente) do ez-ai registrado no ambiente.

## 1. Registrar o servidor
No `.mcp.json` do projeto (Claude Code) ou no `.vscode/mcp.json` (Copilot), com a entrada que roda `npx ez-ai mcp serve` (comando `npx`, argumentos `ez-ai`, `mcp`, `serve`). O servidor entrega as ferramentas `ez_status`, `ez_etapa`, `ez_retomar`, `ez_documento`, `ez_plano`, `ez_diagnostico`, `ez_validar`, `ez_listar`, `ez_custo`, `ez_benchmark`, `ez_perfil`, `ez_qualidade`, `ez_scan` e a busca da base (`search`, `open`, `map`).

## 2. Como funciona
Cada ferramenta chama o mesmo código do comando da CLI, e o ator é sempre `agent`. Por isso: G1 e G3 (aprovação humana) são recusados pelo servidor; `add`, `remove`, `apply`, `update`, `export`, `import` e `audit repair` não existem como ferramenta e continuam só na CLI; tudo o que for registrado entra no log de auditoria com ator `agent`.

## 3. Exemplo
Você escreve "execute a tarefa f6-exemplo". A skill chama `ez_status`, faz a etapa aceita, registra com `ez_etapa` e, ao chegar no G1, para e mostra o comando que você deve rodar na CLI.

## Verificação
`ez_ajuda` lista o mapa de pedidos; `ez_status` com um item novo responde `em-andamento`.
