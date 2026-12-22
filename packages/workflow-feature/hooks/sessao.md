# Hooks de sessão do EZProof

Os componentes `sessao-inicio` e `sessao-fim` rodam `hooks/sessao.mjs`, que acha o EZProof instalado (no projeto ou global) e chama `ezproof hook session-start` e `session-end`, no
início e no fim de cada sessão do Claude Code (ADR-0052 do EZProof). Eles:

- enviam ao hub de auditoria o que ainda não foi enviado, quando `.harness/audit-hub.json` tem `"auto": "always"`;
- gravam o consumo de tokens da sessão em `.harness/usage/sessions/` (o `ezproof cost` mostra);
- no início, atualizam os pacotes oficiais (`"autoUpdate": "official"`), no máximo uma vez por dia, e lembram do
  login corporativo vencido ou de um envio que falhou.

Nunca travam a sessão: saem sempre com 0 e só avisam. Nada aqui aprova G1/G3 nem aceita permissão nova.
