# ADR-0060: Aprovação de pacote só por pessoa

> Status: Aceito · Data: 2026-12-22 · Relacionados: [ADR-0048](0048-endurecimento-pos-code-review.md), [ADR-0058](0058-pacotes-fora-do-git-do-cliente-e-configuracao-em-yaml.md)

## Contexto
No teste do pacote oficial (2026-12-22) o `apply --approve <id>` gravou a aprovação própria no lockfile sem confirmar que quem rodava era uma pessoa. Os portões G1 e G3 já exigem terminal real e confirmação (ADR-0048); a aprovação de pacote era o ponto mais fraco do que vendemos (aprovação humana).

## Decisão
`--approve` e `--accept-permissions` (em `setup`, `apply`, `update` e `install`) só valem com terminal real (stdin e stderr TTY). Sem terminal (agente, pipe, CI) o comando é recusado antes de gravar qualquer coisa. Com terminal, a pessoa vê a lista e digita a frase `aprovar N` (N = quantidade de itens) ou `aprovar permissoes`; qualquer outra resposta cancela. `--dry-run` não grava e não pergunta. Quem clona o projeto não usa as flags: a aprovação já está no lockfile e o `install` não pede nada.

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| A. Terminal real + frase (escolhida) | Mesmo padrão de G1/G3; barra agente e CI | Não prova quem é a pessoa, só que há um humano no teclado |
| B. Aprovar também por chave física (WebAuthn) | Prova a pessoa | Recurso pago de empresa; exige chave cadastrada |
| C. Manter só a flag | Simples | Um agente com acesso ao shell aprova sozinho |

## Consequências
Automação que usava `--approve` ou `--accept-permissions` sem terminal para de funcionar (era o risco que se queria fechar). O pacote `workflow-feature` oficial já vem liberado e o `autoUpdate` não usa as flags. Fora do escopo: `rollback` (a CLI não aceita `--accept-permissions` nele) e o MCP (não instala pacote).