---
"ezproof": minor
---

`ezproof package submit <pasta>` envia a versão publicada de um pacote para a fila de aprovação do painel do hub, e `apply`, `update`, `install`, `setup` e o hook de sessão passam a recusar, nas empresas que ligaram `packages.requireApproval`, o pacote de repositório que não foi aprovado com o mesmo hash (ADR-0065 do `ezproof-empresa`). Sem hub com servidor nada muda.
