---
"ezproof": minor
---

Guarda de ferramentas no Copilot, no Cursor e no Gemini CLI (ADR-0072): `ezproof hook guard <ia>` traduz a chamada de cada IA, aplica a mesma policy do Claude Code e barra com saída 2 (falha fechada). O `setup` e o `apply` instalam o lançador `.harness/guard.cjs` e o hook de cada IA ligada em `environments`; novo ambiente `cursor` (o apelido `cursor` liga `agents-md` e `cursor`). O evento `tool-denied` ganha o campo opcional `environment`. Nível das três IAs: "só orienta" até o teste real (spike).
