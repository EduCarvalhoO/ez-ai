# ADR-0059: Nome do produto passa a ser EZProof

> Status: Aceito · Data: 2026-12-22 · Substitui: [ADR-0037](0037-nome-do-produto-ez-ai.md) (nome ez-ai)

## Contexto
O nome ez-ai foi escolhido em 2026-11-05 sem busca de marca. Em 2026-12-22 o Eduardo decidiu trocar para **EZProof**: o INPI está limpo e `ezproof` estava livre no npm (nada foi publicado com o nome antigo). Existem outros produtos chamados EZProof (ezproof.app e uma ferramenta da AGS), de outros ramos; a busca de marca na EUIPO continua pendente.

## Decisão
- Grafia em texto: **EZProof**. Em comando, pacote npm, arquivos e variáveis: `ezproof` (CLI `ezproof`, `EZPROOF_*`, `.harness/ezproof.yaml`, `ezproof.policy.yaml`, `ezproof.lock.json`, escopo `@ezproof/empresa`).
- ADRs antigos e changelogs ficam como histórico, sem edição.
- Não renomeados neste PR (dependem da conta do Eduardo no GitHub): repositórios `ez-ai`, `ez-ai-catalogo`, `ez-ai-empresa` e URLs/identidades de assinatura (Sigstore) e ORIGENS_OFICIAIS que os citam. Passo a passo à parte.
- Projetos que já usam os arquivos `ez-ai.*` precisam renomeá-los para `ezproof.*` (o produto não foi publicado; só o ambiente de teste do Eduardo é afetado).

- **Vers?o m?nima dos pacotes oficiais:** o `workflow-feature` at? a 0.11.0 chama `ez-ai` nos hooks; o `ezproof` ignora tags abaixo de 0.12.0 desse pacote (`VERSAO_MINIMA_DOS_OFICIAIS`) e o `rollback --to` abaixo disso ? recusado com mensagem clara. Um lockfile que j? trava a 0.11.0 s? sai dela com `ezproof update`.

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| A. Troca total de uma vez (escolhida) | Um único corte; nenhum nome velho vivo | Quebra arquivos `ez-ai.*` locais já criados |
| B. Aceitar nome velho por um tempo (alias de leitura) | Não quebra projetos existentes | Mantém código de compatibilidade para um produto ainda não publicado |
| C. Trocar só o nome público e manter `ez-ai` nos comandos | Menos mudança | Dois nomes para o mesmo produto, confuso |

## Consequências
Renomear os repositórios no GitHub muda a identidade que o Sigstore grava; pacotes já assinados (workflow-feature, catálogo, packs) devem ser reassinados depois do renome.