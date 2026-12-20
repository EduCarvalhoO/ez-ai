# policy-iso27001

Pacote de policy do ez-ai para **ISO/IEC 27001:2022 (Anexo A)**.

> Rascunho nao revisado por auditor. Estas regras **apoiam** controles; nao garantem conformidade com nenhuma norma. Veja o aviso do relatorio de evidencia (ez-ai evidence).

## O que cobre

A.5.17, A.5.21, A.8.3, A.8.7, A.8.9, A.8.12 e A.8.19.

## Como usar

1. Publique ou copie esta pasta num repositorio de pacote do GitHub (veja docs/guias/criar-pacotes.md) e assine com o workflow de release.
2. No projeto: `ez-ai add https://github.com/<login>/policy-iso27001` e `ez-ai apply`.
3. Para valer em todos os projetos da organizacao, aponte `organizationPolicy` da configuracao para este pacote.

O efeito de cada regra (`deny`, `require-approval`) so restringe: nenhum nivel afrouxa outro (ADR-0020).

## Atribuicao e limites

Citamos so o numero do controle e uma descricao curta em palavras proprias. O texto da norma e protegido por direitos autorais da ISO e nao e copiado.
