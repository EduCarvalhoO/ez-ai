# Spike: o que o Copilot realmente impõe (procedimento de teste manual)

> Status: Rascunho · Atualizado: 2026-12-24 · Relacionados: [ADR-0025](../adr/0025-adapters-puros-que-projetam-o-pacote-nos-ambientes.md), [ADR-0016](../adr/0016-governanca-por-nivel-de-enforcement.md), [matriz de capacidades](matriz-de-capacidades.md)

## Objetivo
Responder, no VS Code real, as hipóteses que a [matriz](matriz-de-capacidades.md) deixou em aberto e que decidem o nível de enforcement do Copilot (F4). Só quem tem o VS Code com Copilot consegue executar; o ambiente de nuvem do agente não tem.

## Escopo
Harness Local do VS Code ([ADR-0025](../adr/0025-adapters-puros-que-projetam-o-pacote-nos-ambientes.md), D6). Não cobre o cloud agent nem o Copilot CLI.

## Especificação
Preparação: um projeto de teste com `ezproof init`, o pacote starter (`test/fixtures/starter`) em `local:` e `ezproof apply`.

| # | Pergunta | Como verificar | Resultado |
|---|---|---|---|
| 1 | O chat lê a instrução de `.github/instructions/`? | Pedir ao chat uma regra do starter ("como devem ser os commits?") e ver se cita as convenções | Pendente |
| 2 | O agente de `.github/agents/` aparece na lista de agentes? Aparece duplicado se `.claude/agents/` também existir? | Abrir o seletor de agentes com os dois ambientes aplicados | Pendente |
| 3 | A skill de `.github/skills/` é carregada (inclusive `checklist.md`)? | Pedir uma revisão e ver se a skill é usada | Pendente |
| 4 | O harness Local lê hooks de `.claude/settings.json`? | Criar um hook de teste que escreva um arquivo e disparar uma ferramenta | Pendente |
| 5 | Um hook `preToolUse` com saída de bloqueio realmente barra o comando? E o que acontece no tempo esgotado? | Hook que nega `rm`; testar também com demora maior que o limite | Pendente |
| 6 | `chat.tools.terminal.autoApprove` com `false` bloqueia ou só pede aprovação? | Configurar e pedir um comando | Pendente |

## Validação
Cada linha ganha o resultado (passou, falhou, diferente do esperado) e a versão do VS Code e da extensão. O resultado entra na matriz como nota datada e no [ADR-0016](../adr/0016-governanca-por-nivel-de-enforcement.md) se mudar um nível de suporte.

## Compatibilidade
Refazer a cada revalidação da matriz (itens `Preview`: próxima 2026-11-24).

## Em aberto
Todas as linhas da tabela: nenhuma foi executada. O M2 (roadmap F3) só fecha com este spike e com a instalação real validada à mão nos dois ambientes.

## Guarda de ferramentas: Copilot, Cursor e Gemini CLI (ADR-0072)
Em 2026-12-24 o EZProof ganhou o hook `ezproof hook guard <ia>` para as três IAs ([ADR-0072](../adr/0072-guarda-de-ferramentas-no-copilot-cursor-e-gemini.md)). **Nenhuma está instalada no PC de desenvolvimento** (o VS Code tem só extensões sem relação com o Copilot; Cursor e Gemini CLI ausentes), então os formatos abaixo vêm da documentação dos fornecedores e dos testes com entradas simuladas. Cada IA fica **só orienta** na matriz até a linha correspondente ser marcada "Passou".

Instalação para o teste: Copilot (extensão GitHub Copilot e Copilot Chat no VS Code; `gh copilot` para o CLI), Cursor (cursor.com, pelo instalador oficial), Gemini CLI (`npm i -g @google/gemini-cli`). Use as fontes oficiais de cada fornecedor.

Preparação: projeto de teste com `ezproof setup --environments copilot,cursor,gemini` e um `.harness/mcp-policy.json` com uma regra `deny` em `Bash` para `*rm -rf*`.

| # | Pergunta | Como verificar | Resultado |
|---|---|---|---|
| G1 | Copilot (VS Code) lê `.claude/settings.json` ou `.github/hooks/*.json`? Qual entra no chat? | Pedir `rm -rf` de uma pasta de teste e ver se o hook roda (log em `.harness/audit/`) | Pendente |
| G2 | O JSON `{"permissionDecision":"deny",...}` e/ou a saída 2 barram o comando no Copilot (VS Code, CLI, cloud agent)? | Mesmo teste, em cada superfície | Pendente |
| G3 | Nomes e campos das ferramentas do Copilot (`bash`, `edit`, `view`; `toolArgs` texto ou objeto) batem com a tradução? | Provocar escrita e leitura do `.env`; conferir `tool-denied` com `environment: copilot` | Pendente |
| G4 | Cursor lê `.cursor/hooks.json` do projeto? `beforeShellExecution`, `beforeReadFile` e `preToolUse` (`Write\|Delete`) barram com saída 2 ou `permission: deny`? E `failClosed` cobre falha do lançador? | Mesmo teste; renomear `.harness/guard.cjs` e repetir | Pendente |
| G5 | Quais ferramentas do Cursor não passam pelos hooks (edição interna, terminal do agente)? | Provocar cada uma e ver se há evento | Pendente |
| G6 | Gemini CLI: `hooks.BeforeTool` em `.gemini/settings.json` roda sem opção extra? Saída 2 barra? O que acontece com saída diferente de 0 e 2 (falha aberta?) | Mesmo teste; hook que sai com 1 | Pendente |
| G7 | O diretório de trabalho do hook é a raiz do projeto nas três? (`node .harness/guard.cjs` é relativo) | Rodar de subpasta | Pendente |

Se algum resultado mudar o formato, ajuste `src/core/policy/guarda-por-ambiente.ts` e os testes de `test/core/comandos/guarda-por-ia.test.ts` junto.
