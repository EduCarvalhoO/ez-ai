# ADR-0043: Três modos de workflow (leve, médio e complexo)

> Status: Aceito · Data: 2026-12-19 · Relacionados: [ADR-0031](0031-motor-de-workflow-com-estado-no-log-e-pacote-oficial.md), [ADR-0014](0014-economia-de-tokens-no-pipeline-agentico.md), [ADR-0016](0016-governanca-por-nivel-de-enforcement.md), [benchmark A/B](../arquitetura/benchmark-ab-resultado.md), [spec do pipeline](../specs/pipeline-agentico.md)

## Contexto
No benchmark A/B da rodada 1, numa tarefa pequena o ez-ai gastou cerca de 4 vezes mais tokens (36 mil contra 7 mil) com a mesma qualidade. O pipeline completo (base do projeto, revisão de documentação, subagentes, entrega formal) é proporcional a mudanças grandes, mas pesado para um ajuste de uma linha. O Eduardo pediu três modos, com o agente sugerindo e a pessoa decidindo.

## Alternativas
| Tema | Opção escolhida | Descartadas |
|---|---|---|
| D1. Quem escolhe o modo | **O agente analisa o pedido, sugere e explica o porquê (`workflow suggest`, ferramenta `ez_sugerir_modo`); a pessoa decide e a escolha vai no primeiro evento do item.** Impacto: a decisão fica registrada e auditável, e a divergência entre sugestão e escolha (`suggestedMode`) alimenta o benchmark. | (a) Agente decide sozinho: recusada, tira da pessoa a decisão de quanto controle quer. (b) Modo fixo por projeto: recusada, o mesmo projeto tem tarefas pequenas e grandes. |
| D2. O que muda por modo | **Só as etapas opcionais (E0, E2/G0, E5) e a orientação de subagentes.** Leve desliga E0, E2 e E5; médio desliga E0 e E2; complexo mantém tudo. E1, E3, E4, G1, G2 e G3 valem sempre. Impacto: o núcleo de segurança do pipeline (gates humanos, verificação, revisão) não encolhe. | (a) Leve sem revisão (E4): recusada, tiraria o núcleo fixo do ADR-0006. (b) Modos com gates próprios: recusada, multiplica regras e testes. |
| D3. Onde o modo mora | **No campo opcional `mode` do primeiro evento `step` do item, no log de auditoria; o estado continua refeito só pelo log.** Sem `mode`, vale o complexo (compatível com itens antigos). O modo não muda no meio do item: para mudar, abre-se um item novo. Impacto: nada de arquivo de estado paralelo e nada de mudar de modo para escapar de um gate. | (a) Arquivo `.harness/modo.json`: recusada, segunda fonte da verdade. (b) Trocar de modo durante o item: recusada, permitiria pular a E2 depois de reprovar. |
| D4. Como o agente sugere | **Heurística determinística e local sobre o texto do pedido** (área sensível força complexo; alcance amplo, muitos itens ou pedido longo sobem para médio ou complexo; pedido curto e pequeno fica leve). Impacto: sem custo de tokens, sem rede, e a razão é sempre mostrada. | (a) Perguntar a um modelo: recusada, gasta tokens para decidir como economizar tokens. (b) Só perguntar à pessoa: recusada, perde a sugestão com porquê que ajuda a pessoa a aprender. |

## Decisão
Aplicar D1 a D4. Os modos só acrescentam etapas desligadas à configuração do projeto (`disabledSteps`); nunca religam o que o projeto desligou. Os limites, o disjuntor e o orçamento do [ADR-0033](0033-protecao-contra-laco-orcamento-saidas-por-etapa-e-retomada.md) valem nos três.

## Consequências
- Positivas: tarefa pequena percorre E1, G1, E3, G2, E4 e G3 sem E0, E2, E5 e sem subagentes de documentação; a escolha fica no log; a comparação de modos entra no benchmark.
- Custos: o campo `mode` e `suggestedMode` entram no schema do evento `step` (opcionais, compatíveis); a heurística pode errar, e por isso a decisão é da pessoa.
- Riscos aceitos: a pessoa pode escolher leve para algo sensível. O gate G1 humano e a revisão E4 continuam; a policy e o CI (ADR-0028) seguem como imposição, não o texto do modo.

## Revisão de segurança
O modo nunca desliga gate nem a E4; só um item novo muda de modo; o agente não escolhe sozinho (a sugestão não grava). `--mode` vem de texto livre e é validado contra três valores fixos.

## Em aberto
Calibrar a heurística com as rodadas 2 e 3 do benchmark e, se preciso, usar o histórico do log como sinal.
