# policy-owasp-agentic

Pacote de policy do ez-ai para **OWASP Agentic Skills Top 10 (1.0-2026)**.

> Rascunho nao revisado por auditor. Estas regras **apoiam** controles; nao garantem conformidade com nenhuma norma. Veja o aviso do relatorio de evidencia (ez-ai evidence).

## O que cobre

AST01 Malicious Skills, AST03 Over-Privileged Skills, AST05 Untrusted External Instructions, AST06 Weak Isolation e AST08 Poor Scanning. AST02 (cadeia de suprimento), AST07 (deriva de atualizacao) e AST09 (governanca) sao cobertos pelo nucleo do ez-ai (lockfile com hash, assinatura Sigstore, aprovacao propria, log de auditoria), nao por regra de policy. AST04 (metadados inseguros) e AST10 (reuso entre plataformas) nao tem regra neste pacote.

## Como usar

1. Publique ou copie esta pasta num repositorio de pacote do GitHub (veja docs/guias/criar-pacotes.md) e assine com o workflow de release.
2. No projeto: `ez-ai add https://github.com/<login>/policy-owasp-agentic` e `ez-ai apply`.
3. Para valer em todos os projetos da organizacao, aponte `organizationPolicy` da configuracao para este pacote.

O efeito de cada regra (`deny`, `require-approval`) so restringe: nenhum nivel afrouxa outro (ADR-0020).

## Atribuicao e limites

A lista de riscos e do projeto OWASP Agentic Skills Top 10, licenciada CC BY-SA 4.0 (https://owasp.org/www-project-agentic-skills-top-10/). Este pacote so cita os identificadores e titulos; as regras sao escritas pelo ez-ai.
