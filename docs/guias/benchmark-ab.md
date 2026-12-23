# Benchmark A/B: com e sem EZProof

> Status: Rascunho · Atualizado: 2026-12-19 · Relacionados: [roadmap](../roadmap.md#evolução-pós-feedback-decisões-do-eduardo-em-2026-12-19), [prova manual](prova-manual-claude-code-e-copilot.md), [tarefas de referência](../../benchmark/tasks.json)

## Quando usar
Para medir o ganho do EZProof: a mesma tarefa feita com o workflow (grupo A) e sem ele (grupo B). Sem o grupo B, só se mede o custo de usar a ferramenta. **Este protocolo ainda precisa da sua aprovação antes da execução (as 3 tarefas atuais de `benchmark/tasks.json` servem; o roadmap fala em 6).**

## Pré-requisitos
- Repositório `harness-ai` em `D:\WorkSpace\harness-ai`, com `npm ci` e `npm run build` feitos.
- Claude Code (e, se quiser o segundo ambiente, VS Code com Copilot) funcionando.
- Uma pasta limpa por execução (cópia do repositório no mesmo commit), para uma execução não contaminar a outra.

## Protocolo
1. **Fixe o ponto de partida:** anote o commit (`git rev-parse HEAD`). As duas execuções de uma tarefa partem dele.
2. **Grupo A (com EZProof):** numa cópia nova, rode `node dist/cli/index.js init` e instale o pacote `workflow-feature`; peça a tarefa em linguagem natural ("execute a tarefa X") e deixe o workflow percorrer as etapas, com você aprovando G1 e G3.
3. **Grupo B (sem EZProof):** noutra cópia nova, sem `.harness/` nem agentes do pacote, faça o mesmo pedido em texto comum.
4. **Mesma régua nos dois grupos**, anotada numa tabela por tarefa e grupo:
   - critérios de aceite da tarefa atendidos (sim ou não, cada um);
   - `npm test` passou, no fim, na primeira tentativa (sim ou não);
   - tokens: rode `node <pasta do grupo A>\dist\cli\index.js usage <transcript.jsonl>` no transcript da sessão (fica em `C:\Users\<você>\.claude\projects\...`);
   - minutos totais e quantas vezes você precisou intervir;
   - achados de revisão: rode a mesma revisão de código (`/code-review`) nos dois resultados e conte os problemas reais.
5. **Rode cada tarefa duas vezes por grupo, se der**, para ver variação (uma execução só não prova nada).
6. **Registre** os números em `docs/arquitetura/benchmark-ab-resultado.md` (um doc novo) e rode `node dist/cli/index.js benchmark --export` para o grupo A.

## Modelo SDD nos benchmarks (a partir da Sprint 26)
O grupo A passa a seguir o [Spec-Driven Development](../specs/sdd.md) ([ADR-0046](../adr/0046-spec-driven-development-com-clarificacao-por-nota.md)): spec em `specs/<item>/`, `ezproof workflow clarify` até a nota atingir o mínimo do modo (anote a **nota inicial, as rodadas de clarificação e a nota final**), `workflow trace` limpo antes do G2 e commits com `Co-Authored-By` e `Spec: <item>/AC-n`. Some às colunas da régua: nota da spec, rodadas de clarificação e critérios rastreados (todos os AC com teste: sim ou não). O grupo B segue sem EZProof. A tabela do resultado compara, além dos números atuais, o efeito da clarificação (retrabalho e achados de revisão com e sem spec boa).

## Rodadas 2 e 3: tarefas maiores e comparação dos modos (Sprint 24)
Tarefas novas em `benchmark/tasks.json`: `workflow-history` (maior, pede modo médio ou complexo) e `cost-por-item` (média). Mantêm-se duas execuções por grupo e a **revisão independente**: quem revisa não é a sessão que implementou (use uma sessão nova do Claude Code com `/code-review` na pasta do resultado).

Grupos da rodada 2: **A-complexo** (EZProof, `--mode complex`), **A-médio**, **A-leve** e **B** (sem EZProof). A tarefa `corrigir-mensagem-de-erro` foi descartada: no commit de partida a mensagem do `add` já cita os dois formatos (ver [resultado](../arquitetura/benchmark-ab-resultado.md#achados-do-próprio-benchmark)); foi trocada na Sprint 27 por `list-sem-pacote-orienta`, que por sua vez saiu quando o `list` passou a orientar o próximo passo (dez/2026) e foi trocada por `index-lista-pastas`. Os resultados das rodadas 1 a 3 continuam valendo para o commit de partida delas.

Rodada 3: repita só as duas tarefas novas nos dois melhores grupos da rodada 2.

Passo a passo para cada execução (PowerShell, na pasta da cópia limpa do repositório no commit anotado):
1. `node dist/cli/index.js workflow suggest "<pedido da tarefa>"` — esperado: o modo sugerido e o porquê; anote se você concordou.
2. Peça a tarefa ao agente e registre o primeiro passo com o modo do grupo: `node dist/cli/index.js workflow step <item> E1 requested --agent <id> --mode <light|medium|complex> --suggested-mode <sugerido>` — esperado: `registrado: E1 requested` e o modo na linha de status.
3. No fim, `node dist/cli/index.js usage <transcript.jsonl>` — esperado: tokens da sessão; anote na tabela.
4. Depois de todas as execuções, `node dist/cli/index.js benchmark --export` — esperado: o relatório por tarefa e modo.

## Rodada 4: tarefa grande e ambígua (Sprint 27)
Tarefa `itens-parados-alerta`: pedido propositalmente vago, com 7 critérios que só aparecem se alguém perguntar (o que é "parado", onde configurar, onde o aviso aparece, código de saída). É onde se espera ganho do SDD: o grupo A pergunta antes de codar; o grupo B decide sozinho.

- **Grupos:** A-SDD (EZProof, modo médio, `workflow clarify` até a nota mínima, com as respostas dadas pelo Eduardo a partir dos critérios da tarefa) e B (texto comum, mesmo pedido). Mesmo commit de partida, duas execuções por grupo.
- **Execução:** sessões do Claude Code que permitem aprovação por clique (modo de aprovação por clique, nunca pré-aprovação de G1 e G3); o Eduardo recebe só os gates, um de cada vez.
- **Régua extra:** critérios (dos 7) que o resultado cumpre **sem que o pedido os tenha dito** (grupo B precisa adivinhar); nota inicial e final da spec e perguntas feitas; retrabalho (commits e ciclos E3 a E4 depois do primeiro G2); revisão independente com Sonnet em sessão nova, cega ao grupo.
- **Leitura:** o SDD só ganha se A cumprir mais dos 7 critérios ou tiver menos retrabalho que B; igualdade com mais tokens é custo, como nas rodadas 2 e 3.

### Passo a passo da rodada 4 (Sprint 37)
O pedido e os 7 critérios estão em `benchmark/tasks.json` (tarefa `itens-parados-alerta`); as respostas da clarificação, já escritas, em [`benchmark/rodada-4-respostas.md`](../../benchmark/rodada-4-respostas.md). A execução precisa dos seus cliques em G1 e G3, por isso não roda sozinha. Para cada uma das 2 execuções por grupo:
1. Pasta: `D:\WorkSpace\harness-ai`. Terminal: PowerShell. Rode `git rev-parse HEAD` e anote o commit; depois `git worktree add .tmp\r4-<grupo>-<n> <commit>` (grupo `a` ou `b`, n = 1 ou 2) e `cd .tmp\r4-<grupo>-<n>`; **nos dois grupos apague `benchmark\` e a seção "Passo a passo da rodada 4" deste guia dentro da pasta da execução** (`Remove-Item -Recurse benchmark`), para a IA não achar as respostas prontas nem o critério; no grupo A rode também `npm ci; npm run build`. Esperado: pasta limpa no mesmo commit.
2. Grupo A: `node dist/cli/index.js init`, instale o `workflow-feature`, abra o Claude Code nessa pasta e peça exatamente o texto de `request` da tarefa. Quando o agente rodar `workflow clarify` (use `--domain`), responda só com as respostas prontas; anote a nota inicial, as rodadas e a nota final. Aprove G1 e G3 pelo clique.
3. Grupo B: abra o Claude Code na pasta do grupo B (sem `.harness/`) e peça o mesmo texto. Não dê nenhuma das respostas prontas.
4. No fim de cada execução: `node dist/cli/index.js usage <transcript.jsonl>` (tokens) e conte quantos dos 7 critérios o resultado cumpre sem o pedido tê-los dito.
5. Revisão independente: abra uma sessão nova do Claude Code, sem dizer o grupo, e rode `/code-review` na pasta do resultado; conte os achados reais.
6. Registre tudo em `docs/arquitetura/benchmark-ab-resultado.md` (seção "Rodada 4") e avise o orquestrador para atualizar a apresentação. Esperado: tabela com os 5 itens da régua preenchidos nos dois grupos.

## Como ler o resultado
O EZProof ganha se, com a mesma qualidade (critérios e testes), gastar menos retrabalho e menos intervenção, ou entregar mais critérios atendidos. Gastar mais tokens com resultado igual é um custo, e entra no relatório como tal. Poucas execuções valem como indício, não como prova.

## Verificação
Cada linha da tabela tem os 5 itens da régua preenchidos nos dois grupos; o commit de partida é o mesmo.
