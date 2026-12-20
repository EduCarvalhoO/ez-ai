# Spec-Driven Development: arquivos, rubrica e clarificação

> Status: Estável · Atualizado: 2026-12-19 · Relacionados: [ADR-0046](../adr/0046-spec-driven-development-com-clarificacao-por-nota.md), [pipeline agêntico](pipeline-agentico.md), [ADR-0043](../adr/0043-tres-modos-de-workflow-leve-medio-e-complexo.md)

## Objetivo
Definir os três artefatos de um item, a rubrica da nota da spec e as regras da clarificação antes do G1, para quem escreve specs e para quem implementa o ez-ai.

## Escopo
Inclui os arquivos `specs/<item>/`, a rubrica, a configuração `spec`, os comandos `workflow clarify` e `workflow trace` e a regra de commits. Não inclui a avaliação de mérito da spec (é humana, no G1).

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
`ez-ai workflow clarify <item> [--round <n>]` (ferramenta MCP `ez_clarificar`) lê a spec, compara a nota com o mínimo do modo do item e responde: satisfatória (segue ao G1), perguntar (código 1, lista as perguntas) ou escalar (esgotou `maxRounds`). O agente faz as perguntas à pessoa, grava as respostas na spec e repete.

| Modo | Mínimo padrão | Artefatos |
|---|---|---|
| `light` | 60 | spec curta; plano e tarefas podem caber em poucas linhas da própria spec |
| `medium` | 75 | spec, plano e tarefas |
| `complex` | 85 | spec, plano e tarefas, com revisão de documentação (E2) |

Configuração em `.harness/workflow.json`: `"spec": { "minScore": { "light": 60, "medium": 75, "complex": 85 }, "maxRounds": 3, "required": false }`. Campo desconhecido é recusado.

### Trava do G1
Registrar `G1 verified` é recusado se `specs/<item>/spec.md` existe com nota abaixo do mínimo do modo, ou se `spec.required` é verdadeiro e a spec não existe. Sem spec e sem `required`, o G1 segue como antes (compatibilidade).

### Rastreabilidade
`ez-ai workflow trace <item>` (`ez_rastrear`) falha se um `AC-n` não aparece em `plan.md`, em `tasks.md` ou em algum arquivo de teste **que cite o nome do item** (no caminho ou no texto; `AC-n` de outro item não vale) sob `test/`, `tests/` ou `__tests__/` (nomes `*.test.*`, `*.spec.*`, `*_test.*`, `test_*`), ou se plano ou tarefas citam um `AC-n` que não existe na spec. Commits citam `Spec: <item>/AC-n` no corpo (convenção; `validar-commits --exigir-spec` recusa `feat`/`fix` sem a linha, opt-in).

### Commits coautorados
Todo commit feito com LLM termina com `Co-Authored-By: <modelo> <email>`. `scripts/validar-commits.mjs` avisa a falta (hook `commit-msg`) e recusa com `--exigir-coautor`.

## Validação
`test/core/workflow/spec.test.ts`, `test/core/workflow/pacote.test.ts` e `test/ferramental/validar-commits.test.ts`; o próprio item `sprint-26-sdd` tem a spec em `specs/sprint-26-sdd/`.

## Compatibilidade
Mudar os pesos ou as dimensões da rubrica muda a nota de specs existentes e exige novo ADR e aviso no changelog do pacote.

## Em aberto
Nenhuma.
