# policy-soc2

Pacote de policy do ez-ai para **SOC 2 (Trust Services Criteria)**.

> Rascunho nao revisado por auditor. Estas regras **apoiam** controles; nao garantem conformidade com nenhuma norma. Veja o aviso do relatorio de evidencia (ez-ai evidence).

## O que cobre

CC6.1, CC6.6, CC6.8, CC8.1 e CC9.2.

## Como usar

1. Publique ou copie esta pasta num repositorio de pacote do GitHub (veja docs/guias/criar-pacotes.md) e assine com o workflow de release.
2. No projeto: `ez-ai add https://github.com/<login>/policy-soc2` e `ez-ai apply`.
3. Para valer em todos os projetos da organizacao, aponte `organizationPolicy` da configuracao para este pacote.

O efeito de cada regra (`deny`, `require-approval`) so restringe: nenhum nivel afrouxa outro (ADR-0020).

## Atribuicao e limites

Citamos so o identificador do criterio e uma descricao curta em palavras proprias. O texto dos Trust Services Criteria e do AICPA e nao e copiado.
