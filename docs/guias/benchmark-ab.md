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

## Modelo SDD nos benchmarks (a partir da Sprint 26)
O grupo A passa a seguir o [Spec-Driven Development](../specs/sdd.md) ([ADR-0046](../adr/0046-spec-driven-development-com-clarificacao-por-nota.md)): spec em `specs/<item>/`, `ez-ai workflow clarify` até a nota atingir o mínimo do modo (anote a **nota inicial, as rodadas de clarificação e a nota final**), `workflow trace` limpo antes do G2 e commits com `Co-Authored-By` e `Spec: <item>/AC-n`. Some às colunas da régua: nota da spec, rodadas de clarificação e critérios rastreados (todos os AC com teste: sim ou não). O grupo B segue sem ez-ai. A tabela do resultado compara, além dos números atuais, o efeito da clarificação (retrabalho e achados de revisão com e sem spec boa).

## Rodadas 2 e 3: tarefas maiores e comparação dos modos (Sprint 24)
Tarefas novas em `benchmark/tasks.json`: `workflow-history` (maior, pede modo médio ou complexo) e `cost-por-item` (média). Mantêm-se duas execuções por grupo e a **revisão independente**: quem revisa não é a sessão que implementou (use uma sessão nova do Claude Code com `/code-review` na pasta do resultado).

Grupos da rodada 2: **A-complexo** (ez-ai, `--mode complex`), **A-médio**, **A-leve** e **B** (sem ez-ai). A tarefa `corrigir-mensagem-de-erro` foi descartada: no commit de partida a mensagem do `add` já cita os dois formatos (ver [resultado](../arquitetura/benchmark-ab-resultado.md#achados-do-próprio-benchmark)); foi trocada na Sprint 27 por `list-sem-pacote-orienta`.

Rodada 3: repita só as duas tarefas novas nos dois melhores grupos da rodada 2.

Passo a passo para cada execução (PowerShell, na pasta da cópia limpa do repositório no commit anotado):
1. `node dist/cli/index.js workflow suggest "<pedido da tarefa>"` — esperado: o modo sugerido e o porquê; anote se você concordou.
2. Peça a tarefa ao agente e registre o primeiro passo com o modo do grupo: `node dist/cli/index.js workflow step <item> E1 requested --agent <id> --mode <light|medium|complex> --suggested-mode <sugerido>` — esperado: `registrado: E1 requested` e o modo na linha de status.
3. No fim, `node dist/cli/index.js usage <transcript.jsonl>` — esperado: tokens da sessão; anote na tabela.
4. Depois de todas as execuções, `node dist/cli/index.js benchmark --export` — esperado: o relatório por tarefa e modo.

## Rodada 4: tarefa grande e ambígua (Sprint 27)
Tarefa `itens-parados-alerta`: pedido propositalmente vago, com 7 critérios que só aparecem se alguém perguntar (o que é "parado", onde configurar, onde o aviso aparece, código de saída). É onde se espera ganho do SDD: o grupo A pergunta antes de codar; o grupo B decide sozinho.

- **Grupos:** A-SDD (ez-ai, modo médio, `workflow clarify` até a nota mínima, com as respostas dadas pelo Eduardo a partir dos critérios da tarefa) e B (texto comum, mesmo pedido). Mesmo commit de partida, duas execuções por grupo.
- **Execução:** sessões do Claude Code que permitem aprovação por clique (modo de aprovação por clique, nunca pré-aprovação de G1 e G3); o Eduardo recebe só os gates, um de cada vez.
- **Régua extra:** critérios (dos 7) que o resultado cumpre **sem que o pedido os tenha dito** (grupo B precisa adivinhar); nota inicial e final da spec e perguntas feitas; retrabalho (commits e ciclos E3 a E4 depois do primeiro G2); revisão independente com Sonnet em sessão nova, cega ao grupo.
- **Leitura:** o SDD só ganha se A cumprir mais dos 7 critérios ou tiver menos retrabalho que B; igualdade com mais tokens é custo, como nas rodadas 2 e 3.

## Como ler o resultado
O ez-ai ganha se, com a mesma qualidade (critérios e testes), gastar menos retrabalho e menos intervenção, ou entregar mais critérios atendidos. Gastar mais tokens com resultado igual é um custo, e entra no relatório como tal. Poucas execuções valem como indício, não como prova.

## Verificação
Cada linha da tabela tem os 5 itens da régua preenchidos nos dois grupos; o commit de partida é o mesmo.
