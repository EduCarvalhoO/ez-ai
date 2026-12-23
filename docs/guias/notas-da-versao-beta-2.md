# Notas da versão 0.1.0-beta.2

> Status: Vivo · Atualizado: 2026-12-23 · Relacionados: [checklist de release](checklist-de-release.md), [notas da beta.1](notas-da-versao-beta-1.md), [ADR-0068](../adr/0068-ficha-de-mudanca-no-relatorio-do-auditor.md), [relatório de evidência](relatorio-de-evidencia.md), [versionamento](versionamento-e-compatibilidade.md)

Terceira versão beta do EZProof. Foco: provar **o que mudou** em cada entrega aprovada e fechar o ciclo com o hub (servidor da empresa) e o auditor.

## ATENÇÃO antes de atualizar
- **Atualize o hub do cliente ANTES dos devs.** Uma versão antiga do ezproof não lê um log de auditoria que tenha o evento novo `change` (o formato do log é fechado): ela acusa "log de auditoria quebrado". Se isso acontecer, **não rode `ezproof audit repair`** (ele selaria eventos legítimos); atualize o ezproof e o hub.
- **Peer mínimo do pacote pago `@ezproof/empresa` (versão mínima do ezproof que ele aceita):** hoje o `package.json` do hub declara `ezproof >=0.1.0-beta.1`. Para ler a ficha de mudança, o hub deve ser a versão que acompanha esta beta e exigir `ezproof >=0.1.0-beta.2`. O pacote pago `@ezproof/empresa` só é publicado depois que a beta.2 estiver no npm, com peer `ezproof >=0.1.0-beta.2` (o peer fica no repositório privado do hub). Confira com `npm ls ezproof` na pasta do hub.
- Só quem tem hub grava a ficha automaticamente; sem hub a ficha só é gravada com `--record` (ADR-0068, D3). Testado: o ezproof beta.1 acusa "log de auditoria quebrado" num log com o evento `change`; o beta.2 mantém a corrente íntegra.

## Novidades (PRs desde a beta.1)
- **Ficha de mudança no relatório do auditor (PR 239, ADR-0068):** evento `change` no log, com commits, arquivos, achados do `analyze` e ligação com aprovações e verificações; `workflow analyze --record`, `--redact-paths`, `evidence --reconcile` (commits da `main` sem ficha) e fotografia de itens do board (`--board-items`). Correções da revisão incluídas.
- **Ficha de mudança com índices, tetos e última decisão de pessoa (PR 244):** muda o formato da seção `changes` do relatório, só acrescentando campos: `rejected` (última decisão foi reprovação), `verificationsFailed` e `reviewsFailed` (contados sobre tudo), `filesTotal` e tetos `verificationsTotal`/`reviewsTotal` (listas cortadas mostram o total ao lado). O hub deve ser a versão que contém essa mudança (peer `ezproof >=0.1.0-beta.2`).
- **`hub report --key` (PR 240):** o auditor confere o relatório assinado pelo servidor com a chave pública (só vale no `report`).
- **Relatório de evidência (PR 237):** lista os comandos da IA barrados nos bloqueios; comando barrado não conta para o mapa de controles.
- **Pacotes (PR 235):** `package submit` envia o pacote para aprovação e o `apply` confere a lista aprovada do hub.

## Limites conhecidos
- Os mesmos da [beta.1](notas-da-versao-beta-1.md#limites-conhecidos).
- Autor e aprovador na ficha são autodeclarados; o mapa de controles continua rascunho sem revisão de auditor.

## Atualizar de beta.1 para beta.2
`npm i ezproof@latest` na pasta do projeto (hub já atualizado), depois `npx ezproof setup` e `npx ezproof doctor`. Configuração, lockfile e log anteriores continuam válidos.

## Para publicar (só você, Eduardo)
Passos em [checklist-de-release.md](checklist-de-release.md): mesclar o PR de release na `develop`, depois `develop` → `main`; criar a tag `v0.1.0-beta.2` na `main`; aprovar o ambiente `release` no GitHub; esperar o npm publicar sozinho; conferir `npm view ezproof`.
