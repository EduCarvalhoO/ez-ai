# Pacotes da empresa: criar, assinar, publicar e instalar

> Status: Vivo · Atualizado: 2026-12-23 · Relacionados: [ADR-0050](../adr/0050-pacotes-da-empresa-hosts-e-raizes-de-confianca.md), [runbook de assinatura](runbook-assinatura.md), [spec de configuração](../specs/configuracao-e-lockfile.md)

O dev pode fazer tudo pela IA: as skills `pacotes-da-empresa` e `ajuda-ezproof` (pacote `workflow-feature` v0.10.0) chamam as ferramentas `ez_pacote_*` do `ezproof mcp serve`. Pela CLI, o mesmo fluxo é `ezproof package`. O texto completo de cada tópico sai de `ezproof package guide <tópico>` (`overview`, `publish`, `sources`, `signing`, `trust-roots`, `hosts`, `catalog`, `components`).
>
> Criar, validar e usar pacote localmente é grátis. Compartilhar na empresa (`package sign` com a chave da empresa e catálogo próprio no `search`) exige licença, recurso `pacotes-da-empresa` ([guia da licença](licenca.md), ADR-0054).

## 1. Criar e completar
```bash
npx ezproof package new pacotes/padroes --name acme/padroes --repository https://github.com/acme/padroes
npx ezproof package add pacotes/padroes .claude/skills/relatorio-mensal
npx ezproof package check pacotes/padroes
```
Esperado: o `check` termina em `PRONTO`. Cada `[erro]` traz o conserto. Com chave da empresa, acrescente `--trust-root acme-chave` no `new`.

## 2. Escolher como assinar
| Caso | Manifesto (`signature`) | Projeto (`.harness/config.json`) |
|---|---|---|
| Repositório público no github.com | `identity` do workflow + `issuer` do GitHub Actions | nada (Sigstore público é o padrão) |
| Repositório privado, sem expor o nome | `{ "trustRoot": "acme-chave" }` e o CI roda `ezproof package sign .` com o segredo `EZPROOF_SIGNING_KEY` | `trustRoots` com a raiz `key` e `owners`; opcional `publicSigstore: false` |
| Sigstore da empresa (inclusive GHES) | `identity` + `issuer` do host + `trustRoot` | `trustRoots` com a raiz `sigstore` (`trusted_root.json`) |

Chave: EC P-256 ou RSA (Ed25519 não). Gere fora do repositório, guarde a privada como segredo do CI (o ideal é um KMS) e versione só a pública em `.harness/trust/`.

## 3. Publicar
Repositório próprio com o conteúdo da pasta na raiz, `git tag vX.Y.Z` e push da tag; a action `release-assinada` (gerada pelo `new`) grava `harness-package.sigstore.json` e move a tag. Passo a passo: `ezproof package guide publish`.

## 4. Instalar nos projetos
Libere a origem em `allowedSources` (URL exata) e rode `ezproof add <url> --range "^X.Y.0"`, `ezproof plan` e `ezproof apply`. Com `minTrust: "verified"`, só entra pacote com assinatura conferida.

### Aprovação pelo painel do hub (plano Empresa)
Quem tem o hub da empresa pode exigir que só entre pacote aprovado no painel (aba **Pacotes**; decisão do ADR-0065 do repositório `ezproof-empresa`).
1. O autor publica a tag e roda `ezproof package submit <pasta>` (ou `ezproof package submit <login/pacote>@<versão>` para um pacote já instalado no projeto, como os oficiais e de norma): o envio leva o commit e o hash do que está **na tag** (o mesmo que o `apply` baixa), o `scan` e as permissões declaradas pelos componentes. Precisa de `.harness/audit-hub.json` com destino `server` e de login (`ezproof login`) ou `EZPROOF_HUB_TOKEN` com papel `ship`. `--dry-run` mostra o que iria. Quando já existe versão aprovada, o envio compara com ela e informa regras novas, regras afrouxadas e permissões novas ([ADR-0069](../adr/0069-ficha-automatica-sem-hub-e-avisos-de-pacote-antes-do-apply.md)).
2. Um gestor ou administrador, com login de pessoa no painel, aprova ou recusa.
3. Para exigir, a empresa põe `"packageApproval": "required"` em `.harness/audit-hub.json` (arquivo versionado, que já exige review de aprovador). Daí `ezproof apply`, `update`, `install`, `setup`, `rollback` e o hook de início de sessão só gravam pacote de repositório aprovado com o **mesmo hash e o mesmo commit**. Recusado, não enviado, conteúdo diferente, hub fora do ar, resposta fora do formato, login sem papel `ship`, pacote de empresa (`@ezproof/empresa`) ausente ou antigo: nada é gravado. Com `--dry-run` a recusa vira aviso, e o `ezproof plan` avisa antes (não enviado, na fila, recusado), sem falhar. Pacote inalterado em disco não é consultado; pacote `local:` passa pela revisão do próprio PR.
Sem `packageApproval` no arquivo (plano gratuito, hub sem a exigência, hub git/S3) nada muda e o pacote de empresa nem é carregado. O `--approve` do ADR-0060 continua valendo para as aprovações próprias de permissão.
Limites: a barreira é a máquina do dev (e a guarda impede a IA de mexer em `node_modules/@ezproof` e no `audit-hub.json`); quem escreve no disco do hub controla a lista; o token do hub vai para a URL declarada no `audit-hub.json`, por isso mudar esse arquivo exige review.

## 5. GitHub Enterprise e espelho interno
Declare o host em `trustedHosts` (`ghes` ou `mirror` com `mirrorOf`). No espelho, o manifesto e a assinatura continuam os do original. No job de servidor do GHES, `GITHUB_API_URL` só vale se o host `ghes` está na configuração da branch base.

## 6. Catálogo da empresa
Repositório com `catalogo.json` e o bundle, assinado como um pacote. Nos projetos: `catalog` com `repositoryId` e `workflow` (Sigstore público) ou com `trustRoot` (chave). Depois, `ezproof search <termo>`.

## 7. Relatório de evidência assinado
`EZPROOF_SIGNING_KEY=... ezproof evidence --sign` grava `manifest.sigstore.json`; o auditor confere com `ezproof evidence verify <pasta> --key empresa.pub`.

## Gotchas
- Acrescentar origem, host ou raiz, religar o Sigstore público ou mudar o catálogo exige review de aprovador no PR (`validate --server`).
- No `workflow.json`, só afrouxar exige review; endurecer passa.
- Trocar a raiz de um pacote já instalado é trocar de assinante: `remove` e depois `add`.
