# Plano técnico: sprint 26 (SDD)

- AC-1, AC-2: módulo puro `src/core/workflow/spec.ts` (`pontuarSpec`), sem I/O, rubrica em `docs/specs/sdd.md`.
- AC-3: `clarificar` no mesmo módulo; comando `clarificarSpec` em `src/core/comandos/spec.ts`; configuração `spec` validada em `src/core/workflow/configuracao.ts`; CLI `workflow clarify` e ferramenta MCP `ez_clarificar`.
- AC-4: `conferirSpecDoG1` chamado por `registrarEtapa` antes de gravar o G1.
- AC-5: `rastrear` (puro) e `rastrearSpec` (lê spec, plano, tarefas e arquivos de teste); CLI `workflow trace` e `ez_rastrear`.
- AC-6: `temCoautor` e flag `--exigir-coautor` em `scripts/validar-commits.mjs`; hook `commit-msg` avisa.
- AC-7: ADR-0046, spec do SDD, roadmap, índice, instrução e skill do pacote, versão 0.9.0.
