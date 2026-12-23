---
"ezproof": minor
---

Ficha de mudança no relatório do auditor (ADR-0068): evento `change` no log (commit, arquivos com linhas, plano, achados, spec, ligações com testes e revisões, PR, aprovação e fotografia de itens do Jira/Azure DevOps), gravado por `workflow analyze --record` e, em projeto com hub, ao registrar o G3. O relatório ganha a seção "Mudanças" (alerta de mudança depois da aprovação), `--redact-paths` e `--reconcile` (commits da branch principal sem ficha). O limite da linha sobe para 128 KiB só para a ficha (os demais eventos seguem em 16 KiB); versão antiga do ezproof não lê log com o evento novo.
