# Relatório de evidência, pacotes por norma e vários repositórios

> Status: Estável · Atualizado: 2026-12-20 · Relacionados: [ADR-0047](../adr/0047-evidencia-conformidade-e-workspace.md), [matriz pública](../matriz-publica.md), [criar pacotes](criar-pacotes.md), [spec de auditoria](../specs/auditoria-e-evidencias.md), [auditoria central da empresa](auditoria-central.md)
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
Ficam em `packs/` do repositório do EZProof: `policy-owasp-agentic`, `policy-iso27001` e `policy-soc2`. Cada regra leva o controle no id (`ast03-…`, `iso27001-a-8-7-…`, `soc2-cc6-8-…`). Para usar: publique a pasta num repositório de pacote do GitHub (veja [criar pacotes](criar-pacotes.md)), rode `ezproof add <url>` e `ezproof apply`; para valer em toda a organização, aponte `organizationPolicy` da configuração para o pacote. Só restringem (ADR-0020). O README de cada pacote diz o que cobre e o que fica com o núcleo.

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
