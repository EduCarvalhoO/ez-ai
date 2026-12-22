# Spec: Spec-Driven Development no EZProof (sprint 26)

## Objetivo
Fazer o EZProof conduzir todo desenvolvimento por spec versionada, com clarificação medida por nota antes do G1, rastreabilidade de critério a teste e coautoria da LLM nos commits. Pedido do Eduardo em 2026-12-19.

## Critérios de aceite
- AC-1: `pontuarSpec` devolve nota de 0 a 100 reproduzível (mesmo texto, mesma nota) em cinco dimensões fixas, descritas em `docs/specs/sdd.md`.
- AC-2: cada lacuna da spec gera uma pergunta de texto fixo; a spec completa tem 100 e a vaga fica abaixo de 40.
- AC-3: `ezproof workflow clarify <item>` compara a nota com o mínimo do modo (light 60, medium 75, complex 85, configurável em `.harness/workflow.json`), devolve perguntas e escala ao humano depois de `maxRounds` rodadas.
- AC-4: o G1 só é registrado se a spec `specs/<item>/spec.md` existir com nota no mínimo do modo; `spec.required` torna a spec obrigatória.
- AC-5: `ezproof workflow trace <item>` falha quando um critério AC-n não aparece no plano, nas tarefas ou em algum teste.
- AC-6: `scripts/validar-commits.mjs` avisa a falta do trailer `Co-Authored-By` e recusa com `--exigir-coautor`.
- AC-7: ADR-0046, spec `docs/specs/sdd.md`, roadmap, índice, instruções, skill `linguagem-natural` e pacote `workflow-feature` (versão 0.9.0) refletem o modelo.

## Fora de escopo
- Nota por modelo de IA (a rubrica é determinística de propósito).
- Checar commit por critério no CI (a convenção `Spec: <item>/AC-n` é documentada, sem bloqueio nesta sprint).

## Testes previstos
- AC-1 e AC-2 em `test/core/workflow/spec.test.ts` (nota da spec).
- AC-3 em `test/core/workflow/spec.test.ts` (clarificação por modo e comando `clarify`).
- AC-4 em `test/core/workflow/spec.test.ts` (G1 exige spec satisfatória).
- AC-5 em `test/core/workflow/spec.test.ts` (rastreabilidade).
- AC-6 em `test/ferramental/validar-commits.test.ts`.
- AC-7 pela skill `validar-docs` e por `test/core/workflow/pacote.test.ts`.

## Riscos
Rubrica premiar spec longa sem substância: mitigada por pesos fixos e perguntas de texto fixo, revisáveis em ADR.

## Em aberto
Nenhuma.
