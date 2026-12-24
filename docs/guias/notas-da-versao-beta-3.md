# Notas da versão 0.1.0-beta.3

> Status: Vivo · Atualizado: 2026-12-23 · Relacionados: [checklist de release](checklist-de-release.md), [notas da beta.2](notas-da-versao-beta-2.md), [ADR-0069](../adr/0069-ficha-automatica-sem-hub-e-avisos-de-pacote-antes-do-apply.md), [relatório de evidência](relatorio-de-evidencia.md), [versionamento](versionamento-e-compatibilidade.md)

Quarta versão beta do EZProof. Foco: segurança reforçada e a ficha de mudança funcionando sem precisar de hub (servidor da empresa).

## ATENÇÃO antes de atualizar
- **Não misture versões no mesmo projeto.** Projeto **novo** criado na beta.3 recebe a chave `changeRecord: auto` na configuração (`.harness/ezproof.yaml`; liga a ficha de mudança automática). A beta.2 **recusa** essa chave (erro "campo não permitido", testado com `plan`). Se alguém do time ainda usa a beta.2 num projeto criado pela beta.3, o ezproof dele para de planejar. Todo o time precisa estar na beta.3 (ou mais nova).
- **Projeto que já existe não muda sozinho:** atualizar a CLI não grava `changeRecord`; a configuração antiga segue válida na beta.3. Só ligue a chave (`changeRecord: auto`) quando todos estiverem na beta.3.
- **Hub antes dos devs** continua valendo (regra da [beta.2](notas-da-versao-beta-2.md#atenção-antes-de-atualizar)). O pacote pago `@ezproof/empresa` (peer = versão mínima do ezproof que ele aceita) deve exigir `ezproof >=0.1.0-beta.3` para esta versão; confira com `npm ls ezproof` na pasta do hub.

## Novidades ([ADR-0069](../adr/0069-ficha-automatica-sem-hub-e-avisos-de-pacote-antes-do-apply.md))
- **Ficha de mudança automática (`changeRecord`):** com `auto`, o G3 de pessoa (aprovação humana da entrega) grava a ficha sozinho e G2/G3 guardam o commit, com ou sem hub. O `init` e o `setup` ligam `auto` em projeto novo.
- **`plan` avisa pacote sem aprovação:** antes do `apply`, o `plan` mostra quais pacotes ainda não têm aprovação, para ninguém descobrir só na hora de instalar.
- **`package submit` lê a base pelo commit aprovado:** o envio do pacote para aprovação usa o commit que foi aprovado, não o que estiver na pasta no momento.
- **`.gitignore` completo:** o bloco do ezproof agora também ignora o que o ezproof gera (`.harness/evidence/`, `usage/`, `evals/`, `learn/`, `state/` e `catalog-seen.json`) e é criado já no início do `setup`, mesmo com aprovação pendente. Projeto existente ganha as linhas ao rodar `setup`/`apply`. Se algum desses já foi commitado, o ezproof não apaga: use `git rm -r --cached <pasta>`.
- Reforços de segurança da sprint 40 (revisão de segurança feita e testes verdes).

## Limites conhecidos
- Os mesmos da [beta.1](notas-da-versao-beta-1.md#limites-conhecidos) e da [beta.2](notas-da-versao-beta-2.md#limites-conhecidos).
- A aprovação com chave física ou celular (passkey/WebAuthn) ainda não foi testada num navegador de verdade: exige um painel no ar com endereço próprio. Vem desligada, então não afeta quem não usar.

## Atualizar de beta.2 para beta.3
Testado: projeto criado com `npx ezproof@0.1.0-beta.2 setup` e depois conferido com a build da beta.3; `doctor`, `setup` e `plan` funcionam e a configuração, o lockfile e o log da beta.2 seguem válidos.

1. Na pasta do projeto: `npm i ezproof@latest` (a tag `latest` aponta para a beta.3 depois da publicação; não existe tag `beta` no npm).
2. `npx ezproof setup` e depois `npx ezproof doctor`.
3. Num projeto antigo, ligue `changeRecord: auto` só depois de todo o time atualizar.

Sem instalar na pasta: `npx --package=ezproof@latest ezproof --version` (rode fora do repositório do ezproof, por causa do `min-release-age` no `.npmrc`, que recusa versão com menos de 7 dias).

## Para publicar (só você, Eduardo)
Passos em [checklist-de-release.md](checklist-de-release.md): mesclar o PR de release na `develop`, depois `develop` → `main`; criar a tag `v0.1.0-beta.3` na `main`; aprovar o ambiente `release` no GitHub; esperar o npm publicar sozinho; conferir `npm view ezproof`.
