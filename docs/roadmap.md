# Roadmap até a v1.0

> Status: Aceito (revisável a cada fase) · Atualizado: 2026-11-05 · Relacionados: [contexto](contexto.md), [ADRs](adr/README.md)

## Premissas

- **Capacidade:** 1 pessoa + agentes de IA. **Horizonte:** ~26 semanas (início 19/10/2026, v1.0 alvo em meados de abril/2027), com 2 semanas de folga no fim do ano.
- Decisões-base: [ADR-0001](adr/0001-alvos-iniciais-claude-code-e-copilot.md) a [ADR-0007](adr/0007-suporte-multiplataforma.md).
- Uma fase só termina quando **todos** os critérios de saída estão verificados por evidência (teste, CI, trace), não por declaração ([contexto §7.9](contexto.md#79-evidências-em-vez-de-alegações)).
- Escopo cortável está marcado com *(corte)*: é o primeiro a sair se houver atraso.

## Visão geral

```mermaid
gantt
  dateFormat YYYY-MM-DD
  axisFormat %d/%m
  section Base
  F0 Fundação                 :f0, 2026-10-19, 2w
  F1 Contratos e ameaças      :f1, after f0, 3w
  F2 Núcleo da CLI            :f2, after f1, 4w
  Folga (festas)              :crit, buf, after f2, 2w
  section Integração
  F3 Adapters                 :f3, after buf, 3w
  F4 Governança e evidências  :f4, after f3, 3w
  F5 Observabilidade e evals  :f5, after f4, 2w
  section Valor e entrega
  F6 Workflow MVP             :f6, after f5, 3w
  F7 Supply chain e identidade:f7, after f6, 2w
  F8 Beta e release v1.0      :f8, after f7, 2w
```

| Marco | Fim de | Significado |
|---|---|---|
| **M1 — Contratos estáveis** | F1 | Schemas v0 e modelo de ameaças revisados |
| **M2 — Alpha interno** | F3 | CLI instala um pacote real nos dois ambientes |
| **M3 — MVP comprovado** | F6 | Workflow com gates rodando, com métricas no Langfuse |
| **M4 — v1.0 distribuída** | F8 | Publicado no npm com provenance, docs e garantias de compatibilidade |

**Situação em 2026-11-05** (Sprints 01 a 15 entregues; as pendências do Eduardo são testes manuais que fecham os marcos):

| Fase | Situação | Falta para fechar |
|---|---|---|
| F0 a F2 | Entregues | - |
| F3 Adapters | Código entregue (Sprint 04) | **M2:** spike do Copilot ([guia](arquitetura/spike-enforcement-copilot.md), ~30 min) e instalação real nos dois ambientes |
| F4 Governança | Entregue (Sprints 05 a 07) | Aplicar `docs/modelos/ruleset.json` em Settings > Rules; hooks/MCP do Copilot depois do spike |
| F5 Observabilidade | Entregue (Sprints 08 e 09) | Rodar o [runbook do Langfuse](guias/runbook-langfuse.md) uma vez |
| F6 Workflow MVP | Código entregue (Sprints 10 a 13) | **M3:** executar as 3 tarefas do benchmark nos dois ambientes |
| F7 Supply chain | Código entregue (Sprints 13 e 14) | **Primeira assinatura real:** publicar um pacote de teste assinado e instalar com `minTrust: "verificado"` ([runbook](guias/runbook-assinatura.md)); copiar o workflow de release para `.github/` quando autorizar |
| F8 Beta e release | Preparação entregue (Sprint 15): política de versionamento, docs de usuário, nome **EZProof**, modelo de release. Sprint 16: validação e simulação de uso ([relatório](arquitetura/validacao-e-simulacao-sprint-16.md)), `--help` e mensagens corrigidos. Sprint 17: saída enxuta de `plan`/`apply` (`--details`), `export` desligado sai com 0, `cost` com "indisponível", E2 opcional de verdade, pacote `workflow-feature` 0.4.0 pronto para publicar em repositório próprio, [roteiro de prova manual](guias/prova-manual-claude-code-e-copilot.md). Sprint 18: `ezproof scan` (varredura de conteúdo dos pacotes, avisa ou bloqueia por configuração), adapter `agents-md` (blocos delimitados) e `ezproof import` ([ADR-0038](adr/0038-scan-de-conteudo-agents-md-e-import.md)). Sprint 19: `ezproof quality` (checklist de agentes, skills e scripts com metas numéricas), pacote `workflow-feature` 0.5.0 (agentes e skills reescritos, mais `revisao-de-pr`, `depuracao-estruturada` e `gotchas-do-projeto`), padrão de scripts (`--help`), catálogo assinado com `ezproof search`, `knowledge questions` ([ADR-0039](adr/0039-qualidade-de-componentes-evals-e-catalogo-assinado.md)). Sprint 20: dívidas do catálogo (tag vista, `minVersion`, ID imutável do repositório no certificado, bytes brutos, só `catalogo.json` lido, origem do catálogo separada das de pacote) e piso do scan na policy (categoria `content`) ([ADR-0040](adr/0040-catalogo-endurecido-piso-do-scan-e-origens-oficiais.md)). Sprint 21: log de auditoria com trava e toda gravação atômica, `ezproof audit repair`, pacote lido em UTF-8 estrito, `--approve` recusado a agente, segredo fora do índice de busca ([ADR-0041](adr/0041-log-travado-gravacao-atomica-e-reparo.md)) | [Checklist de release](guias/checklist-de-release.md): publicar o repositório `workflow-feature` e a tag `v0.4.0`, executar a [prova manual](guias/prova-manual-claude-code-e-copilot.md), marca, trusted publisher no npm, autorizar workflow, beta com 3 a 5 projetos, instalação limpa nos 3 SOs Sprint 22: interface em inglês antes da v1.0 (CLI, schemas, enums e arquivos; [ADR-0042](adr/0042-interface-em-ingles-antes-da-v1.md)) e `apply` com troca atômica da pasta. |

---

## F0 — Fundação (S1–S2)

**Objetivo:** repositório pronto para evoluir com qualidade e segurança desde o primeiro commit.

Entregas:
- Estrutura TS estrita, Node LTS; decisão monorepo vs. pacote único (ADR).
- Ferramental: lint/format, Vitest, cobertura, Conventional Commits, changesets.
- CI (GitHub Actions) em Windows, Linux e macOS (macOS suspenso em 2026-11-02 e religado na Sprint 21; [ADR-0007](adr/0007-suporte-multiplataforma.md)).
- Baseline de segurança: Renovate/Dependabot, CodeQL, secret scanning, `npm audit` no CI, branch protection, `SECURITY.md`.
- Padrão de documentação e agente `doc-writer` ([guia](guias/padrao-de-documentacao.md)).

Critérios de saída: CI verde nos 3 SOs; PR sem testes ou com cobertura abaixo do limite é bloqueado; scanners ativos.

## F1 — Contratos e modelo de ameaças (S3–S5)

**Objetivo:** responder às perguntas em aberto do [contexto §12](contexto.md#12-perguntas-em-aberto) que bloqueiam implementação.

Entregas (em `docs/specs/` e `docs/arquitetura/`):
- Mapa de módulos: núcleo × adapters × validadores × telemetria.
- Specs v0 (JSON Schema): **manifesto de pacote**, **configuração do projeto**, **lockfile**, **policy**, **registro de evidência**, **evento de auditoria**.
- Matriz de capacidades por ambiente (o que Claude Code e Copilot suportam).
- Formato e precedência de policies (núcleo > organização > projeto > pacote) — ADR.
- Modelo de ameaças (STRIDE) cobrindo pacotes maliciosos, path traversal, execução de scripts, vazamento de segredos, prompt injection via pacote.
- Modelo de permissões declaradas por componente.
- Propriedade e isolamento de pacotes ([ADR-0017](adr/0017-propriedade-de-pacotes-por-identidade-github.md)): entrada para o modelo de ameaças e para o manifesto (campos de dono, identidade esperada e permissões comparáveis entre versões).
- Spec v0 da base de conhecimento ([ADR-0021](adr/0021-rag-em-camadas-local-first-e-medido.md)): fontes declaradas por pacote e projeto, formato do chunk e do resultado com fonte, perguntas de referência. Spec v0 entregue: [base-de-conhecimento](specs/base-de-conhecimento.md).

Critérios de saída: schemas com testes de exemplos válidos/inválidos; cada ameaça alta tem controle planejado em uma fase.

## F2 — Núcleo da CLI (S6–S9)

**Objetivo:** administrar o harness em um projeto existente de forma previsível.

Entregas:
- Comandos: `init`, `add`, `remove`, `update`, `list`, `plan` (diff do que será aplicado), `apply`, `validate`, `doctor`.
- Resolução de pacotes via Git (tags semver → commit SHA), lockfile com hash de conteúdo, verificação de integridade.
- Preservação de customizações locais (overlay ou merge de 3 vias) e detecção de conflito.
- Validação de manifestos e caminhos (bloqueio de path traversal, symlinks, arquivos fora do escopo).
- **Modelo de eventos local**: toda operação gera evento de auditoria (JSONL) com ator, versão e resultado — base para F4/F5.
- `--dry-run` em todas as operações que alteram arquivos.
- Invariantes do [ADR-0018](adr/0018-invariantes-de-seguranca-da-instalacao.md): nenhum código de pacote roda na instalação; recusa de origem fora da lista permitida; diff de instruções no `plan`/`update`.
- Controles F2 do [modelo de ameaças](arquitetura/modelo-de-ameacas.md): Git sem injeção de argumento ou transporte (T3), caracteres invisíveis escapados no `plan` (T5), limites de tamanho e profundidade (D1), redação de segredos na auditoria e no lockfile (I1), MCP e hooks sem download em tempo de execução (E7).
- Base de conhecimento ([ADR-0021](adr/0021-rag-em-camadas-local-first-e-medido.md)): portas `PortaIndice` e `PortaEmbeddings`; cache em `.harness/cache/` fora do Git; spike de `node:sqlite` (FTS5) nos 3 SOs, com plano B em JS puro.

**Andamento (sprint 02, 2026-11-02):** parte 1 entregue — base segura de caminhos e porta de arquivos, auditoria JSONL local, resolução semver via Git, integridade do lockfile e `init`/`list`/`validate`/`plan`/`doctor` ([ADR-0023](adr/0023-nucleo-da-cli-parte-1-comandos-de-leitura-sobre-portas.md)). **Andamento (sprint 03, 2026-11-02):** parte 2 entregue - `add`/`remove`/`update`/`apply` com camada local de customização e recusa de sobrescrever edição à mão ([ADR-0024](adr/0024-nucleo-da-cli-parte-2-comandos-que-alteram-arquivos.md)), fuzzing de manifestos, E2E no disco em Ubuntu e Windows (macOS suspenso no CI por ora) e spike do `node:sqlite` ([resultado](arquitetura/spike-node-sqlite.md)). Fica para a F3: projeção por ambiente (`.claude/`, `.github/`) e diff de instruções.

Critérios de saída: testes E2E nos 3 SOs instalando/atualizando/removendo pacote de exemplo; `update` nunca sobrescreve customização sem aviso; fuzzing de manifestos sem falhas; testes previstos das ameaças com fase F2 no [modelo de ameaças](arquitetura/modelo-de-ameacas.md) passando.

## F3 — Adapters Claude Code e Copilot (S12–S14)

**Objetivo:** materializar o mesmo pacote nos dois ambientes ([ADR-0001](adr/0001-alvos-iniciais-claude-code-e-copilot.md)).

Entregas:
- Contrato de adapter + testes de conformidade compartilhados.
- Adapter Claude Code: agents, skills, instructions (CLAUDE.md), MCP, settings/permissões, hooks.
- Adapter Copilot: instructions, prompts, agents, MCP.
- Spike: nível de enforcement possível no Copilot (resolver a hipótese do ADR-0001).
- Pacote "starter" oficial usado como fixture.

**Andamento (sprint 04, 2026-11-02):** contrato de adapter com testes de conformidade compartilhados, adapters Claude Code e Copilot (instruções, agentes e skills em arquivos do harness, sem tocar arquivos compartilhados), diff de instruções no `plan`/`update` e avisos de capacidade não suportada ([ADR-0025](adr/0025-adapters-puros-que-projetam-o-pacote-nos-ambientes.md)). Pendente: hooks, MCP e settings de pacote (F4), o [spike do Copilot](arquitetura/spike-enforcement-copilot.md) e a instalação real validada à mão nos dois ambientes (fecham o M2).

Critérios de saída (**M2**): snapshot tests da saída de cada adapter; capacidade não suportada gera aviso explícito; instalação real validada manualmente nos dois ambientes.

## F4 — Governança e evidências (S15–S17)

**Objetivo:** regras verificadas fora do modelo ([contexto §7.1](contexto.md#71-governança-como-parte-da-arquitetura)).

Entregas:
- Motor de policies com precedência e explicação da decisão ("por que bloqueou").
- Enforcement no Claude Code via hooks (ex.: bloquear comando/arquivo, exigir aprovação).
- Enforcement complementar para qualquer ambiente: validadores em pre-commit e CI (`harness validate --ci`).
- Fluxo de aprovação de operações sensíveis com registro de quem aprovou ([ADR-0003](adr/0003-controle-de-usuarios-faseado.md)).
- Registro de evidência que distingue **solicitado / executado / verificado / falhou / ignorado**.
- Trilha de auditoria com encadeamento de hash (detecção de adulteração).

**Andamento (sprint 05, 2026-11-02):** lado local entregue - policy do núcleo, da organização, do projeto e do pacote no `plan`/`apply`/`update` com explicação "por que bloqueou", `validate --ci` e gate de evidências `confirmado` ([ADR-0026](adr/0026-policy-ligada-ao-plan-apply-e-gate-de-validate-ci.md)). Pendente: hooks, MCP e settings de pacote e o job de servidor (aprovadores, CODEOWNERS, ruleset), previstos para a sprint 06.

**Andamento (sprint 06, 2026-11-02):** hooks e MCP de pacote no Claude Code, mesclados em `.claude/settings.json` e `.mcp.json` com hook fail-closed ([ADR-0027](adr/0027-hooks-e-mcp-de-pacote-mesclados-em-arquivos-compartilhados.md)). Pendente: job de servidor (aprovadores, CODEOWNERS, ruleset, S-aud1, `--require-evidence` conferido) na sprint 07; hooks/MCP do Copilot após o spike do M2.

**Andamento (sprint 07, 2026-11-04):** job de servidor: `validate --server` compara aprovadores, policy do projeto, config e lockfile com a branch base, exige review de aprovador no SHA da head (dois para item perigoso quando há 2+ aprovadores, S-aud1) e confere os checks do CI pela API; o `plan` mostra evento, comando e diff de script dos hooks ([ADR-0028](adr/0028-job-de-servidor-aprovadores-e-evidencia-de-ci.md)). Workflow, CODEOWNERS e ruleset em `.github/` só com autorização escrita; ruleset aplicado pelo Eduardo no GitHub. Pendente: hooks/MCP do Copilot após o spike do M2.

Critérios de saída: suíte de testes de policies (casos permitidos/negados); nenhum gate ignorado aparece como aprovado; adulteração do log detectada por `doctor`.

## F5 — Observabilidade e evals (S18–S19)

**Objetivo:** quantificar resultados ([ADR-0004](adr/0004-observabilidade-langfuse-opcional.md)).

Entregas:
- Exportador OpenTelemetry → Langfuse (opt-in); traces por workflow/etapa/ferramenta, com custo, tokens e latência.
- Redação de segredos/PII antes da exportação, com testes.
- Docker Compose de referência do Langfuse + runbook.
- Datasets e evals: verificações determinísticas + LLM-as-judge com rubricas versionadas.
- Dashboards/consultas para as [métricas de sucesso](#métricas-de-sucesso), cobrindo as [visões do painel do pipeline](specs/pipeline-agentico.md#painel).
- Métricas da base de conhecimento (recall@k, MRR, acerto de citação) exportadas ao Langfuse ([ADR-0021](adr/0021-rag-em-camadas-local-first-e-medido.md)).

**Andamento (sprint 08, 2026-11-04):** parte 1 entregue: `ezproof export` envia a auditoria como spans OTLP ao Langfuse, só com `telemetry` na configuração, com redação de segredos em três barreiras e zero rede quando desligado ([ADR-0029](adr/0029-exportacao-opt-in-de-auditoria-como-spans-otlp.md)); `nomeProjetado` deixa de colidir. **Andamento (sprint 09, 2026-11-04):** parte 2 entregue: Docker Compose e [runbook](guias/runbook-langfuse.md) do Langfuse, comando `cost` (tokens e custo por agente), funções de métricas da base de conhecimento (recall@k, MRR, citação) e correções da revisão de segurança Opus da Sprint 08 ([ADR-0030](adr/0030-langfuse-self-host-consumo-por-agente-e-metricas-da-base.md)). Pendente: datasets e evals (após o workflow da F6), ligar as métricas ao índice C1 e gravar `usage` pelo workflow.

Critérios de saída: trace completo de uma execução visível no Langfuse local; teste garante que segredos de fixture nunca chegam ao exportador; telemetria desligada = zero chamadas de rede.

## F6 — Workflow MVP: feature com gates (S20–S22)

**Objetivo:** provar valor real ponta a ponta ([ADR-0006](adr/0006-workflow-mvp-feature-com-gates.md)).

Entregas:
- Workflow `spec → plano → implementação → testes → review` como pacote oficial, conforme a [spec do pipeline](specs/pipeline-agentico.md) ([ADR-0011](adr/0011-pipeline-agentico-com-laco-de-revisao-humana.md)).
- Spec da etapa E0 (base de conhecimento do projeto) já na [spec do pipeline](specs/pipeline-agentico.md#e0-base-do-projeto); o agente vem em ficha seguinte, fase `Em aberto`.
- Gates por etapa: spec com critérios de aceite; plano revisado; testes passando + cobertura; review com checklist de policies.
- Aprovação humana configurável entre etapas.
- **Benchmark interno:** conjunto de 10–20 tarefas reais (golden tasks) executadas com e sem harness para comparação.
- Base de conhecimento ([ADR-0021](adr/0021-rag-em-camadas-local-first-e-medido.md)): C0 (mapa de docs e de código por AST, mantido pelo agente da E0) e C1 (BM25 local com chunks por AST e por título); servidor MCP `buscar`/`abrir`/`mapa`; skill com a regra de uso; 30 perguntas de referência sobre o próprio harness. *(corte)* C1 volta para só C0.

**Andamento (sprint 10, 2026-11-04):** parte 1 entregue: motor puro de etapas e gates com limites de revisão e escala ao humano, estado refeito pelo log de auditoria, comando `workflow` (`status` e `step`) que grava o `usage` por etapa e pacote oficial `packages/workflow-feature` ([ADR-0031](adr/0031-motor-de-workflow-com-estado-no-log-e-pacote-oficial.md)). Pendente da parte 1 (resolvido na parte 2): agentes do pacote, benchmark, base de conhecimento C0/C1 e datasets/evals.
  
  **Andamento (sprint 11, 2026-11-04):** parte 2 entregue: comando `knowledge` (mapa C0 e índice C1 com `node:sqlite`; recall@5 0,77 na C0 e 0,90 na C0+C1 nas 30 perguntas de referência), quatro agentes no pacote `workflow-feature` 0.2.0, comando `benchmark` (golden tasks pontuadas pelo log) e datasets no formato Langfuse com `--export` ([ADR-0032](adr/0032-base-de-conhecimento-c0-c1-agentes-do-pacote-e-benchmark.md)). Pendente para fechar o M3: executar o benchmark nos dois ambientes com resultados no Langfuse (runbook e spike M2 do Eduardo), servidor MCP da base e fontes por manifesto.

**Andamento (sprint 12, 2026-11-04):** disjuntor contra laço infinito (ligado por padrão), orçamento opcional de tokens e minutos, saídas exigidas por etapa (`--document`, `--evidence`), verificador `workflow docs` e `workflow resume` ([ADR-0033](adr/0033-protecao-contra-laco-orcamento-saidas-por-etapa-e-retomada.md)).

**Andamento (sprint 13, 2026-11-04):** servidor MCP da base (`knowledge serve`: `buscar`, `abrir`, `mapa`), fontes do projeto em `.harness/knowledge.json` e o pacote `workflow-feature` 0.3.0 passa a citar as flags de saídas, proteção e retomada ([ADR-0034](adr/0034-servidor-mcp-da-base-fontes-do-projeto-e-niveis-de-confianca.md)). Pendente: fontes declaradas por pacote (depois da assinatura) e, para fechar o M3, o benchmark nos dois ambientes com resultados no Langfuse (com o Eduardo).

Critérios de saída (**M3**): benchmark executado nos dois ambientes com resultados no Langfuse; relatório comparativo de qualidade, custo e conformidade; recall@5 da base de conhecimento (C0 + C1) ≥ C0 sozinha nas perguntas de referência do harness.

## F7 — Supply chain e identidade (S23–S24)

**Objetivo:** confiar no que se instala e saber quem fez o quê.

Entregas:
- Assinatura e verificação de pacotes (Sigstore) e níveis de confiança (oficial, verificado, comunidade, local).
- Identidade do dono gravada no lockfile e troca de dono bloqueada até aprovação ([ADR-0017](adr/0017-propriedade-de-pacotes-por-identidade-github.md)).
- Permissões declaradas exibidas e aprovadas na instalação; execução de scripts de terceiros desabilitada por padrão.
- Identidade via Git e papéis em arquivo versionado ([ADR-0003](adr/0003-controle-de-usuarios-faseado.md)).
- SBOM e provenance (SLSA) do próprio harness.
- *(corte)* Sandbox de execução para scripts de pacotes.
- Rever a lista de origens permitidas diante da assinatura e dos níveis de confiança ([ADR-0018](adr/0018-invariantes-de-seguranca-da-instalacao.md)).

**Andamento (sprint 13, 2026-11-04):** parte 1 entregue: nível de confiança derivado da origem (`local`, `community`, `verified`, `official`), mostrado no `list` e exigível por `minTrust` na configuração ([ADR-0034](adr/0034-servidor-mcp-da-base-fontes-do-projeto-e-niveis-de-confianca.md)). Troca de dono bloqueada até aprovação já vinha da F2/F4 ([ADR-0017](adr/0017-propriedade-de-pacotes-por-identidade-github.md)). Pendente: assinatura e verificação Sigstore (única forma de chegar a `verified`), lista de origens oficiais, identidade via Git e papéis, SBOM e provenance do harness.

**Andamento (sprint 14, 2026-11-05):** parte 2 entregue ([ADR-0035](adr/0035-assinatura-sigstore-papeis-sbom-e-confianca-verificada.md)): verificação de assinatura Sigstore (offline, raiz fixada), `verified` e `official` só com assinatura conferida, assinante gravado no lockfile e troca de assinante bloqueada, papéis em `.harness/roles.json` somados aos `approvers` do job de servidor, `hash-package`, SBOM CycloneDX (`npm run sbom`) e modelo de workflow de release com provenance SLSA. Corrigido: `add`/`remove` apagavam `minTrust` e `telemetry`. Pendente: primeira assinatura real de ponta a ponta, lista de origens oficiais (aguarda o repositório do pacote starter) e o sandbox de scripts (corte).

Critérios de saída: pacote não assinado/adulterado é rejeitado conforme política; testes cobrindo as ameaças altas do modelo da F1.

## F8 — Beta e release v1.0 (S25–S26)

**Objetivo:** distribuir com garantias.

Entregas:
- Decisões de **licença** e **nome** (ADRs) — bloqueiam o release.
- Beta fechado com 3–5 projetos reais; correções.
- Política de compatibilidade e versionamento (semver dos schemas e da CLI), guia de migração.
- Docs de usuário: quickstart, criação de pacotes, contribuição, segurança.
- Pipeline de release: npm com provenance e publicação por OIDC (trusted publishing, sem token guardado; ameaça E6), changelog automático, binários *(corte)*.

Critérios de saída (**M4**): instalação limpa via `npx` nos 3 SOs; zero vulnerabilidades altas abertas; checklist de release com evidências anexadas.

---

## Transversais (todas as fases)

### Estratégia de qualidade

| Camada | O que cobre | Ferramenta |
|---|---|---|
| Unitário | Núcleo, resolução, policies | Vitest |
| Contrato | Schemas e contrato de adapter | JSON Schema + fixtures |
| Snapshot | Saída gerada por adapter | Vitest snapshots |
| E2E | CLI em diretórios temporários, 3 SOs | CI matrix |
| Segurança | Fuzzing de manifestos, path traversal, redação | Testes dedicados + CodeQL |
| Evals | Qualidade das saídas de agentes/workflows | Langfuse datasets |

Meta inicial de cobertura do núcleo: ≥ 80% de linhas, 100% em policies e verificação de integridade.

### Execução por agentes
Cada entrega passa pelo [time de agentes](guias/time-de-agentes.md) e seus gates ([ADR-0009](adr/0009-time-de-agentes-para-executar-o-roadmap.md)); a escolha de agentes por fase está no [guia §3](guias/time-de-agentes.md#3-escolha-por-fase).

### Documentação
Cada fase entrega seus ADRs/specs via agente `doc-writer`; o [contexto](contexto.md) é atualizado quando princípios ou escopo mudam.

## Métricas de sucesso

| Dimensão | Métrica | Fonte |
|---|---|---|
| Qualidade | Taxa de gates aprovados na 1ª tentativa; score de evals; retrabalho (iterações por etapa); defeitos encontrados após o review | Evidências + Langfuse |
| Custo/eficiência | Tokens e custo por workflow/etapa; latência; nº de iterações | Langfuse |
| Conformidade | Violações bloqueadas; aprovações humanas; % de etapas com validador; gates ignorados (deve ser 0 reportado como aprovado) | Auditoria local |
| Adoção | Pacotes instalados/atualizados; uso por componente (local, opt-in) | Eventos locais |

As metas numéricas são definidas após a primeira linha de base no benchmark da F6.

## Riscos

| Risco | Impacto | Mitigação |
|---|---|---|
| Escopo grande para 1 pessoa em 6 meses | Atraso da v1.0 | Itens *(corte)*; folga de 2 semanas; reduzir workflow MVP (ADR-0006) |
| Copilot com enforcement limitado | Governança desigual | Validadores externos (pre-commit/CI); matriz de capacidades transparente |
| Mudanças frequentes nas APIs dos ambientes | Retrabalho nos adapters | Testes de conformidade; adapters isolados do núcleo |
| Supply chain npm | Comprometimento do harness | Baseline F0, provenance, SBOM, dependências mínimas |
| Vazamento de dados via telemetria | Perda de confiança | Opt-in, redação testada, self-hosted |
| Nome colidindo com marca existente | Retrabalho na distribuição | Decisão de naming antes da F8 |
| Base de conhecimento crescer para banco vetorial e camadas caras | Atraso da F6 e custo | Camadas ligadas só por ganho medido; C2/C3 fora do caminho crítico; C1 é *(corte)* ([ADR-0021](adr/0021-rag-em-camadas-local-first-e-medido.md)) |

## Pós-v1.0 (condicionado a evidências)

- Servidor opcional: contas, organizações, RBAC, SSO ([ADR-0003](adr/0003-controle-de-usuarios-faseado.md)).
- Registry/catálogo de pacotes com revisão comunitária ([ADR-0005](adr/0005-distribuicao-git-lockfile.md)).
- Novos adapters (Cursor, outros).
- Base de conhecimento C2 (embeddings locais com fusão RRF) e C3 (reranker e contexto por LLM com a chave do usuário), padrão só com ganho medido; índice compartilhado entre repositórios com o servidor opcional ([ADR-0021](adr/0021-rag-em-camadas-local-first-e-medido.md)).
- Orquestração/runtime próprio de workflows ([contexto §5](contexto.md#5-direção-conceitual)).
- Interface web e dashboards de governança cross-repo.

## Evolução pós-feedback (decisões do Eduardo em 2026-12-19)

> Status: **Proposta aguardando G1** (portão de decisão do Eduardo; nada é implementado antes). Fonte das escolhas: [roadmap interativo](https://claude.ai/artifact/6xjEaaoW9C5LSggFUu4Mdo) (caminho A em todos os itens, exceto t5 = B, manter o workflow sequencial).

### Item escolhido: linguagem natural na IDE (opção 1)

Uso por texto comum dentro do Claude Code e do Copilot ("execute a tarefa X") com o mesmo fluxo e os mesmos gates da CLI. **Opção 1 escolhida:** skills de intenção (reconhecem o pedido e escolhem o comando) mais ferramentas MCP (protocolo que liga ferramentas ao agente) que chamam exatamente os comandos da CLI. Regras: o MCP só reaproveita o código dos comandos (nenhuma lógica nova de gate), aprovação continua humana (`--approve` recusado a agente, [ADR-0041](adr/0041-log-travado-gravacao-atomica-e-reparo.md)), tudo vai para o log de auditoria, e a CLI segue como caminho de referência e de CI. Detalhes de contrato ficam para o ADR da Sprint 23.

### Proposta de escopo: Sprint 23 (uma sprint grande, em sequência)

Decisão do Eduardo (2026-12-19, G1 dispensado): implementar em sequência usando o próprio EZProof (workflow com gates e consumo registrado) e **rodar o benchmark A/B no fim da sprint**. Os números do desenvolvimento medem o custo de usar a ferramenta, não o ganho (falta o grupo de comparação). Pontos de melhoria achados no uso entram na sprint (lista em "Achados do uso").

1. **Linguagem natural na IDE:** skills de intenção + ferramentas MCP sobre os comandos existentes (`workflow`, `knowledge`, `status`, `audit`), com os gates intactos.
3. **Ficha do projeto + entrevista curta (p5 A+B) e perfis de stack (p4b):** `project-profile.json` validado no G0, perfis de teste/lint/build por stack. **Entregue:** `ezproof profile [check]` (perfis Node, Python, Java, Go, Rust e .NET; `ez_perfil` no MCP). Limite conhecido: a detecção olha a raiz e pastas comuns (backend, frontend, api, web, server, client, app, service), não varre o repositório inteiro.
4. **Anti-recriação (p5b):** o plano (G1) lista o que foi reaproveitado; o revisor reexecuta a busca. **Entregue:** seção `Reuso` na ficha (aviso `sem-reuso` no verificador de completude), e instruções do arquiteto e do revisor no pacote `workflow-feature`.
5. **Autocorreção por verificadores (x3) e coleta automática de uso (t4-b).** **Entregue:** `ezproof verify` (lista os comandos de verificação da ficha e resume a saída de uma falha com segredos redigidos; não executa nada, o limite de ciclos continua do workflow) e `ezproof usage <transcript>` (soma o consumo medido de um transcript do Claude Code para `--usage`).
6. **Arquivo de estado `.harness/state/` (p2 A)**, gerado do log.
7. **Memória em camadas com metadados (p1 A)** e **curadoria de traces em dataset (x2 A).** **Entregue:** `ezproof knowledge catalog [--kind <tipo>]` (e ferramenta `catalog` no MCP): índice curto com tipo (decision, spec, guide, gotcha, closure, architecture, code, doc), data e título; `ezproof curate` grava os gates do log como casos rotulados em `.harness/evals/dataset-traces.json`. Limite conhecido: símbolos do código entram com o mapa multilíngue (passo 9).
8. **`ezproof learn` com revisão humana (p3 A)** + **policy por parâmetro MCP e scan da memória (t3 A).** **Entregue:** `ezproof learn` propõe gotchas dos gates recusados (texto de modelo fixo, só identificadores do log); `learn accept|reject <id>` é só da pessoa (agente recusado) e o aceite passa pelo scan de conteúdo antes de gravar em `docs/gotchas.md`. **Adiado:** policy por parâmetro de ferramenta MCP, porque muda o contrato da policy e pede ADR e revisão do agente de segurança; fica como item próprio da próxima sprint.
9. **Mapa de código multilíngue com tree-sitter e fallback (p4 A).** **Entregue com desvio:** em vez de tree-sitter (dependência nova, pede revisão de supply chain), o mapa extrai símbolos por padrões de linha para TypeScript/JavaScript, Python, Go, Java/Kotlin/C#/Scala, Rust, Ruby e PHP, sem dependência; os símbolos viram títulos do mapa C0 e entram no índice. Medido em `knowledge evaluate`: recall@5 de C0+C1 foi de 0,83 para 0,87 nas 30 perguntas. Pastas `app`, `lib`, `pkg`, `cmd` e `internal` entram como fontes de código. tree-sitter fica como evolução opcional.
10. **Alinhamento a padrões abertos (t2 A)** e perfil de modelo por etapa (t4 A). **Entregue:** testes de conformidade do formato Agent Skills (name igual à pasta, description até 1024) e do JSON-RPC do servidor MCP; classe de modelo sugerida por etapa (`light`, `standard`, `strong`) no `workflow status`, com padrão do projeto e sobrescrita em `models` do `.harness/workflow.json`. **Não feito:** a revisão "sem estado" do MCP e o método `server/discover` vêm de uma única fonte não verificada (artigo de dezembro); só implementar depois de conferir a especificação oficial.
11. **Instruções guiadas para ação humana (pedido do Eduardo, 2026-12-19). Entregue em parte:** a recusa do `workflow step` fora de ordem agora diz qual etapa falta, a pasta e o comando passo a passo; `profile`, `learn` e `verify` já nascem guiados. Falta revisar as demais mensagens da CLI. toda vez que o EZProof (CLI, mensagens de recusa, MCP ou skills) pedir algo a uma pessoa, a instrução vem passo a passo: em qual pasta, em qual terminal, os comandos na ordem, o resultado esperado e o que fazer se falhar. A recusa de `workflow step` fora de ordem passa a dizer qual etapa falta e qual comando rodar. Vale também para as respostas dos agentes ao Eduardo.
12. **Benchmark A/B (t1):** rodar as tarefas com e sem EZProof e exportar ao Langfuse; fecha o marco M3 e dá os números de eficácia. **Protocolo pronto** ([guia](guias/benchmark-ab.md)); **Executado nas rodadas 1 a 3** ([resultado](arquitetura/benchmark-ab-resultado.md)); decisão do Eduardo (2026-12-20): não precisa de benchmark mais longo, o consumo maior de tokens é aceito e o valor do EZProof é governança e rastreabilidade.

### Sprint 24: modos de workflow e adiados da Sprint 23

Decisão do Eduardo (2026-12-19): uma sprint em sequência, num PR único para a `develop`, executada com o próprio EZProof.

1. **Três modos de workflow (item principal).** **Entregue:** leve, médio e complexo ([ADR-0043](adr/0043-tres-modos-de-workflow-leve-medio-e-complexo.md)); `ezproof workflow suggest "<pedido>"` (e `ez_sugerir_modo`) sugere com o porquê; `--mode` e `--suggested-mode` no primeiro passo do item; o motor desliga as etapas opcionais do modo e o estado continua refeito só pelo log.
2. **Policy por parâmetro de ferramenta MCP** ([ADR-0044](adr/0044-policy-por-parametro-de-ferramenta-mcp.md)). **Entregue:** `.harness/mcp-policy.json` (só restritiva, falha fechada) aplicada pelo servidor MCP do EZProof antes de cada chamada; revisão de segurança em andamento.
3. **Mensagens guiadas (pasta, terminal, comandos e resultado esperado) no resto da CLI.** **Entregue:** helper `passoAPasso` nas recusas de projeto sem `init`, aprovação própria pendente, permissão a mais, arquivo editado à mão, ficha ausente (`profile`, `verify`), proposta inexistente (`learn`), pacote não instalado (`scan`) e policy da organização fora do lockfile.
4. **Tree-sitter: decidido não adotar agora.** O mapa por padrões de linha cobre os idiomas atuais sem dependência nova; tree-sitter traz gramáticas nativas ou WASM (supply chain) sem ganho medido. Reabrir se o benchmark mostrar que o mapa atual falha em achar símbolos.
5. **Benchmark rodadas 2 e 3** (tarefas maiores, duas execuções por grupo, revisão independente, comparação dos modos). **Preparado:** duas tarefas novas em `benchmark/tasks.json` e o passo a passo no [guia](guias/benchmark-ab.md#rodadas-2-e-3-tarefas-maiores-e-comparação-dos-modos-sprint-24). **Execução pendente:** exige sessões reais do Eduardo.

### Sprint 26: Spec-Driven Development (pedido do Eduardo, 2026-12-19)

Decisão: o EZProof passa a conduzir todo desenvolvimento por SDD ([ADR-0046](adr/0046-spec-driven-development-com-clarificacao-por-nota.md), [spec](specs/sdd.md)). A spec da própria sprint está em `specs/sprint-26-sdd/`.

1. **Spec versionada** em `specs/<item>/` (não mais em `.tmp`), em três artefatos ligados por critérios `AC-n`: `spec.md`, `plan.md` e `tasks.md`. **Entregue.**
2. **Clarificação antes do G1.** Nota de 0 a 100 por rubrica objetiva e reproduzível (`ezproof workflow clarify`, `ez_clarificar`); abaixo do mínimo do modo (85 em todos os modos desde o ADR-0056, configurável) o agente volta à pessoa com perguntas e repete até ficar satisfatória; depois de `maxRounds` rodadas escala ao humano. O G1 é recusado com nota baixa. **Entregue.**
3. **Rastreabilidade:** `ezproof workflow trace` (`ez_rastrear`) confere critério → plano → tarefa → teste; commits citam `Spec: <item>/AC-n`. **Entregue**; o bloqueio de commit sem referência é opt-in (`--exigir-spec`, Sprint 28).
4. **Commits coautorados pela LLM** (`Co-Authored-By`), com aviso no hook e `--exigir-coautor` no validador. **Entregue.**
5. **Pacote `workflow-feature` 0.9.0** (instrução, skill `linguagem-natural` e agentes) publicado assinado. **Os benchmarks seguem este modelo a partir daqui** (guia atualizado).

### Sprint 28: pendências do roadmap e dos testes (Eduardo, 2026-12-20)

Decisão: encerrar o benchmark (EZProof gasta de 1,2 a 2,9 vezes os tokens de saída, com a mesma qualidade; o ganho é governança, rastro e auditoria) e fechar o que ficou aberto.

1. **Bloqueio de commit sem referência à spec, opt-in.** **Entregue:** `node scripts/validar-commits.mjs --exigir-spec` recusa `feat` e `fix` sem a linha `Spec: <item>/AC-n`; `docs`, `chore` e demais tipos ficam livres (manutenção legítima não tem critério). Sem a flag nada muda.
2. **Revisados e sem ação no código:** a falha fixa `componentes-do-repositorio` só ocorre em cópias com o pacote instalado dentro do repositório; o lint fora de `.tmp/` é proposital; os achados médios (`--item ""` e regex do item) eram de código das tarefas do benchmark, que não existe na base.
3. **Continuam dependendo do Eduardo ou de fonte oficial:** spike M2 do Copilot, runbook do Langfuse, `server/discover` e MCP sem estado (conferir a especificação oficial), tree-sitter (reabrir só com ganho medido).

### Sprint 29: evidência para auditor e conformidade (Eduardo, 2026-12-20)

Decisão: parar recursos de desenvolvedor e entregar as quatro peças da análise de mercado, mais vários repositórios ([ADR-0047](adr/0047-evidencia-conformidade-e-workspace.md), [guia](guias/relatorio-de-evidencia.md)). Conversas com compradores, login e cobrança (Efí e servidor) ficam com a thread de lançamento.

1. **Relatório de evidência.** **Entregue:** `ezproof evidence` (pasta com JSON, Markdown, trecho do log e manifesto SHA-256) e `ezproof evidence verify` (offline). Mapa de controles ISO 27001, SOC 2 e OWASP é **rascunho** que só "apoia". Pendente: revisão por auditor, assinatura Sigstore do relatório.
2. **Pacotes de policy por norma.** **Entregue:** `packs/policy-owasp-agentic`, `policy-iso27001`, `policy-soc2` (publicação assinada no catálogo fica com a thread de lançamento).
3. **Matriz pública.** **Entregue:** `ezproof matrix` e `docs/matriz-publica.md` (gerado dos adapters, conferido por teste). Prova manual no Claude Code e no Copilot (M2) **pendente**, e a matriz diz isso.
4. **Lockfile do APM.** **Entregue:** leitura somente leitura de `apm.lock.yaml` no relatório de evidência.
5. **Vários repositórios.** **Entregue:** `ezproof workspace` (`init`, `add`, `list`, `status`, `validate`, `context`, `evidence`) sobre `ezproof-workspace.json`. Pendente: item de workflow que cruza repositórios.

### Sprint 30: endurecimento pós code review (Eduardo, 2026-12-20)

Decisão: corrigir num PR só tudo o que o code review geral achou ([ADR-0048](adr/0048-endurecimento-pos-code-review.md)).

1. **Altos.** **Entregue:** o job de servidor exige no ruleset da base a aprovação do último push (autor e committer se forjam) e exclui quem aparece em qualquer commit; G1/G3 pela CLI só com terminal interativo e o nome do item digitado (canal `cli-tty`), sem entregar o comando ao agente.
2. **Médios.** **Entregue:** `workflow.json` e `mcp-policy.json` exigem review; o log só acrescenta (`O_APPEND`), gira em 4 MB e confere só a cauda ao gravar; uma leitura do log por etapa e mapa C0 guardado no MCP; git lê os blobs num processo só, com o tamanho conferido antes.
3. **Baixos e limpeza.** **Entregue:** prazo nas chamadas ao GitHub, link pulado no `knowledge index`, git sem `GIT_*` herdado, FIFO recusado, pasta-mãe reconferida, trava renovada, scan com continuações, helpers contra duplicação.

### Sprint 31: auditoria central da empresa (Eduardo, 2026-12-20)

Decisão: hub de auditoria num repositório Git da empresa, aprovado no G1 ([ADR-0049](adr/0049-hub-de-auditoria-da-empresa.md), [guia](guias/auditoria-central.md)). É a decisão D4 da análise de 2026-11-11.

1. **Hub e envio.** **Entregue:** `ezproof hub init|add|status|verify` e `ezproof audit ship` (pacote novo por envio, pasta própria por máquina, recusa log truncado ou reescrito depois do envio).
2. **Evidência da empresa.** **Entregue:** `ezproof hub evidence` (uma pasta por corrente e resumo da empresa com manifesto) e `ezproof evidence verify` reconhecendo a pasta da empresa.
3. **Esconder dos diffs.** **Entregue:** `.gitattributes` do hub com `-text`, `linguist-generated` e `gitlab-generated`. No repositório de código não foi preciso: o log nunca entra no Git de lá.
4. **Arquivar meses fechados.** **Entregue:** `ezproof audit archive` com âncora local (`.harness/audit/anchor.json`); só meses fechados, enviados e sem item de workflow aberto.
5. **Pendente:** envio automático, destino S3 ou servidor, assinatura do pacote, painel por cima do hub, identidade atestada pelo provedor (OIDC). Manual em PDF ganha a seção do hub (thread de lançamento).

### Sprint 32: pacotes próprios da empresa (Eduardo, 2026-12-20)

Decisão: G1 aprovado pelo Eduardo, num PR só ([ADR-0050](adr/0050-pacotes-da-empresa-hosts-e-raizes-de-confianca.md), [guia](guias/pacotes-da-empresa.md)). São as decisões D2 e D3 da análise de 2026-11-10.

1. **Ajuda e criação de pacotes.** **Entregue:** `ezproof package new|add|check|sign|guide`, ferramentas MCP `ez_pacote_*` e as skills `pacotes-da-empresa` e `ajuda-ezproof` no `workflow-feature` v0.10.0.
2. **Raiz de confiança configurável (D3).** **Entregue:** `trustRoots` (Sigstore privado ou chave EC/RSA), `publicSigstore: false`, raiz gravada no lockfile, catálogo assinado por chave.
3. **Host confiável (D2).** **Entregue:** `trustedHosts` (`ghes`, `mirror`), job de servidor com a API do GHES declarada na base.
4. **Acrescentados pelo Eduardo.** **Entregue:** `evidence --sign` e `evidence verify --key`; `workflow.json` comparado pelo significado (só afrouxar exige review).
5. **Pendente:** publicar `workflow-feature` v0.10.0 assinado; packs OWASP, ISO 27001 e SOC 2 no catálogo oficial; seção do manual PDF; GitLab e Azure DevOps sob demanda.

### Sprint 33: recursos para empresas (Eduardo, 2026-12-20)

Decisão: G1 aprovado pelo Eduardo, que autorizou seguir e fazer o merge sem esperar ([ADR-0051](adr/0051-recursos-para-empresas-hub-remoto-painel-oidc-e-chave-externa.md), [guia](guias/recursos-para-empresas.md)).

1. **Envio automático e hub remoto.** **Entregue:** `.harness/audit-hub.json` (git, servidor, S3/MinIO), `auto: after-gate`, `ezproof hub serve` (só acrescenta, confere a corrente, recibo com identidade atestada).
2. **Painel.** **Entregue:** `ezproof hub dashboard` e `/dashboard` no servidor (pessoas, G1/G3 por canal, bloqueios, custo, integridade).
3. **Login corporativo.** **Entregue:** `ezproof login` (OIDC por dispositivo); o servidor confere o id_token pelo JWKS.
4. **Chave fora do computador.** **Entregue:** `approver enroll`, `workflow step --with-key`, `audit approvals`, `approval.requireKey` (WebAuthn: chave física ou celular).
5. **Pendente:** teste manual com navegador e chave real; app OIDC num provedor real; seção do manual PDF; login OIDC no painel.

### Sprint 34: automatizar os passos do dev (Eduardo, 2026-12-20)

Decisão: G1 aprovado pelo Eduardo por cartão (pacote completo) e acréscimo dele: os pacotes oficiais vêm liberados e na versão mais recente ([ADR-0052](adr/0052-automatizar-os-passos-do-dev.md), [guia](guias/automacao-do-dev.md)).

1. **Envio do log sem o dev.** **Entregue:** `"push": true` no destino git (commit só da pasta da corrente e push), `"auto": "always"` (cada etapa, hooks de sessão, `audit sync`, reenvio), limpeza do envio interrompido, `"archive": "after-ship"` opcional.
2. **Instalação e atualização.** **Entregue:** `ezproof setup [--with policy-...]`, `ORIGENS_OFICIAIS` preenchida, catálogo oficial no setup, `"autoUpdate": "official"` no início da sessão (só assinado e sem permissão nova).
3. **Custo, lembretes, S3 e CI do hub.** **Entregue:** consumo por sessão no `cost`, lembretes no `doctor` e no início da sessão, `hub fetch`, painel e evidência mensal nos modelos de CI do hub.
4. **Pendente:** publicar o workflow-feature 0.11.0 assinado (hooks de sessão); teste manual do push com o hub real (https e ssh, Windows); renovar login OIDC por refresh token; hooks de sessão no Copilot.

### Sprint 35: licenças e pacote pago (Eduardo, 2026-12-20)

Decisão: G1 aprovado pelo Eduardo na mensagem que abriu a thread; núcleo grátis no npm e recursos de empresa por licença ([ADR-0053](adr/0053-licenca-e-pacote-de-empresa.md), [guia](guias/licenca.md), runbook do servidor, hoje no repositório privado). Publicação no npm, domínio e conta Efí ficam com o Eduardo depois do produto 100%.

1. **Licença na CLI.** **Entregue:** `ezproof license activate|status|renew|deactivate`, licença Ed25519 presa à máquina (~30 dias, tolerância de 5), conferida offline, renovada em segundo plano; portão nos 6 recursos pagos, sem apagar nada.
2. **Servidor de licenças.** **Entregue:** ativação com limite de máquinas, renovação, webhook de Pix da Efí, registro privado do `@ezproof/empresa` (licença como `_authToken`), administração local, Docker e Caddy em `ops/licencas/`, endereço configurável.
3. **Pendente:** gerar o par de chaves e colocar a pública na CLI (runbook, passo 1); extração física do `@ezproof/empresa` (**feita na Sprint 36**) e dos packs para o registro privado; assinatura recorrente da Efí e cobrança Pix automática; teste com a conta Efí real; revogação imediata.
### Sprint 36: separar o código pago (Eduardo, 2026-12-21)

Decisão: G1 aprovado pelo Eduardo na mensagem que abriu a thread ("se o cara consegue o código todo de graça, ele não vai pagar; pode separar"); [ADR-0054](adr/0054-separar-o-codigo-pago-em-repositorio-privado.md), [guia da licença](guias/licenca.md).

1. **Separação física.** **Entregue:** repositório privado `EduCarvalhoO/ezproof-empresa` (pacote `@ezproof/empresa`) com hub, painel, servidor do hub, S3, envio automático, OIDC, chave externa, relatório assinado, packs de norma e servidor de licenças; o núcleo carrega o pacote por import dinâmico com interface tipada e versão de contrato (`VERSAO_DO_CONTRATO_DE_EMPRESA = 1`), só depois do portão da licença.
2. **Compartilhar pacote na empresa por licença.** **Entregue:** recurso `pacotes-da-empresa` (`package sign`, catálogo próprio no `search`); criar e usar pacote local segue grátis.
3. **Provas.** **Entregue:** testes do núcleo com extensão falsa (sem licença, sem pacote, contrato incompatível, pacote que falha) e instalação de ponta a ponta no CI do privado.
4. **Registro de encerramento:** decidido: núcleo grátis no repositório público e o código pago no privado `ezproof-empresa`, carregado por import dinâmico atrás do portão da licença (ADR-0054); onde: PR da Sprint 36, repositório privado, guias de licença e do usuário; pendente: reservar `@ezproof` no npmjs, gerar as chaves do servidor, copiar o PDF novo do manual, decidir sobre recriar o repositório público sem histórico e publicar o pacote no registro de licenças.
5. **Pendente:** entregar os packs de norma pelo registro privado (hoje a origem do `add` são repositórios externos); verificador somente leitura no público para o auditor, se pedido; decisão do Eduardo sobre recriar o repositório público sem histórico (o código antigo continua no histórico sob a FSL).

### Achados do uso (melhorias descobertas ao usar o EZProof nesta sprint)

- 2026-12-19: o próprio repositório não usava o EZProof (sem `.harness/`); `ezproof init` resolveu e o item `sprint-23` passou a ter etapas registradas.
- 2026-12-19: `workflow step` não tem como obter o consumo de tokens do agente sem um arquivo `--usage`; o consumo fica "indisponível". Melhoria candidata: coleta automática (passo 5, t4-b).
- 2026-12-19: `test/e2e/ciclo-de-vida` e `test/cli/main` estouram o limite de 5 s quando a suíte inteira roda com cobertura (passam isolados). **Corrigido:** `testTimeout` de 20 s no vitest.
- 2026-12-19: a recusa do `workflow step` fora de ordem deve dizer qual etapa falta e qual comando rodar (hoje só diz que a transição não é aceita). Melhoria candidata para a Sprint 23.
- 2026-12-19 (medido com `ezproof usage`, sessão até o passo 5): entrada 174, saída 57.750, cache lido 14.318.323, cache gravado 186.516 tokens, modelo claude-sonnet-5-5. É custo de usar o EZProof, não prova de ganho (falta o grupo de comparação do passo 12). Quase todo o volume é releitura de contexto em cache, o que confirma a regra de sessões curtas.
- 2026-12-19: o G1 só pode ser registrado por pessoa; como o Eduardo dispensou a espera, ele precisa rodar `ezproof workflow step sprint-23 G1 verified --agent eduardo` para o log refletir isso.

Fora da sprint (decidido): paralelismo em worktrees (t5-B: segue sequencial), embeddings (p1-B/x4), fine-tuning (x1). Mensagem de posicionamento "evidência e conformidade" (t6 A) orienta a documentação, sem código.

### Sprint 37: SDD mais forte (ADR-0055)
Pedido do Eduardo em 2026-12-21, para fechar as lacunas frente ao Spec Kit antes da reunião com o sócio. Spec em [`specs/sprint-37-sdd/`](../specs/sprint-37-sdd/spec.md).
1. **Entregue:** `specs/principios.md` (`P-n`) validado por `ezproof workflow principles`, com o G1 recusado se o arquivo for inválido; `ezproof workflow analyze <item>` (spec, plano e tarefas contra o código alterado no git); `workflow clarify --domain` (perguntas de negócio opcionais, fora da nota); adapter `gemini-cli` (`GEMINI.md`) e apelidos `codex` e `cursor` para `agents-md`.
2. **Preparado, não executado:** rodada 4 do benchmark ([passo a passo](guias/benchmark-ab.md), respostas prontas em `benchmark/rodada-4-respostas.md`); precisa dos cliques de G1 e G3 do Eduardo.
3. **Pendente:** adapters nativos de Cursor e Gemini CLI com prova manual, princípio com verificação automática, instruções novas no pacote `workflow-feature` (publicação assinada), specs vivas em projetos antigos.

### Sprint 39: pacotes fora do Git e configuração em YAML (ADR-0058)
Pedido do Eduardo em 2026-12-22. Detalhes e guia em [configuração em YAML e pacotes fora do Git](guias/configuracao-em-yaml-e-pacotes-fora-do-git.md).
1. **Entregue:** `.harness/ezproof.yaml` e `ezproof.policy.yaml` (lockfile `ezproof.lock.json`); `ezproof install`, `ensure`, `rollback`, `migrate`; hook `ezproof hook ensure` que barra o pedido no Claude Code sem pacote baixado; bloco gerenciado do `.gitignore`; notas de versão no `update`; `autoUpdate: notify`.
2. **Pendente:** cache local de pacotes (repositório de pacotes fora do ar), bloqueio nos demais ambientes se algum passar a oferecer hook, passar o `ezproof-empresa` e os pacotes oficiais a manter `CHANGELOG.md` por versão.
