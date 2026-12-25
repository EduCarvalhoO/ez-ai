# Notas da versão 0.1.0-beta.4

> Status: Vivo · Atualizado: 2026-12-24 · Relacionados: [checklist de release](checklist-de-release.md), [notas da beta.3](notas-da-versao-beta-3.md), [ADR-0072](../adr/0072-pacotes-de-norma-lgpd-e-banco-central.md), [ADR-0073](../adr/0073-guarda-de-ferramentas-no-copilot-cursor-e-gemini.md), [versionamento](versionamento-e-compatibilidade.md)

Quinta versão beta do EZProof. Foco: pacotes de norma para LGPD e Banco Central e a guarda de ferramentas em mais IAs.

## ATENÇÃO antes de atualizar
- **Projeto da beta.3 abre na beta.4 sem mudança.** Os esquemas só ganharam valores novos (ambiente `cursor` e campo opcional `environment` no evento `tool-denied`); nada que já existia foi removido.
- **O caminho inverso não vale:** projeto que ligar o ambiente `cursor`, ou cujo log tiver `tool-denied` com `environment` (gerado pela beta.4), **não abre na beta.3**. Todo o time precisa estar na beta.4 antes de ligar `cursor` ou usar a guarda nas outras IAs.
- **Hub antes dos devs** continua valendo. O pacote pago `@ezproof/empresa` (com a aba Valor do painel) deve exigir `ezproof >=0.1.0-beta.4`; confira com `npm ls ezproof` na pasta do hub.

## Novidades
- **Pacotes de norma LGPD e Banco Central ([ADR-0072](../adr/0072-pacotes-de-norma-lgpd-e-banco-central.md)):** `policy-lgpd` e `policy-bacen`, pagos, entregues pelo servidor de licenças (`setup --with policy-lgpd,policy-bacen`). O relatório de evidência ganha as seções "LGPD" e "Banco Central". O texto diz "apoia o controle", nunca "garante conformidade".
- **Guarda de ferramentas no Copilot, no Cursor e no Gemini CLI ([ADR-0073](../adr/0073-guarda-de-ferramentas-no-copilot-cursor-e-gemini.md)):** `ezproof hook guard <ia>` aplica a mesma policy do Claude Code. Novo ambiente `cursor`. **Nível nas três IAs: "só orienta"**, porque ainda não foi provado em teste real (nenhuma delas estava instalada no PC de desenvolvimento). No Claude Code a barreira segue provada.
- `.gitignore`, ficha automática e avisos da [beta.3](notas-da-versao-beta-3.md) continuam.

## Limites conhecidos
- Os mesmos da [beta.1](notas-da-versao-beta-1.md#limites-conhecidos), [beta.2](notas-da-versao-beta-2.md#limites-conhecidos) e [beta.3](notas-da-versao-beta-3.md#limites-conhecidos).
- Guarda no Copilot, Cursor e Gemini CLI: ver o ADR-0073 (falsos positivos conhecidos e ausência de teste real).

## Atualizar de beta.3 para beta.4
1. Na pasta do projeto: `npm i ezproof@latest`.
2. `npx ezproof setup` e depois `npx ezproof doctor`.

Sem instalar na pasta: `npx --package=ezproof@latest ezproof --version` (fora do repositório do ezproof, por causa do `min-release-age`).

## Para publicar
Passos em [checklist-de-release.md](checklist-de-release.md): PR de release na `develop`, depois `develop` → `main`; tag `v0.1.0-beta.4` na `main`; aprovar o ambiente `release`; conferir `npm view ezproof`.
