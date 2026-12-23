# Benchmark A/B: resultado das rodadas 1 a 3

> Status: Vivo · Atualizado: 2026-12-20 · Relacionados: [protocolo](../guias/benchmark-ab.md), [roadmap](../roadmap.md#evolução-pós-feedback-decisões-do-eduardo-em-2026-12-19), [tarefas de referência](../../benchmark/tasks.json)

## Resumo da rodada 1
Uma tarefa, uma execução por grupo (n=1): **os dois grupos atenderam os 4 critérios e entregaram código equivalente; o grupo A (com EZProof) gastou cerca de 4 vezes mais tokens e deu mais passos, em troca de rastro de auditoria e dois portões humanos.** Uma execução só é indício, não prova.

## Como foi feito
- Tarefa `adicionar-flag-versao-curta` (`benchmark/tasks.json`): `cost --json` com teste e uso documentado. Mesmo commit de partida (`b260134`), duas cópias novas, mesmo texto de pedido.
- Grupo A: `ezproof init` e `workflow-feature` 0.6.0 instalado (`confiança: verified`); o Eduardo registrou G1 e G3.
- Grupo B: sem `.harness/` e sem o pacote, em texto comum.
- Modelo nos dois: o mesmo (`claude-opus-5-5`), herdado da sessão.

## Resultado
| Medida | A (com EZProof) | B (sem EZProof) |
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
1. **Falha do teste no grupo A:** `componentes-do-repositorio.test.ts` falha porque o pacote foi instalado dentro do próprio repositório do EZProof (os arquivos instalados têm nome diferente do `name`). Não é defeito da tarefa; é o achado já registrado "init no próprio repo". O código entregue passa no resto da suíte.
2. **Tokens:** `ezproof usage` lê só a sessão principal; somei à mão os transcripts dos subagentes do grupo A. Em B não houve subagente.
3. **Diferenças de código:** os dois tratam "desconhecido" como `null`, nunca zero. A imprime um array JSON em uma linha; B imprime JSON Lines (um objeto por linha). B escapa caracteres invisíveis no nome do agente e cria `changeset`. A cobre também os testes de argumentos e do `main`.
4. **Não é "zero EZProof" total:** o repositório já traz `.claude/` com agentes e regras próprias; o grupo B foi instruído a não usá-los.
5. **Não medido:** achados de revisão (`/code-review`) nos dois resultados e repetição da execução. Sem eles não dá para dizer se o rastro e os portões do grupo A pagam o custo extra.

## Leitura
Em uma tarefa pequena, o workflow custou mais e não melhorou o resultado visível. O que ele deu foi controle (aprovação humana registrada, ordem das etapas, auditoria). O ganho esperado aparece em tarefas maiores ou em equipe, onde o retrabalho e a falta de rastro pesam; é isso que as próximas rodadas devem medir (tarefas 2 e 3, duas execuções por grupo, revisão independente).

# Rodadas 2 e 3 (Sprint 24 e SDD da Sprint 26)

## Resumo
Com tarefas maiores e duas versões do workflow, **o EZProof gastou de 1,2 a 2,9 vezes os tokens de saída e de 0,8 a 3,3 vezes o tempo ativo do grupo B (o custo cresce com o tamanho da tarefa), sem entregar mais critérios nem menos achados de revisão**: todas as 9 execuções atenderam todos os critérios, e a revisão independente achou 0 problemas altos em todas. O que o EZProof deu a mais foi rastro (spec, plano, tarefas, log de etapas e gates). O modelo SDD (spec antes do código, com nota) não mudou o resultado: todas as specs tiraram 100 de 100 na primeira rodada e a clarificação nunca perguntou nada. n=1 por célula: é indício de proporção, não prova.

## Como foi feito
- **Base:** pré-SDD no commit `f1a884b`, grupo A com `workflow-feature` 0.7.0; SDD em `origin/develop` (`d5e8179`), `workflow-feature` 0.9.0. As duas tarefas (`cost-por-item` e `workflow-history`) não existem em nenhuma das bases, então o código pedido é o mesmo.
- **Quem executou:** subagentes do Claude (um por pasta, modelo `claude-opus-5-5` em todos), por decisão do Eduardo. Exceção: `A-leve-cost-por-item-1` pré-SDD foi uma sessão manual no Claude Desktop (mesmo modelo).
- **Tokens:** `ezproof usage` sobre o transcript do subagente (todas as respostas depois do pedido, inclusive as retomadas após cada gate). Tempo ativo: soma da duração das chamadas do subagente, sem a espera do Eduardo nos gates.
- **Gates:** `G1` e `G3` do Eduardo só na primeira execução SDD (`G1`); nas demais, aprovação antecipada por escrito do Eduardo (2026-12-20 00:18Z), registrada com o agente `previa-eduardo` (no log o ator é `agent`, não `human`). `E1` foi registrada por mim (agente `benchmark`) com o modo do grupo.
- **Revisão independente:** 9 sessões novas (modelo Sonnet), cegas ao grupo, mesma instrução: critérios, `vitest` nos arquivos alterados, `tsc` e lista de problemas reais com severidade.
- **Tarefa descartada:** `corrigir-mensagem-de-erro` já estava atendida no código (a mensagem do `add` cita os dois formatos desde a Sprint 16); o agente só acrescentou um teste. Não serve de referência e foi trocada na Sprint 27 por `list-sem-pacote-orienta` (que depois também saiu; veja o [guia do benchmark](../guias/benchmark-ab.md)).

## Resultado por tarefa
**`cost-por-item`** (5 critérios)

| Grupo | Tokens de saída | Cache lido | Tempo ativo | Arquivos (linhas) | Testes | Achados (alta/média/baixa) |
|---|---|---|---|---|---|---|
| B (texto comum) | 11.072 | 2,55 mi | 4,3 min | 7 (+89/−12) | todos passam | 0/1/2 |
| A leve, pré-SDD (sessão manual) | 12.727 | 1,97 mi | cerca de 3,6 min | 7 (+78/−11) | 1 falha conhecida¹ | 0/0/2 |
| A leve, SDD | 19.261 | 4,14 mi | 6,1 min | 6 (+92/−10) | 1 falha conhecida¹ | 0/0/3 |
| A médio, SDD | 20.998 | 4,01 mi | 6,8 min | 6 (+95/−10) | 1 falha conhecida¹ | 0/0/4 |

**`workflow-history`** (4 critérios revisados; o quinto era "checks passam")

| Grupo | Tokens de saída | Cache lido | Tempo ativo | Arquivos (linhas) | Testes | Achados (alta/média/baixa) |
|---|---|---|---|---|---|---|
| B (texto comum) | 9.215 | 1,78 mi | 3,0 min | 10 (+102/−3) | todos passam | 0/0/3 |
| A leve, pré-SDD | 20.938 | 6,05 mi | 5,6 min | 8 + 1 novo (+76/−3) | 1 falha conhecida¹ | 0/0/3 |
| A leve, SDD | 19.398 | 4,77 mi | 6,5 min | 7 + 1 novo (+69/−2) | 1 falha conhecida¹ | 0/1/3 |
| A médio, SDD² | 27.145 | 5,99 mi | 9,5 min | 11 + 1 novo (+87/−5) | 1 falha conhecida¹ | 0/0/3 |
| A complexo, SDD² | 25.681 | 6,12 mi | 9,8 min | 9 + 1 novo (+79/−6) | 1 falha conhecida¹ | 0/1/2 |

Todos atenderam 100% dos critérios (5 de 5 em `cost-por-item`, 4 de 4 em `workflow-history`) na revisão independente.

## Proporção, EZProof contra B
| Medida | `cost-por-item` | `workflow-history` |
|---|---|---|
| Tokens de saída | 1,2× (leve manual) a 1,9× (médio SDD) | 2,1× (leve SDD) a 2,9× (médio SDD); 2,3× no leve pré-SDD |
| Cache lido | 0,8× a 1,6× | 2,7× a 3,4× |
| Tempo ativo | 0,8× a 1,6× | 1,9× a 3,3× |
| Achados médios | 0 (A) contra 1 (B) | 0 a 1 (A) contra 0 (B) |

Quanto maior a tarefa, maior o custo relativo; o modo mais pesado (médio, complexo) não trouxe menos achados que o leve.

## Achados do próprio benchmark
1. **Clarificação nunca exercida:** as 5 specs SDD tiraram 100 de 100 na primeira rodada (mínimo 60, 75 ou 85) e não geraram perguntas. A rubrica determinística é fácil de bater quando o agente escreve a spec sozinho a partir de critérios já claros; o efeito da clarificação só aparece com pedidos vagos. Vale testar com pedidos propositalmente incompletos.
2. **`workflow trace` fraco:** passa antes de existir qualquer teste do item, porque conta `AC-n` em qualquer arquivo de teste e os mesmos IDs aparecem em testes de outros itens. Não prova rastreabilidade por item.
3. **Falha fixa do grupo A (¹):** `componentes-do-repositorio.test.ts` falha porque os agentes e skills do pacote instalados em `.claude/` têm `name` diferente do arquivo (achado "init no próprio repo", o mesmo da rodada 1). O agente registra o G2 como `verified` mesmo assim, e a pessoa só enxerga isso se ler o relato.
4. **Lint não roda dentro de `.tmp/`:** o `biome.json` exclui `!**/.tmp`, então `npm run lint` não processa arquivos nas cópias do benchmark; rodou-se `npx biome lint src test`.
5. **Medianos reais da revisão:** em `cost`, `--item ""` mostra o log inteiro sem aviso (B); em `history`, a lista de ferramentas MCP do guia `linguagem-natural-na-ide.md` não citava `ez_historico` (A leve SDD) e o nome do item é validado por uma regex que o `workflow step` não aplica (A complexo).

## Limites
- n=1 por célula; só duas tarefas.
- ² Subagente não abre subagentes: nos modos médio e complexo o mesmo agente fez arquiteto, implementador e revisor, então a revisão da E4 não foi independente e o modo ficou subestimado.
- Mistura de executores: uma célula foi sessão manual; as outras, subagentes. Tempo e tokens da célula manual não são estritamente comparáveis.
- G1 e G3 por aprovação antecipada nas execuções SDD (menos a primeira); o tempo de espera humana ficou de fora de propósito.
- Os revisores usaram Sonnet; os executores, Opus. Os achados "baixos" variam entre revisores e não devem ser comparados um a um.
- Clarificação respondida por mim a partir de `benchmark/tasks.json` (nenhuma pergunta chegou a ser feita).
