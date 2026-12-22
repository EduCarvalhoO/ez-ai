# ADR-0046: Spec-Driven Development com clarificação por nota e commits coautorados

> Status: Aceito · Data: 2026-12-19 · Relacionados: [ADR-0043](0043-tres-modos-de-workflow-leve-medio-e-complexo.md), [ADR-0031](0031-motor-de-workflow-com-estado-no-log-e-pacote-oficial.md), [ADR-0033](0033-protecao-contra-laco-orcamento-saidas-por-etapa-e-retomada.md), [ADR-0045](0045-aprovacao-de-g1-e-g3-por-clique-na-ide.md), [spec do SDD](../specs/sdd.md), [roadmap](../roadmap.md)

> Nota (2026-12-22): o D4 foi alterado pelo [ADR-0056](0056-analista-de-contexto-e-nota-minima-85.md): a nota mínima é 85 em todos os modos.

## Contexto
O Eduardo perguntou se o ez-ai já segue Spec-Driven Development (SDD: desenvolvimento em que a especificação escrita é a fonte da verdade e o código a obedece). Hoje o ez-ai tem ficha com critérios de aceite e gates, mas: a ficha ficava em `.tmp/` (fora do repositório), ficha, plano e tarefas eram um documento só, nada ligava critério a teste e a commit, e o G1 aprovava a ficha sem medida de qualidade. Pedido: spec versionada, três artefatos ligados por critério, rastreabilidade e uma etapa de clarificação com nota que devolve perguntas até a spec ficar boa. Pedido adicional: commits sempre coautorados pela LLM usada.

## Alternativas
| Tema | Opção escolhida | Descartadas |
|---|---|---|
| D1. Onde mora a spec | **`specs/<item>/` no repositório, com `spec.md`, `plan.md` e `tasks.md`.** Impacto: a spec passa por PR e revisão como o código. | `.tmp/` (como era): recusada, some do histórico. Dentro de `docs/`: recusada, mistura documentação do produto com spec de entrega. |
| D2. Como medir a spec | **Rubrica determinística de 100 pontos em 5 dimensões, sem modelo de IA** ([spec do SDD](../specs/sdd.md)). Impacto: mesma spec, mesma nota, em qualquer máquina e no CI. | Nota por LLM: recusada, varia entre execuções e custa token. Só o verificador de completude atual: mantido por baixo, mas não dá nota nem pergunta. |
| D3. Onde entra a clarificação | **Dentro da E1, antes do G1**, como comando `workflow clarify` (e `ez_clarificar`); o G1 é recusado se a nota estiver abaixo do mínimo do modo. Impacto: nenhuma etapa nova no motor, então o log e o estado seguem iguais. | Etapa nova "E1b" no motor: recusada, muda estado, log, modos e schemas para ganho pequeno. Só orientação em texto: recusada, sem trava o agente pula. |
| D4. Mínimo por modo | **`light` 60, `medium` 75, `complex` 85, configuráveis em `.harness/workflow.json` (`spec.minScore`).** `maxRounds` (padrão 3) rodadas; depois escala à pessoa. | Mínimo único: recusado, trava tarefa pequena ou afrouxa a sensível. Rodadas ilimitadas: recusado, risco de laço. |
| D5. Compatibilidade | **A trava do G1 só vale se `specs/<item>/spec.md` existir ou `spec.required` for verdadeiro.** Itens antigos seguem como antes. | Obrigar sempre: recusado, quebra projetos instalados. |
| D6. Rastreabilidade | **IDs `AC-n`; `workflow trace` exige cada AC no plano, nas tarefas e em algum teste; commits citam `Spec: <item>/AC-n` no corpo.** Commit por critério é convenção documentada, sem bloqueio. | Bloquear commit sem referência no CI: só opt-in (`--exigir-spec`, Sprint 28) e só para `feat`/`fix`, porque commits de manutenção legítimos não têm critério. |
| D7. Coautoria da LLM | **Trailer `Co-Authored-By: <modelo> <email>` em todo commit com LLM; instrução e skills do pacote mandam; `validar-commits` avisa e recusa com `--exigir-coautor` (CI do projeto liga).** | Recusar sempre no hook: recusado, commits humanos e de bot quebrariam. Detectar o modelo no harness: recusado, o ambiente é quem sabe; o agente informa e nunca inventa. |

## Decisão
Aplicar D1 a D7. Código: `src/core/workflow/spec.ts` (nota, perguntas, clarificação, rastreio; puro), `src/core/comandos/spec.ts` (comandos e conferência do G1). Pacote `workflow-feature` 0.9.0 com instrução, skill `linguagem-natural` e agentes atualizados. O projeto passa a usar o próprio modelo: a spec desta sprint está em `specs/sprint-26-sdd/`.

## Consequências
- Positivas: critério vira teste e commit rastreável; spec fraca é barrada antes do G1; a nota é reproduzível e auditável.
- Custos: a rubrica mede forma (IDs, provas, perguntas respondidas, testes citados), não o mérito; uma spec bem formada pode estar errada.
- Riscos aceitos: o agente pode "escrever para a nota". Mitigação: o G1 continua humano e o revisor confere o mérito; pesos mudam só por novo ADR.

## Em aberto
Bloqueio de commit sem referência `Spec:` no CI; benchmark comparando tarefas com e sem clarificação (os benchmarks seguem este modelo a partir de agora).
