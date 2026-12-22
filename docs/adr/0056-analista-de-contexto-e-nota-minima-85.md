# ADR-0056: Agente "analista de contexto" e nota mínima 85 em todos os modos

> Status: Aceito · Data: 2026-12-22 · Relacionados: [ADR-0046](0046-spec-driven-development-com-clarificacao-por-nota.md), [ADR-0032](0032-base-de-conhecimento-c0-c1-agentes-do-pacote-e-benchmark.md), [ADR-0043](0043-tres-modos-de-workflow-leve-medio-e-complexo.md), [spec do SDD](../specs/sdd.md)

## Contexto
O Eduardo fez dois pedidos em 2026-12-22. Primeiro, o agente da etapa E0 (mapeia o projeto antes da ficha) se chamava `cartografo`, nome provisório e pouco claro para quem compra; ele escolheu **Analista de contexto**, também no produto. Segundo, a nota mínima da clarificação (ADR-0046, D4: leve 60, médio 75, complexo 85) é baixa demais: 60 aprova spec fraca até em tarefa fácil.

## Decisão
| # | Decisão | Por quê | Alternativas recusadas |
|---|---|---|---|
| D1 | O agente passa a ter id `analista-de-contexto` (arquivo `agentes/analista-de-contexto.md`) no pacote `workflow-feature` 0.12.0. | Nome diz o que o agente faz; id igual em Claude Code e Copilot. | Manter `cartografo` como alias: recusado, dois nomes confundem e o catálogo tem um id por componente. |
| D2 | Registros antigos do log com `--agent cartografo` continuam válidos. O campo `agent` do log é um identificador livre (sem lista fechada), então nada é migrado e o log não é reescrito (ele é encadeado por hash). Há teste que prova isso. | Log de auditoria é imutável; reescrever quebraria a cadeia. | Migrar o log: recusado, invalida a integridade. |
| D3 | A nota mínima padrão é **85 em `light`, `medium` e `complex`**. Continua configurável em `.harness/workflow.json` (`spec.minScore`), e baixar abaixo do padrão da base é apontado pela detecção de afrouxamento (ADR-0048). | Spec abaixo de 85 deixa critério vago passar; uma rodada extra de pergunta custa menos que retrabalho. | Piso fixo sem configuração: recusado, bloqueia quem tem motivo legítimo e já é auditado; manter 60/75/85: recusado pelo Eduardo. |

## Consequências
- Quem tinha `minScore` explícito no `workflow.json` não muda; quem usava o padrão passa a exigir 85 em tarefa leve e média (mais perguntas, spec mais completa).
- O pacote precisa de nova versão assinada (0.12.0); quem instalou `>=0.1.0 <1.0.0` recebe na próxima atualização.
- ADR-0032 (D6) e ADR-0046 (D4) são históricos e permanecem; este ADR os supera nesses pontos.
