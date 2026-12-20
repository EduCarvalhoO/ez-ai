# Plano: Sprint 29

Código puro em `src/core/{evidencia,apm,matriz,workspace}/`; comandos em `src/core/comandos/{evidencia,workspace,matriz}.ts`; CLI em `src/cli/{args,main}.ts`.

- **AC-1, AC-2, AC-3:** `relatorio.ts` monta o relatório, o manifesto e confere a pasta; `controles.ts` guarda o mapa rascunho.
- **AC-4:** `packs/<nome>/{harness-package.json,policy.json,README.md}`.
- **AC-5:** `matriz.ts`, `scripts/gerar-matriz.mjs` e `docs/matriz-publica.md`.
- **AC-6:** `lockfile-apm.ts` com a biblioteca `yaml` fixada.
- **AC-7:** `workspace.ts` valida o arquivo; o comando abre um contexto por repositório.
