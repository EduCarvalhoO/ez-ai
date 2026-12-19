# Benchmark A/B: resultado da rodada 1

> Status: Vivo · Atualizado: 2026-12-19 · Relacionados: [protocolo](../guias/benchmark-ab.md), [roadmap](../roadmap.md#evolução-pós-feedback-decisões-do-eduardo-em-2026-12-19), [tarefas de referência](../../benchmark/tasks.json)

## Resumo
Uma tarefa, uma execução por grupo (n=1): **os dois grupos atenderam os 4 critérios e entregaram código equivalente; o grupo A (com ez-ai) gastou cerca de 4 vezes mais tokens e deu mais passos, em troca de rastro de auditoria e dois portões humanos.** Uma execução só é indício, não prova.

## Como foi feito
- Tarefa `adicionar-flag-versao-curta` (`benchmark/tasks.json`): `cost --json` com teste e uso documentado. Mesmo commit de partida (`b260134`), duas cópias novas, mesmo texto de pedido.
- Grupo A: `ez-ai init` e `workflow-feature` 0.6.0 instalado (`confiança: verified`); o Eduardo registrou G1 e G3.
- Grupo B: sem `.harness/` e sem o pacote, em texto comum.
- Modelo nos dois: o mesmo (`claude-opus-5-5`), herdado da sessão.

## Resultado
| Medida | A (com ez-ai) | B (sem ez-ai) |
|---|---|---|
| Critérios 1 a 3 (JSON por agente, testes, uso) | atendidos | atendidos |
| `typecheck` e `biome lint` | passam | passam |
| `npm test` | 1 falha (ver nota 1); resto passa | 1296 testes, todos passam |
| Arquivos alterados | 8 (+125/−6) | 5 mais 2 novos (+75/−7) |
| Tokens de saída (sessão + subagentes) | 36.338 | 7.103 |
| Cache lido (sessão + subagentes) | 4,27 milhões | 1,05 milhão |
| Cache gravado | 295 mil | 80 mil |
| Subagentes usados | 7 chamadas | 0 |
| Minutos de relógio | 17 (cerca de 8 deles esperando G1 e G3) | 16 |
| Intervenções humanas | 2 (G1 e G3, exigidos pelo workflow) | 0 |
| Rastro de auditoria | etapas E1 a E5, G0 a G3 no log encadeado | nenhum |

## Notas e limites
1. **Falha do teste no grupo A:** `componentes-do-repositorio.test.ts` falha porque o pacote foi instalado dentro do próprio repositório do ez-ai (os arquivos instalados têm nome diferente do `name`). Não é defeito da tarefa; é o achado já registrado "init no próprio repo". O código entregue passa no resto da suíte.
2. **Tokens:** `ez-ai usage` lê só a sessão principal; somei à mão os transcripts dos subagentes do grupo A. Em B não houve subagente.
3. **Diferenças de código:** os dois tratam "desconhecido" como `null`, nunca zero. A imprime um array JSON em uma linha; B imprime JSON Lines (um objeto por linha). B escapa caracteres invisíveis no nome do agente e cria `changeset`. A cobre também os testes de argumentos e do `main`.
4. **Não é "zero ez-ai" total:** o repositório já traz `.claude/` com agentes e regras próprias; o grupo B foi instruído a não usá-los.
5. **Não medido:** achados de revisão (`/code-review`) nos dois resultados e repetição da execução. Sem eles não dá para dizer se o rastro e os portões do grupo A pagam o custo extra.

## Leitura
Em uma tarefa pequena, o workflow custou mais e não melhorou o resultado visível. O que ele deu foi controle (aprovação humana registrada, ordem das etapas, auditoria). O ganho esperado aparece em tarefas maiores ou em equipe, onde o retrabalho e a falta de rastro pesam; é isso que as próximas rodadas devem medir (tarefas 2 e 3, duas execuções por grupo, revisão independente).
