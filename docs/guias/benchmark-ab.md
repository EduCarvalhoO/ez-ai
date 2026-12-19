# Benchmark A/B: com e sem ez-ai

> Status: Rascunho · Atualizado: 2026-12-19 · Relacionados: [roadmap](../roadmap.md#evolução-pós-feedback-decisões-do-eduardo-em-2026-12-19), [prova manual](prova-manual-claude-code-e-copilot.md), [tarefas de referência](../../benchmark/tasks.json)

## Quando usar
Para medir o ganho do ez-ai: a mesma tarefa feita com o workflow (grupo A) e sem ele (grupo B). Sem o grupo B, só se mede o custo de usar a ferramenta. **Este protocolo ainda precisa da sua aprovação antes da execução (as 3 tarefas atuais de `benchmark/tasks.json` servem; o roadmap fala em 6).**

## Pré-requisitos
- Repositório `harness-ai` em `D:\WorkSpace\harness-ai`, com `npm ci` e `npm run build` feitos.
- Claude Code (e, se quiser o segundo ambiente, VS Code com Copilot) funcionando.
- Uma pasta limpa por execução (cópia do repositório no mesmo commit), para uma execução não contaminar a outra.

## Protocolo
1. **Fixe o ponto de partida:** anote o commit (`git rev-parse HEAD`). As duas execuções de uma tarefa partem dele.
2. **Grupo A (com ez-ai):** numa cópia nova, rode `node dist/cli/index.js init` e instale o pacote `workflow-feature`; peça a tarefa em linguagem natural ("execute a tarefa X") e deixe o workflow percorrer as etapas, com você aprovando G1 e G3.
3. **Grupo B (sem ez-ai):** noutra cópia nova, sem `.harness/` nem agentes do pacote, faça o mesmo pedido em texto comum.
4. **Mesma régua nos dois grupos**, anotada numa tabela por tarefa e grupo:
   - critérios de aceite da tarefa atendidos (sim ou não, cada um);
   - `npm test` passou, no fim, na primeira tentativa (sim ou não);
   - tokens: rode `node dist/cli/index.js usage <transcript.jsonl>` no transcript da sessão (fica em `C:\Users\<você>\.claude\projects\...`);
   - minutos totais e quantas vezes você precisou intervir;
   - achados de revisão: rode a mesma revisão de código (`/code-review`) nos dois resultados e conte os problemas reais.
5. **Rode cada tarefa duas vezes por grupo, se der**, para ver variação (uma execução só não prova nada).
6. **Registre** os números em `docs/arquitetura/benchmark-ab-resultado.md` (um doc novo) e rode `node dist/cli/index.js benchmark --export` para o grupo A.

## Como ler o resultado
O ez-ai ganha se, com a mesma qualidade (critérios e testes), gastar menos retrabalho e menos intervenção, ou entregar mais critérios atendidos. Gastar mais tokens com resultado igual é um custo, e entra no relatório como tal. Poucas execuções valem como indício, não como prova.

## Verificação
Cada linha da tabela tem os 5 itens da régua preenchidos nos dois grupos; o commit de partida é o mesmo.
