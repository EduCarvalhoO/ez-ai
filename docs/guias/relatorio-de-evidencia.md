# Relatório de evidência, pacotes por norma e vários repositórios

> Status: Estável · Atualizado: 2026-12-23 · Relacionados: [ADR-0047](../adr/0047-evidencia-conformidade-e-workspace.md), [ADR-0068](../adr/0068-ficha-de-mudanca-no-relatorio-do-auditor.md), [matriz pública](../matriz-publica.md), [criar pacotes](criar-pacotes.md), [spec de auditoria](../specs/auditoria-e-evidencias.md), [auditoria central da empresa](auditoria-central.md)
>
> Gerar e conferir o relatório simples é grátis. Assinar (`--sign`) e conferir evidência da empresa (vários repositórios) usam o pacote `@ezproof/empresa`, que exige licença ([guia](licenca.md), ADR-0054). Os pacotes de norma também.

## Objetivo
Mostrar como gerar e conferir o anexo para auditor, instalar os pacotes de policy por norma, ler o lockfile do APM e trabalhar com escopos que cruzam repositórios.

## 1. Gerar o relatório de evidência
Na pasta do projeto, no terminal:
1. `ezproof evidence --from 2026-10-01 --to 2026-12-31` (o período é opcional; sem ele vale o log inteiro).
2. Esperado: "Relatório de evidência gravado em `.harness/evidence/<instante>/`" e uma linha `Hash do manifesto: sha256:...`. Guarde esse hash (ou assine-o à parte).

A pasta tem `evidence-report.md` (leitura humana), `evidence-report.json` (máquina), `audit-excerpt.jsonl` (trecho do log) e `manifest.json` (SHA-256 de cada arquivo). Nada é sobrescrito; use `--output <pasta>` para escolher o destino e `--dry-run` para só ver.

O relatório lista: pacotes instalados (versão, commit, hash, assinante), aprovações e gates (com a contagem de decisões de pessoa em G1/G3 e um aviso quando são zero; `requested` é só o pedido, não aprovação), policy em vigor, bloqueios e pedidos de aprovação (de pacote, `policy-deny` e `policy-require-approval`, e de comando da IA barrado na hora pelo hook ou pelo MCP, `tool-deny` e `tool-require-approval`; os de comando aparecem na lista mas não contam para o mapa de controles), verificações e dependências do APM. A seção final diz, por controle de ISO 27001, SOC 2 e OWASP, se há evidência no período.

> **Aviso importante:** o mapa de controles é um **rascunho não revisado por auditor**. A evidência "apoia" o controle; não prova nem garante conformidade com norma nenhuma. Revise o mapeamento com um auditor antes de apresentá-lo a cliente. Ausência de bloqueios no período não prova que o controle atuou.

## 2. Conferir offline (o auditor faz isso)
Em qualquer máquina com o EZProof, fora do projeto:
1. `ezproof evidence verify <pasta-da-evidência>`
2. Esperado: "Evidência confere: N arquivo(s) com hash correto e corrente do log fechada". Se algo mudou: "Evidência NÃO confere" e a lista do que falhou.

Limite honesto: quem refizer o log e o manifesto inteiros passa na conferência. Por isso o hash do manifesto deve ser guardado fora da pasta (ou assinado) quando o relatório é entregue, e o auditor confere com `ezproof evidence verify <pasta> --expect sha256:<hash>`. Sem `--expect`, o comando só prova que a pasta é coerente por dentro. A pasta de evidência tem 4 arquivos; mais de 20 é recusado.

## 3. Pacotes de policy por norma
Ficam em `packs/` do repositório do EZProof: `policy-owasp-agentic`, `policy-iso27001`, `policy-soc2`, `policy-lgpd` e `policy-bacen`. Cada regra leva o controle no id (`ast03-…`, `iso27001-a-8-7-…`, `soc2-cc6-8-…`, `lgpd-art-46-…`, `bacen-art-3-p2-ix-…`). Para usar: publique a pasta num repositório de pacote do GitHub (veja [criar pacotes](criar-pacotes.md)), rode `ezproof add <url>` e `ezproof apply`; para valer em toda a organização, aponte `organizationPolicy` da configuração para o pacote. Só restringem (ADR-0020). O README de cada pacote diz o que cobre e o que fica com o núcleo.

## 4. Lockfile do APM
Se existir `apm.lock.yaml` na raiz do projeto, o `ezproof evidence` o lê (somente leitura, sem executar nada) e lista as dependências declaradas, as transitivas e as sem hash de conteúdo. Arquivo inválido vira aviso no relatório, não falha o comando.

## 5. Vários repositórios
Numa pasta que enxergue os repositórios (pode ser um deles ou uma pasta pai):
1. `ezproof workspace init loja`
2. `ezproof workspace add api ../api --role backend --description "API REST"` e `ezproof workspace add mobile ../mobile --role mobile`
3. `ezproof workspace status` (pacotes e saúde do log de cada um), `workspace validate` (valida todos), `workspace context` (texto para o agente saber quais repositórios o escopo toca) e `workspace evidence` (gera a evidência de cada repositório).

Cada repositório precisa de `ezproof init` próprio; policy, lockfile e auditoria continuam por repositório. Caminhos são relativos à pasta do workspace.

## 6. Matriz pública
`ezproof matrix` imprime a matriz do que cada ambiente bloqueia; o arquivo versionado é [matriz-publica.md](../matriz-publica.md), gerado por `npm run matrix` e conferido por teste. Refaça a cada release.

## 7. Ficha de mudança
> Decisão: [ADR-0068](../adr/0068-ficha-de-mudanca-no-relatorio-do-auditor.md). O mapeamento ISO 27001 A.8.32 e SOC 2 CC8.1 continua **rascunho não revisado por auditor**.

A ficha responde "mostre a mudança X do começo ao fim": o commit exato, os arquivos e as linhas, o que o plano prometia, os achados fora do combinado, os testes e revisões do mesmo commit, quem aprovou e se o código mudou depois. Ela nunca leva código, diff nem mensagem de commit.

**Gravar.** No terminal, com o commit feito: `ezproof workflow analyze <item> --record [--base <ref>] [--pr <link-do-pr>] [--board-items <arquivo.json>]`. Em projeto com hub, ou com `changeRecord: auto` na configuração (o `init` liga em projeto novo; [ADR-0069](../adr/0069-ficha-automatica-sem-hub-e-avisos-de-pacote-antes-do-apply.md)), o G3 de pessoa grava a ficha sozinho (e G2/G3 guardam o commit). Em projeto antigo, ligue a chave só quando todo o time estiver numa versão mais nova que a 0.1.0-beta.2 (a beta.2 recusa a configuração com essa chave). Mudança não commitada não entra: o aviso diz quantos arquivos ficaram de fora.

**Itens do Jira ou Azure DevOps.** O ezproof não acessa o board (a credencial é sua, [ADR-0064](../adr/0064-conectores-de-board.md)). Peça ao agente (pelo conector de board já configurado) ou copie à mão os itens da demanda para um JSON, por exemplo `.tmp/itens.json`, e passe em `--board-items`:
```json
{ "items": [ { "id": "PAY-7", "board": "jira", "url": "https://empresa.atlassian.net/browse/PAY-7", "kind": "Story",
  "title": "Exportar CSV", "status": "Done", "summary": "uma frase",
  "history": [ { "status": "In Progress", "at": "2026-11-02T10:00:00Z" } ], "capturedAt": "2026-11-12T10:00:00Z" } ] }
```
Só ficam esses campos (até 20 itens); descrição completa e comentários são descartados e texto com cara de segredo é recusado. O relatório mostra "cópia do momento da captura" e, sem item, "sem item vinculado".

**Gerar.** `ezproof evidence --from 2026-10-01 --to 2026-12-31 [--redact-paths] [--reconcile [--main origin/main]]`. A seção "Mudanças" abre com o resumo (total, tudo ligado, fora do plano, alteradas depois da aprovação, sem aprovação, sem revisor diferente do autor, sem item de board) e traz uma ficha por mudança. `--redact-paths` troca cada caminho por hash no relatório e no trecho do log (`evidence verify` continua fechando a corrente e recusa relatório que diz ter ocultado mas não ocultou). `--reconcile` lista os commits da branch principal no período que não estão em nenhuma ficha; rode também no CI (precisa de histórico completo, `fetch-depth: 0`).

**O que o relatório NÃO prova.**
- Autor e aprovador são **autodeclarados** (identidade Git local): "revisor diferente do autor" compara o nome e a chave do e-mail do autor (o e-mail em si não entra no log) com o ator da aprovação; sem como comparar (lista de commits parcial, ficha sem a chave), o campo vale `null` e conta como "não comprovado".
- `keySigned: true` quer dizer **assinatura de chave externa presente no evento, não conferida aqui**; a conferência é do pacote empresa.
- A seção "Mudanças" usa **só os eventos do período** (é o que o trecho do log entregue ao auditor contém e o que `evidence verify` refaz): aprovação, teste ou ficha fora do período não contam. A conta é por corrente (log de uma máquina); a junção de várias máquinas é a função `juntarCorrentes` (abaixo).
- Após **reaprovar um item já concluído** o motor recusa novas etapas: refazer a aprovação em outro commit é abrir um item novo.
- O log é local: quem controla a máquina pode refazê-lo inteiro. Guarde o hash do manifesto fora, ou assine (`--sign`), e confira no CI.
- Mudança feita **fora do fluxo do ezproof** só aparece na conciliação; squash e rebase mudam o hash (cobertura por número do PR ou árvore; sem isso aparece como órfão para conferir à mão).
- "Aprovada em X, hoje está em Y" só enxerga fichas registradas.
- Itens do board são cópia de um momento; o PR é o link informado, não conferido; a verificação só liga ao commit se quem a gravou informou `commit`.
- Caminho oculto é SHA-256 do nome: adivinhável para nomes comuns (ocultação de leitura casual, não sigilo forte).

**Formato JSON (estável, só acrescenta).** `evidence-report.json` ganha `changes` (e `reconciliation` com `--reconcile`); `reportVersion` continua 0. Exemplo (fictício, abreviado):
```json
{ "changes": {
  "summary": { "total": 1, "fullyLinked": 0, "withFindingsOutsidePlan": 1, "changedAfterApproval": 1,
               "superseded": 0, "withoutDistinctReviewer": 0, "distinctReviewerNotComparable": 0, "withoutBoardItem": 0,
               "withoutApproval": 0, "approvedCommitNotRecorded": 0, "withoutSpec": 0 },
  "redactedPaths": false,
  "items": [ {
    "seq": 312, "at": "2026-11-12T15:50:00.000Z", "recordedBy": "human:Marina Souza", "item": "pagamentos-csv", "trigger": "g3",
    "baseRef": "origin/develop", "baseCommit": "a1b2…", "headCommit": "9f3c2ab…", "headTree": "7e1d…", "dirtyFiles": 0,
    "commits": { "total": 3, "items": [ { "hash": "3d1e0a7…", "author": "Carlos Lima", "authorKey": "sha256:…", "at": "2026-11-10T13:00:00.000Z" } ] },
    "files": { "total": 3, "added": 204, "deleted": 1, "digest": "sha256:…",
      "items": [ { "path": "src/relatorios/csv.ts", "status": "A", "added": 148, "deleted": 0, "blob": "5d2e…", "inPlan": true },
                 { "path": "src/pagamentos/conciliacao.ts", "status": "M", "added": 5, "deleted": 1, "blob": "8a0c…", "inPlan": false } ] },
    "planned": [ "src/relatorios/csv.ts", "test/relatorios/csv.test.ts" ],
    "findings": [ { "rule": "arquivo-fora-do-plano", "severity": "aviso", "paths": [ "src/pagamentos/conciliacao.ts" ] } ],
    "spec": { "spec": "sha256:a41f…", "plan": "sha256:…", "tasks": "sha256:…", "criteria": 4 },   // ausente em item sem spec
    "omitted": { "files": 12 },   // só quando a linha do log passou do limite: o que foi cortado
    "superseded": false,
    "pr": { "url": "https://github.com/exemplo/pagamentos-api/pull/142", "number": 142 },
    "approval": { "seq": 311, "headCommit": "9f3c2ab…" },
    "boardItems": [ { "id": "PAY-7", "board": "jira", "status": "Done", "history": [ { "status": "In Progress", "at": "2026-11-02T10:00:00.000Z" } ], "capturedAt": "2026-11-12T10:00:00.000Z" } ],
    "links": { "verifications": [ { "seq": 310, "name": "testes", "result": "verified", "level": "external-validator", "ciRun": "8841" } ], "reviews": [ { "seq": 309, "name": "G2", "actor": "human:Rafael Pires" } ] },
    "state": { "approval": { "status": "approved", "seq": 311, "actor": "human:Marina Souza", "channel": "webauthn", "keySigned": true, "commit": "9f3c2ab…" },
      "changedAfterApproval": { "currentCommit": "e44d1c0…", "laterSeq": 340, "commits": 1, "files": [ { "path": "src/relatorios/csv.ts", "status": "M", "added": 152, "deleted": 0 } ] },
      "distinctReviewer": true, "authors": [ "Carlos Lima" ], "outsidePlan": 1, "boardItems": 1, "fullyLinked": false } } ],
  "approvalsWithoutChange": [ { "item": "…", "at": "…", "actor": "…", "reason": "…" } ], "notice": "…" },
  "reconciliation": { "ref": "origin/main", "refCommit": "…", "population": 40, "covered": 39, "coveredStrong": 38, "coveredWeak": 1, "coveredWithoutApproval": 2,
    "orphans": [ { "hash": "…", "author": "…", "at": "…", "committedAt": "…" } ],
    "coveredBy": [ { "hash": "…", "item": "…", "changeSeq": 312, "via": "commit", "approved": true } ] } }
```

**O que mudou no JSON em relação à primeira versão do PR (a seção ainda não foi publicada).**
- `changes.summary`: novos `superseded`, `distinctReviewerNotComparable`, `approvedCommitNotRecorded`, `withoutSpec`. `fullyLinked` agora exige teste (último de cada nome) e G2 com resultado `verified`, sem arquivo fora do commit e sem alteração depois.
- `changes.beforeChangeRecord` virou `changes.approvalsWithoutChange` (cada linha com `reason`).
- `changes.items[]`: `superseded`, `omitted?`; `spec` passou a ser opcional (item sem spec); `commits.items[].authorKey?`; `state.distinctReviewer` pode ser `null`; `state.approval.status` ganhou `approved-commit-not-recorded`; `state.approval.chain?` só na junção de correntes; `state.outsidePlan` conta arquivos distintos; `state.changedAfterApproval.files[].status` pode ser `revertido`.
- `reconciliation`: novos `refCommit`, `coveredStrong`, `coveredWeak`, `coveredWithoutApproval`, `orphans[].committedAt`, `coveredBy[].approved`; `via` agora também diz `merge`/`tree`/`pr` (os dois últimos são cobertura fraca). O período usa a data do **committer**.

**Várias máquinas (hub).** A ficha de uma máquina só vê os eventos do próprio log. Para o caso "o dev grava a ficha e outra pessoa aprova em outra máquina", o núcleo exporta `juntarCorrentes(correntes, ocultar)` (exportada em `src/core/index.ts`): recebe `{ chain, eventos }[]` de **um** repositório (o hub identifica o repositório pelo nome cadastrado nele, não pelo remoto do Git) e devolve as fichas com `state.approval` resolvido por **item + commit exato** (`headCommit` do G3 igual ao da ficha, sem tolerância), `state.approval.chain` com a corrente do G3, ligações (`links`) com `chain` e o alerta "alterada depois da aprovação" olhando as fichas posteriores de qualquer corrente. Limites, por desenho: dois cadastros do mesmo repositório no hub não se juntam; após squash ou rebase o hash muda e a ficha precisa ser regravada com o commit novo; ordem entre correntes é por `at` (relógio de cada máquina, autodeclarado).
