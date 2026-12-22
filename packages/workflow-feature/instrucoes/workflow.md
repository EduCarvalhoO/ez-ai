# Workflow de feature com gates

Toda feature percorre as etapas abaixo, nesta ordem. Quem confere cada gate está na tabela; nenhum gate `skipped` conta como aprovado.

| Etapa | O que produz | Gate seguinte |
|---|---|---|
| E0 Conhecer o projeto (opcional) | Base do projeto | — |
| E1 Spec e documentação | Spec com critérios `AC-n` verificáveis, plano e tarefas, com nota de clarificação satisfatória | — |
| E2 Revisão da documentação (opcional) | Relatório do revisor | G0 (agente); sem E2, registre o G0 direto depois da E1 |
| — | — | G1 Plano (humano aprova a ficha) |
| E3 Execução | Código e testes | G2 Verificação (o revisor reexecuta, não confia no relato) |
| E4 Code review | Relatório do revisor | — |
| E5 Entrega (opcional) | Docs, PR e registro de encerramento | G3 Entrega (humano aprova) |

## Spec-Driven Development (spec, plano, tarefas e clarificação)

O desenvolvimento parte de uma **spec versionada no repositório** (nunca em pasta temporária), em três arquivos por item: `specs/<item>/spec.md` (o quê e por quê, com critérios de aceite `AC-1`, `AC-2`...), `specs/<item>/plan.md` (plano técnico, citando os AC que cada parte atende) e `specs/<item>/tasks.md` (tarefas, cada uma citando seus AC).

1. **E1 escreve a spec** com seções Objetivo, Critérios de aceite (cada um com ID `AC-n` e uma prova: comando, arquivo, número ou efeito observável), Fora de escopo, Testes previstos (cada AC citado), Riscos e Em aberto.
2. **Clarificação antes do G1.** Rode `ezproof workflow clarify <item>` (ou `ez_clarificar`). Ele dá uma nota de 0 a 100 por rubrica objetiva (mesma spec, mesma nota) e, abaixo do mínimo do modo, devolve perguntas. **Faça as perguntas à pessoa**, grave as respostas na spec e rode de novo, até a nota ficar satisfatória. Mínimos padrão: 85 em todos os modos (`light`, `medium` e `complex`; configuráveis em `.harness/workflow.json`, chave `spec`). Esgotadas as rodadas (`maxRounds`, padrão 3) sem chegar ao mínimo, pare e leve o impasse à pessoa: replanejar, reduzir o escopo ou baixar o mínimo. O G1 é recusado enquanto a nota estiver abaixo do mínimo.
3. **Plano e tarefas** só depois da nota satisfatória; todo AC aparece no plano e em ao menos uma tarefa.
4. **Rastreabilidade na E3:** cada teste cita o AC que prova (no nome do teste ou em comentário) e cada commit cita no corpo `Spec: <item>/AC-n`. `ezproof workflow trace <item>` falha se um AC não tem plano, tarefa ou teste, e antes do G2 ele precisa passar.
5. **Por modo:** `light` usa spec curta (objetivo, 1 a 3 AC e "Testes previstos" citando cada AC (sem essa seção a nota fica abaixo de 85), plano e tarefas podem ser poucas linhas no próprio `spec.md`; os AC e a nota continuam valendo); `medium` e `complex` usam os três arquivos.

## Commits coautorados pela LLM

Todo commit feito com ajuda de uma LLM termina com o trailer `Co-Authored-By: <modelo> <email>` do modelo e fornecedor que o ambiente está usando (por exemplo `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`). Detecte o modelo pelo ambiente; se não souber, pergunte à pessoa, nunca invente. O hook `commit-msg` e `scripts/validar-commits.mjs` avisam a falta; com `--exigir-coautor` (no CI) ela é recusada.

## Modos: leve, médio e complexo

Antes do primeiro passo de um item, analise o pedido e rode `ezproof workflow suggest "<pedido>"` (ou a ferramenta `ez_sugerir_modo`). Mostre à pessoa o modo sugerido **e o porquê**, e deixe **ela decidir**; nunca escolha sozinho.

| Modo | Etapas | Subagentes |
|---|---|---|
| `light` | E1 (ficha curta), G1, E3, G2, E4, G3; sem E0, E2 e E5 | nenhum; revisor só se a pessoa pedir |
| `medium` | E1, G1, E3, G2, E4, E5, G3; sem E0 e E2 | um revisor independente na E4 |
| `complex` (padrão sem escolha) | todas | arquiteto, implementador, revisor e segurança se sensível |

Registre a escolha no primeiro passo: `ezproof workflow step <item> E1 requested --agent <id> --mode <modo> --suggested-mode <sugerido>`. O modo vale só para o item e não muda depois (para mudar, abra item novo). Gates G1, G2 e G3 e a revisão E4 valem nos três; área sensível pede `complex`.

## Regras

- Registre cada etapa e cada gate com `ezproof workflow step` (veja a skill `registrar-etapa`). O estado do item sai do log de auditoria; ninguém declara a etapa "de cabeça".
- Um gate só passa com resultado `verified`. Reprovado, use `failed`; o comando diz para onde voltar.
- Laços de agentes: no máximo 2 revisões (documentação e código). A 2ª reprovação para o fluxo e leva o impasse ao humano, que decide entre E1 (recomendado) e E3.
- G3 reprovado abre uma rodada humana e zera os contadores. A partir da 3ª rodada, ou do 3º ajuste no G1, proponha replanejar.
- Consumo (tokens e custo) é métrica, não evidência: informe o que o ambiente mediu; sem medida, o harness grava `unavailable`, nunca zero.
- Aprovação dos gates G1 e G3 é decisão humana. O harness grava quem registrou, mas a imposição vem do CI e do ruleset do repositório (job de servidor), não do texto desta instrução.
- Saídas por etapa: se `.harness/workflow.json` declara o que uma etapa deve produzir, registre com `--document <arquivo>` (o documento entregue; `ezproof workflow docs <arquivo>` confere se está completo) e `--evidence <arquivo>` (a prova, como o relatório de testes). Etapa que exige saída e chega sem ela é recusada.
- Proteção contra laço: o motor para e escala ao humano quando a janela desde a última decisão humana passa de 60 passos, de 10 passos na mesma etapa, ou quando um padrão de 1 a 3 passos se repete 3 vezes seguidas. A escala traz o motivo; só uma decisão humana zera a contagem. Orçamento de tokens e de minutos ativos é opcional, também em `.harness/workflow.json`.
- Retomada: depois de uma interrupção, rode `ezproof workflow resume`. Ele lista os itens abertos ou parados a partir do log, que é o único ponto de retomada; não crie arquivo de checkpoint.