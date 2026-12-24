# Spec-Driven Development: arquivos, rubrica e clarificação

> Status: Estável · Atualizado: 2026-12-21 · Relacionados: [ADR-0055](../adr/0055-sdd-com-principios-analise-e-mais-ambientes.md), [ADR-0046](../adr/0046-spec-driven-development-com-clarificacao-por-nota.md), [pipeline agêntico](pipeline-agentico.md), [ADR-0043](../adr/0043-tres-modos-de-workflow-leve-medio-e-complexo.md)

## Objetivo
Definir os três artefatos de um item, a rubrica da nota da spec e as regras da clarificação antes do G1, para quem escreve specs e para quem implementa o EZProof.

## Escopo
Inclui os arquivos `specs/<item>/`, a rubrica, a configuração `spec`, os comandos `workflow clarify`, `workflow trace`, `workflow analyze` e `workflow principles`, os princípios do projeto e a regra de commits. Não inclui a avaliação de mérito da spec (é humana, no G1).

## Especificação

### Arquivos
| Arquivo | Conteúdo |
|---|---|
| `specs/<item>/spec.md` | Objetivo, Critérios de aceite (`AC-1`, `AC-2`...), Fora de escopo, Testes previstos (cada AC citado), Riscos, Em aberto |
| `specs/<item>/plan.md` | Plano técnico; cita os `AC-n` que cada parte atende |
| `specs/<item>/tasks.md` | Tarefas; cada uma cita os `AC-n` que atende |

### Rubrica (100 pontos, determinística)
| Dimensão | Pontos | Como pontua |
|---|---|---|
| Estrutura | 20 | 4 por seção exigida (Objetivo, Critérios, Fora de escopo, Testes, Riscos) com 10+ caracteres |
| Critérios verificáveis | 30 | fração dos critérios com ID `AC-n` único, 15+ caracteres e uma prova (comando, arquivo, número ou verbo de efeito observável) no texto do critério, sem contar o número do próprio `AC-n` |
| Clareza | 15 | perde 3 por linha com termo vago ("etc.", "talvez", "rápido", "melhor", "bonito", "vários", "sempre", "funcionar bem"...); marcador `TODO`/`TBD`/"a definir" zera |
| Perguntas respondidas | 15 | fração dos itens de "Em aberto" com resposta ou decisão; sem pendência vale 15 |
| Testabilidade | 20 | fração dos `AC-n` citados, na seção de testes, em linha com arquivo ou comando ("validado em revisão" não conta) |

Calibrada na Sprint 27 com pedidos propositalmente vagos (antes todos tiravam 100; agora ficam abaixo de 60). Cada lacuna gera uma pergunta de texto fixo (nada inventado por modelo). Mesma spec, mesma nota.

### Clarificação e modos
`ezproof workflow clarify <item> [--round <n>]` (ferramenta MCP `ez_clarificar`) lê a spec, compara a nota com o mínimo do modo do item e responde: satisfatória (segue ao G1), perguntar (código 1, lista as perguntas) ou escalar (esgotou `maxRounds`). O agente faz as perguntas à pessoa, grava as respostas na spec e repete.

| Modo | Mínimo padrão | Artefatos |
|---|---|---|
| `light` | 85 | spec curta (objetivo, 1 a 3 AC e testes previstos citando cada AC); plano e tarefas podem caber em poucas linhas da própria spec |
| `medium` | 85 | spec, plano e tarefas |
| `complex` | 85 | spec, plano e tarefas, com revisão de documentação (E2) |

Configuração em `.harness/workflow.json`: `"spec": { "minScore": { "light": 85, "medium": 85, "complex": 85 }, "maxRounds": 3, "required": false }`. Campo desconhecido é recusado.

### Trava do G1
Registrar `G1 verified` é recusado se `specs/<item>/spec.md` existe com nota abaixo do mínimo do modo, ou se `spec.required` é verdadeiro e a spec não existe. Sem spec e sem `required`, o G1 segue como antes (compatibilidade).

### Rastreabilidade
`ezproof workflow trace <item>` (`ez_rastrear`) falha se um `AC-n` não aparece em `plan.md`, em `tasks.md` ou em algum arquivo de teste **que cite o nome do item** (no caminho ou no texto; `AC-n` de outro item não vale) sob `test/`, `tests/` ou `__tests__/` (nomes `*.test.*`, `*.spec.*`, `*_test.*`, `test_*`), ou se plano ou tarefas citam um `AC-n` que não existe na spec. Commits citam `Spec: <item>/AC-n` no corpo (convenção; `validar-commits --exigir-spec` recusa `feat`/`fix` sem a linha, opt-in).

### Princípios do projeto (ADR-0055)
`specs/principios.md` guarda as regras da empresa que valem para todo item, uma por linha, com ID: `- P-1: <regra conferível>` (aceita `**P-1**` e continuação indentada). Válido quando há ao menos um princípio, os IDs não se repetem, cada texto tem 20+ caracteres e não traz `TODO`/`TBD`/"a definir" nem termo vago. `ezproof workflow principles` (`ez_principios`) valida e lista; o G1 é recusado se o arquivo existe e é inválido. Spec, plano e tarefas podem citar `P-n`; o `analyze` recusa citação de `P-n` que não existe. O revisor recebe a lista em cada análise e confere cada princípio no diff.

### Análise contra o código (ADR-0055)
`ezproof workflow analyze <item> [--base <ref>] [--changed a,b]` (`ez_analisar`) cruza `spec.md`, `plan.md` e `tasks.md` com os arquivos alterados. Sem `--changed`, lê o git: commits desde a base (`origin/develop`, `develop`, `origin/main` ou `main`, a primeira que existir), mudanças locais e arquivos novos. O plano e as tarefas ligam critério a arquivo citando o caminho entre crases na linha do `AC-n`; pasta termina em `/`.

| Regra | Severidade | Quando |
|---|---|---|
| `plano-fora-do-diff` | erro (aviso se só parte) | o plano promete arquivo que não mudou |
| `fora-de-escopo` | erro | arquivo declarado em "Fora de escopo" mudou |
| `criterio-sem-teste` | erro | código do critério mudou e nenhum teste do item cita o `AC-n` |
| `tarefa-sem-mudanca` | erro | tarefa `[x]` cujo arquivo não mudou |
| `criterio-desconhecido`, `principio-desconhecido` | erro | `AC-n` ou `P-n` citado e inexistente |
| `criterio-sem-arquivo`, `arquivo-fora-do-plano`, `teste-fora-do-diff`, `tarefa-aberta` | aviso | critério sem caminho, código fora do plano, teste que não mudou, tarefa aberta com arquivo já mudado |

Determinístico, sem modelo de IA. Confere caminhos e citações, não o mérito do código.

### Perguntas de domínio (ADR-0055)
`ezproof workflow clarify <item> --domain` (`ez_clarificar` com `domain: true`) acrescenta até 12 perguntas de negócio (`D1`, `D2`...) pelos assuntos que a spec toca (permissão, dinheiro, tempo, arquivo, remoção, notificação, lista, integração, dado pessoal) e uma pergunta estrutural quando falta seção de regras de negócio ou casos de borda. São opcionais: não entram na nota, no veredito nem no código de saída.

### Ambientes (ADR-0055)
`--environments codex` liga `agents-md` e `--environments cursor` liga `agents-md` e `cursor` (os dois leem o `AGENTS.md`; o `cursor` instala também a guarda de ferramentas, ADR-0073); `gemini-cli` projeta as instruções em blocos do `GEMINI.md`. Só instruções têm equivalente; a [matriz pública](../matriz-publica.md) marca que não bloqueiam.

### Commits coautorados
Todo commit feito com LLM termina com `Co-Authored-By: <modelo> <email>`. `scripts/validar-commits.mjs` avisa a falta (hook `commit-msg`) e recusa com `--exigir-coautor`.

## Validação
`test/core/workflow/spec.test.ts`, `test/core/workflow/pacote.test.ts`, `test/core/workflow/principios.test.ts`, `test/core/workflow/analise.test.ts`, `test/core/workflow/diff-local.test.ts`, `test/adapters/gemini-cli.test.ts` e `test/ferramental/validar-commits.test.ts`; os itens `sprint-26-sdd` e `sprint-37-sdd` têm a spec em `specs/`.

## Compatibilidade
Mudar os pesos ou as dimensões da rubrica muda a nota de specs existentes e exige novo ADR e aviso no changelog do pacote.

## Em aberto
Nenhuma.
