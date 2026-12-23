---
"ezproof": minor
---

`ezproof package submit <pasta | login/pacote@versão>` envia a versão publicada de um pacote para a fila de aprovação do painel do hub. Com `"packageApproval": "required"` em `.harness/audit-hub.json`, `apply`, `update`, `install`, `setup`, `rollback` e o hook de sessão só gravam pacote de repositório aprovado com o mesmo hash e commit (ADR-0065 do `ezproof-empresa`); a guarda passa a proteger `node_modules/@ezproof`. Sem a chave no arquivo nada muda.
