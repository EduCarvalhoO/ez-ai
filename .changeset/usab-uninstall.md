---
"ezproof": minor
---

Novo comando `ezproof uninstall` (rode antes do `npm rm`): remove pacotes e arquivos projetados, hooks de arranque, bloco do `.gitignore` e `.harness/`, guardando cópia em `.ezproof-backup/`; só pessoa em terminal real, com confirmação; `--dry-run` mostra o plano; log de auditoria e `.harness/local/` ficam. O hook de arranque continua falhando fechado (ADR-0058).
