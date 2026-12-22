# Sprint 29: evidência para auditor e conformidade

> Status: Entregue · Data: 2026-12-20 · ADR: [0047](../../docs/adr/0047-evidencia-conformidade-e-workspace.md)

## Critérios de aceite
- **AC-1:** `ezproof evidence` grava uma pasta com relatório JSON, relatório Markdown, trecho do log e `manifest.json` com SHA-256, nunca por cima de arquivo existente, e `--dry-run` não grava.
- **AC-2:** `ezproof evidence verify <pasta>` confere offline: hash de cada arquivo, arquivo fora do manifesto, corrente do log e coerência do relatório; qualquer adulteração devolve código 1.
- **AC-3:** o mapa de controles ISO 27001, SOC 2 e OWASP é rotulado como rascunho que "apoia" o controle; controle sem evento no período aparece como "sem evidência".
- **AC-4:** existem três pacotes de policy em `packs/` (OWASP Agentic Skills Top 10, ISO 27001, SOC 2) com manifesto e policy válidos, e o relatório os reconhece.
- **AC-5:** `docs/matriz-publica.md` é gerado dos adapters (`npm run matrix`) e um teste falha se divergir; a matriz declara a prova manual como pendente.
- **AC-6:** o `apm.lock.yaml` é lido somente leitura (sem alias, sem tag, 2 MiB, campos conhecidos) e entra no relatório; arquivo inválido vira aviso.
- **AC-7:** `ezproof workspace` cria e mantém `ezproof-workspace.json` (caminhos só relativos) e oferece `list`, `status`, `validate`, `context` e `evidence` sobre vários repositórios, cada um com o próprio `.harness/`.

## Fora do escopo
Assinatura do relatório, revisão do mapeamento por auditor, prova manual no Copilot e no Claude Code, workflow com item que cruza repositórios, login e cobrança.
