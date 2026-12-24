# Índice da documentação

> Status: Vivo · Atualizado: 2026-12-21 · Relacionados: [padrão de documentação](guias/padrao-de-documentacao.md)
>
> Leia este índice primeiro e abra só os documentos de que precisar. Uma linha por documento; ao criar ou mudar um doc, atualize a linha no mesmo PR (a skill `validar-docs` confere).

| Documento | Descrição |
|---|---|
| [contexto.md](contexto.md) | Visão, problema, princípios e decisões resumidas |
| [roadmap.md](roadmap.md) | Fases F0–F8, marcos, métricas e riscos até a v1.0 |
| [adr/README.md](adr/README.md) | Tabela de todos os ADRs e decisões em aberto |
| [adr/0001-alvos-iniciais-claude-code-e-copilot.md](adr/0001-alvos-iniciais-claude-code-e-copilot.md) | ADR-0001: alvos do MVP são Claude Code e GitHub Copilot |
| [adr/0002-stack-typescript-node.md](adr/0002-stack-typescript-node.md) | ADR-0002: stack TypeScript/Node para CLI e núcleo |
| [adr/0003-controle-de-usuarios-faseado.md](adr/0003-controle-de-usuarios-faseado.md) | ADR-0003: controle de usuários em fases, local-first |
| [adr/0004-observabilidade-langfuse-opcional.md](adr/0004-observabilidade-langfuse-opcional.md) | ADR-0004: Langfuse self-hosted e opcional |
| [adr/0005-distribuicao-git-lockfile.md](adr/0005-distribuicao-git-lockfile.md) | ADR-0005: pacotes distribuídos via Git + lockfile |
| [adr/0006-workflow-mvp-feature-com-gates.md](adr/0006-workflow-mvp-feature-com-gates.md) | ADR-0006: workflow do MVP é feature com gates |
| [adr/0007-suporte-multiplataforma.md](adr/0007-suporte-multiplataforma.md) | ADR-0007: suporte a Windows, macOS e Linux |
| [adr/0008-agentes-por-ambiente-com-regras-em-fonte-unica.md](adr/0008-agentes-por-ambiente-com-regras-em-fonte-unica.md) | ADR-0008: um arquivo de agente por ambiente, regras em fonte única |
| [adr/0009-time-de-agentes-para-executar-o-roadmap.md](adr/0009-time-de-agentes-para-executar-o-roadmap.md) | ADR-0009: time de agentes que executa o roadmap |
| [adr/0010-pacote-unico-com-fronteiras-internas.md](adr/0010-pacote-unico-com-fronteiras-internas.md) | ADR-0010: pacote único com fronteiras internas |
| [adr/0011-pipeline-agentico-com-laco-de-revisao-humana.md](adr/0011-pipeline-agentico-com-laco-de-revisao-humana.md) | ADR-0011: pipeline agêntico com laço de revisão humana |
| [adr/0012-licenca-fsl-e-modelo-open-core.md](adr/0012-licenca-fsl-e-modelo-open-core.md) | ADR-0012: licença FSL e modelo open core |
| [adr/0013-fluxo-de-branches-develop-para-main.md](adr/0013-fluxo-de-branches-develop-para-main.md) | ADR-0013: PRs miram `develop`; `main` só recebe da `develop` |
| [adr/0014-economia-de-tokens-no-pipeline-agentico.md](adr/0014-economia-de-tokens-no-pipeline-agentico.md) | ADR-0014: economia de tokens faz parte do pipeline instalável |
| [adr/0015-nucleo-sem-io-com-portas-e-adapters-puros.md](adr/0015-nucleo-sem-io-com-portas-e-adapters-puros.md) | ADR-0015: núcleo sem I/O com portas; adapters puros; exportadores à parte |
| [adr/0016-governanca-por-nivel-de-enforcement.md](adr/0016-governanca-por-nivel-de-enforcement.md) | ADR-0016: regra crítica só conta como imposta onde o ambiente bloqueia; senão validador externo ou aviso |
| [adr/0017-propriedade-de-pacotes-por-identidade-github.md](adr/0017-propriedade-de-pacotes-por-identidade-github.md) | ADR-0017: pacote de colaborador pertence a uma conta do GitHub, isolado do núcleo; só o dono publica |
| [adr/0018-invariantes-de-seguranca-da-instalacao.md](adr/0018-invariantes-de-seguranca-da-instalacao.md) | ADR-0018: harness nunca executa código de pacote; só origens permitidas até a F7; prompt injection por contenção |
| [adr/0019-validacao-de-contratos-com-cfworker-json-schema.md](adr/0019-validacao-de-contratos-com-cfworker-json-schema.md) | ADR-0019: contratos em JSON Schema 2020-12 como objeto TS no núcleo, validados por `@cfworker/json-schema` atrás de um wrapper |
| [adr/0020-policy-declarativa-so-restritiva-com-precedencia.md](adr/0020-policy-declarativa-so-restritiva-com-precedencia.md) | ADR-0020: policy em JSON declarativo, só restritiva; o mais restritivo vence entre núcleo, organização, projeto e pacote; garantia por ambiente |
| [adr/0021-rag-em-camadas-local-first-e-medido.md](adr/0021-rag-em-camadas-local-first-e-medido.md) | ADR-0021: base de conhecimento (RAG) do harness em camadas C0–C3, local e sem custo, cada camada ligada só com ganho medido |
| [adr/0022-auditoria-e-evidencias-com-log-encadeado-e-aprovacao-no-lockfile.md](adr/0022-auditoria-e-evidencias-com-log-encadeado-e-aprovacao-no-lockfile.md) | ADR-0022: log JSONL encadeado e local, evidência com nível, aprovação própria presa ao conteúdo no lockfile |
| [adr/0023-nucleo-da-cli-parte-1-comandos-de-leitura-sobre-portas.md](adr/0023-nucleo-da-cli-parte-1-comandos-de-leitura-sobre-portas.md) | ADR-0023: comandos `init`, `list`, `validate`, `plan` e `doctor` como funções do núcleo sobre portas; conteúdo de pacote em texto UTF-8 |
| [adr/0024-nucleo-da-cli-parte-2-comandos-que-alteram-arquivos.md](adr/0024-nucleo-da-cli-parte-2-comandos-que-alteram-arquivos.md) | ADR-0024: `add`, `remove`, `update` e `apply`; pacote somente leitura em `.harness/packages/`, customização em `.harness/local/`, edição à mão nunca sobrescrita sem `--force`, aprovação nominal |
| [adr/0025-adapters-puros-que-projetam-o-pacote-nos-ambientes.md](adr/0025-adapters-puros-que-projetam-o-pacote-nos-ambientes.md) | ADR-0025: contrato de adapter, projeção em `.claude/` e `.github/` só em arquivos do harness, frontmatter perigoso recusado, diff de instruções no `plan`/`update` |
| [adr/0026-policy-ligada-ao-plan-apply-e-gate-de-validate-ci.md](adr/0026-policy-ligada-ao-plan-apply-e-gate-de-validate-ci.md) | ADR-0026: policy dos quatro níveis no `plan`/`apply`/`update`, falha fechada, `validate --ci` e gate de evidências `confirmado` |
| [adr/0027-hooks-e-mcp-de-pacote-mesclados-em-arquivos-compartilhados.md](adr/0027-hooks-e-mcp-de-pacote-mesclados-em-arquivos-compartilhados.md) | ADR-0027: hooks e MCP de pacote mesclados em `.claude/settings.json` e `.mcp.json`, hook fail-closed, MCP só com comando do manifesto |
| [adr/0028-job-de-servidor-aprovadores-e-evidencia-de-ci.md](adr/0028-job-de-servidor-aprovadores-e-evidencia-de-ci.md) | ADR-0028: `validate --server` compara com a base (aprovadores, policy, config), exige review de aprovador no SHA da head e confere o CI pela API; S-aud1 em camadas |
| [adr/0029-exportacao-opt-in-de-auditoria-como-spans-otlp.md](adr/0029-exportacao-opt-in-de-auditoria-como-spans-otlp.md) | ADR-0029: `ezproof export` envia a auditoria como spans OTLP ao Langfuse, só com opt-in, com redação de segredos e zero rede quando desligado |
| [adr/0030-langfuse-self-host-consumo-por-agente-e-metricas-da-base.md](adr/0030-langfuse-self-host-consumo-por-agente-e-metricas-da-base.md) | ADR-0030: Compose do Langfuse, comando `cost` (tokens por agente), métricas da base de conhecimento e correções da revisão de segurança da Sprint 08 |
| [adr/0031-motor-de-workflow-com-estado-no-log-e-pacote-oficial.md](adr/0031-motor-de-workflow-com-estado-no-log-e-pacote-oficial.md) | ADR-0031: motor de workflow (etapas, gates e laços) com estado no log, comando `workflow` e pacote oficial `workflow-feature` |
| [adr/0032-base-de-conhecimento-c0-c1-agentes-do-pacote-e-benchmark.md](adr/0032-base-de-conhecimento-c0-c1-agentes-do-pacote-e-benchmark.md) | ADR-0032: base de conhecimento C0/C1 (comando `knowledge`), agentes do pacote `workflow-feature`, benchmark (`benchmark`) e datasets no formato Langfuse |
| [adr/0033-protecao-contra-laco-orcamento-saidas-por-etapa-e-retomada.md](adr/0033-protecao-contra-laco-orcamento-saidas-por-etapa-e-retomada.md) | ADR-0033: disjuntor contra laço infinito, orçamento de tokens e tempo, saídas exigidas por etapa, verificador de completude da documentação (`workflow docs`) e retomada (`workflow resume`) |
| [adr/0034-servidor-mcp-da-base-fontes-do-projeto-e-niveis-de-confianca.md](adr/0034-servidor-mcp-da-base-fontes-do-projeto-e-niveis-de-confianca.md) | ADR-0034: servidor MCP da base (`knowledge serve`), fontes do projeto em `.harness/knowledge.json` e níveis de confiança de pacotes (`minTrust`) |
| [adr/0035-assinatura-sigstore-papeis-sbom-e-confianca-verificada.md](adr/0035-assinatura-sigstore-papeis-sbom-e-confianca-verificada.md) | ADR-0035: assinatura Sigstore de pacotes (`verified`/`official` de verdade), papéis em `.harness/roles.json`, SBOM/provenance do harness e comando `hash-package` |
| [arquitetura/spike-enforcement-copilot.md](arquitetura/spike-enforcement-copilot.md) | Spike do Copilot: procedimento de teste manual no VS Code (resultados pendentes) |
| [arquitetura/spike-node-sqlite.md](arquitetura/spike-node-sqlite.md) | Spike: `node:sqlite` com FTS5 serve para a camada C1 do RAG; vetores não vêm embutidos |
| [arquitetura/mapa-de-modulos.md](arquitetura/mapa-de-modulos.md) | Camadas do código (inclui `src/cli/args.ts`), responsabilidades, regras de dependência e fluxo de `add`/`apply` |
| [arquitetura/modelo-de-ameacas.md](arquitetura/modelo-de-ameacas.md) | Ameaças STRIDE com severidade, controle, fase e teste previsto; riscos residuais aceitos |
| [arquitetura/validacao-e-simulacao-sprint-16.md](arquitetura/validacao-e-simulacao-sprint-16.md) | Validação da estrutura e simulação de uso da CLI: atritos, correções feitas e próximos passos priorizados |
| [arquitetura/matriz-de-capacidades.md](arquitetura/matriz-de-capacidades.md) | O que Claude Code e Copilot suportam (agentes, skills, hooks, MCP, permissões), com fonte, data e lacunas de enforcement |
| [arquitetura/benchmark-ab-resultado.md](arquitetura/benchmark-ab-resultado.md) | Resultado do benchmark A/B (com e sem EZProof), rodadas 1 a 3: tabelas por tarefa, proporção, achados e limites |
| [guias/padrao-de-documentacao.md](guias/padrao-de-documentacao.md) | Caminhos, estrutura, fluxo e checklist de documentação |
| [guias/padrao-de-agentes-e-skills.md](guias/padrao-de-agentes-e-skills.md) | Onde e como criar agentes, skills e rules; checklist de qualidade (`ezproof quality`) e padrão de scripts; inventário (inclui os agentes `painel` e `professor`) |
| [guias/time-de-agentes.md](guias/time-de-agentes.md) | Papéis, fluxo com gates, handoffs, definição de pronto e encerramento (agente `painel`) e decisões didáticas (agente `professor`) |
| [guias/padrao-de-codigo-e-testes.md](guias/padrao-de-codigo-e-testes.md) | TypeScript, testes, multiplataforma, commits, branches e CI |
| [guias/revisao-de-seguranca.md](guias/revisao-de-seguranca.md) | Checklist de segurança para código, pacotes, CI e agentes |
| [guias/guia-do-aprovador.md](guias/guia-do-aprovador.md) | Como aprovar PR com aprovação própria: review no SHA da head, dois aprovadores, token de escopo mínimo e chamada do job |
| [guias/runbook-langfuse.md](guias/runbook-langfuse.md) | Como subir o Langfuse self-host com Docker Compose (`ops/langfuse/`), ligar o `export` e operar |
| [guias/runbook-assinatura.md](guias/runbook-assinatura.md) | Como publicar pacote assinado, gerar o SBOM do harness e renovar a raiz de confiança do Sigstore |
| [guias/pacotes-da-empresa.md](guias/pacotes-da-empresa.md) | Como a empresa cria, assina (Sigstore público, privado ou chave), publica e instala pacotes próprios; GHES, espelho, catálogo e aprovação pelo painel (`package submit`) |
| [modelos/release-assinada.yml](modelos/release-assinada.yml) | Modelo de workflow de release: assina o hash do pacote (Sigstore) e, para o harness, SBOM + provenance (não ativo) |
| [modelos/aprovacao.yml](modelos/aprovacao.yml) | Modelo do workflow do job de servidor e do ruleset ([modelos/ruleset.json](modelos/ruleset.json)) para copiar num projeto |
| [specs/auditoria-e-evidencias.md](specs/auditoria-e-evidencias.md) | Evento de auditoria v0: envelope, tipos, evidência, consumo, encadeamento, aprovação própria e recusa de segredo |
| [specs/base-de-conhecimento.md](specs/base-de-conhecimento.md) | Base de conhecimento (RAG) v0: fontes declaradas, chunk, resultado, limites, avaliação e 30 perguntas de referência |
| [specs/configuracao-e-lockfile.md](specs/configuracao-e-lockfile.md) | Configuração do projeto e lockfile v0: origens permitidas, pastas locais, limites só reduzíveis, retrato de permissões e hash de conteúdo |
| [specs/manifesto-de-pacote.md](specs/manifesto-de-pacote.md) | Manifesto de pacote v0: campos, tipos de componente, permissões declaradas, limites, regras de comando e diff de permissões |
| [specs/pipeline-agentico.md](specs/pipeline-agentico.md) | Etapas, gates, laços, eventos, customização e economia de tokens do pipeline |
| [specs/policy.md](specs/policy.md) | Policy v0: regras só restritivas, casamento com as permissões, níveis e precedência, explicação da decisão, garantia por ambiente e policy do núcleo |
| [adr/0036-versionamento-compatibilidade-e-pipeline-de-release.md](adr/0036-versionamento-compatibilidade-e-pipeline-de-release.md) | ADR-0036: semver, compatibilidade de schemas, depreciação e pipeline de release (npm com provenance por OIDC) |
| [adr/0037-nome-do-produto-ez-ai.md](adr/0037-nome-do-produto-ez-ai.md) | ADR-0037: nome ez-ai (substituído pelo ADR-0059) |
| [adr/0038-scan-de-conteudo-agents-md-e-import.md](adr/0038-scan-de-conteudo-agents-md-e-import.md) | ADR-0038: `scan` (varredura offline de conteúdo malicioso nos pacotes, avisa por padrão e bloqueia por configuração), adapter AGENTS.md (blocos delimitados) e `import` (proposta de pacote a partir de CLAUDE.md, .cursorrules, copilot-instructions e AGENTS.md) |
| [adr/0039-qualidade-de-componentes-evals-e-catalogo-assinado.md](adr/0039-qualidade-de-componentes-evals-e-catalogo-assinado.md) | ADR-0039: checklist de qualidade (`ezproof quality`) com metas numéricas, evals determinísticos, catálogo assinado (`ezproof search`) e perguntas-modelo da base |
| [adr/0040-catalogo-endurecido-piso-do-scan-e-origens-oficiais.md](adr/0040-catalogo-endurecido-piso-do-scan-e-origens-oficiais.md) | ADR-0040: dívidas do catálogo (tag vista, `minVersion`, ID do repositório, bytes brutos), piso do scan na policy (categoria `content`) e lista de origens oficiais |
| [adr/0041-log-travado-gravacao-atomica-e-reparo.md](adr/0041-log-travado-gravacao-atomica-e-reparo.md) | ADR-0041: trava do log de auditoria, gravação atômica, `ezproof audit repair`, UTF-8 estrito, segredo fora do índice, `--approve` recusado a agente |
| [adr/0042-interface-em-ingles-antes-da-v1.md](adr/0042-interface-em-ingles-antes-da-v1.md) | ADR-0042: contratos públicos em inglês (CLI, schemas, enums, arquivos), `apply` com troca de pasta, reparo do log completo |
| [adr/0043-tres-modos-de-workflow-leve-medio-e-complexo.md](adr/0043-tres-modos-de-workflow-leve-medio-e-complexo.md) | ADR-0043: modos leve, médio e complexo; o agente sugere com o porquê e a pessoa decide; o modo fica no primeiro evento do item |
| [adr/0044-policy-por-parametro-de-ferramenta-mcp.md](adr/0044-policy-por-parametro-de-ferramenta-mcp.md) | ADR-0044: `.harness/mcp-policy.json` restringe parâmetros de ferramenta do MCP do EZProof (deny, require-approval, warn), falha fechada |
| [adr/0045-aprovacao-de-g1-e-g3-por-clique-na-ide.md](adr/0045-aprovacao-de-g1-e-g3-por-clique-na-ide.md) | ADR-0045: G1 e G3 aprovados por clique na IDE (MCP elicitation), com a pessoa e o canal no log |
| [adr/0046-spec-driven-development-com-clarificacao-por-nota.md](adr/0046-spec-driven-development-com-clarificacao-por-nota.md) | ADR-0046: SDD com spec versionada em `specs/<item>/`, clarificação por nota antes do G1, rastreio por critério e commits coautorados pela LLM |
| [specs/sdd.md](specs/sdd.md) | SDD: arquivos spec/plan/tasks, rubrica de 100 pontos, mínimos por modo, trava do G1, `workflow trace`, `workflow analyze`, princípios `P-n`, perguntas de domínio e trailer Co-Authored-By |
| [adr/0047-evidencia-conformidade-e-workspace.md](adr/0047-evidencia-conformidade-e-workspace.md) | ADR-0047: relatório de evidência para auditor, pacotes de policy por norma, matriz pública, leitura do APM e workspace de vários repositórios |
| [adr/0048-endurecimento-pos-code-review.md](adr/0048-endurecimento-pos-code-review.md) | ADR-0048: endurecimento pós code review: último push pelo ruleset, G1/G3 só com terminal, log que só acrescenta e gira por tamanho |
| [adr/0049-hub-de-auditoria-da-empresa.md](adr/0049-hub-de-auditoria-da-empresa.md) | ADR-0049: hub de auditoria da empresa num repositório Git, envio por dev (`audit ship`), evidência da empresa e arquivamento com âncora |
| [adr/0050-pacotes-da-empresa-hosts-e-raizes-de-confianca.md](adr/0050-pacotes-da-empresa-hosts-e-raizes-de-confianca.md) | ADR-0050: hosts confiáveis (GHES, espelho), raízes de confiança (Sigstore privado, chave), `ezproof package`, evidência assinada e afrouxamento do `workflow.json` |
| [adr/0051-recursos-para-empresas-hub-remoto-painel-oidc-e-chave-externa.md](adr/0051-recursos-para-empresas-hub-remoto-painel-oidc-e-chave-externa.md) | ADR-0051: hub em servidor próprio ou S3, envio automático depois do G3, painel da empresa, login OIDC e G1/G3 assinados com chave física ou celular (WebAuthn) |
| [adr/0052-automatizar-os-passos-do-dev.md](adr/0052-automatizar-os-passos-do-dev.md) | ADR-0052: push automático do hub, `auto: always` com hooks de sessão, `setup` com pacotes oficiais liberados, atualização automática dos oficiais, custo por sessão e `hub fetch` |
| [adr/0053-licenca-e-pacote-de-empresa.md](adr/0053-licenca-e-pacote-de-empresa.md) | ADR-0053: licença assinada presa à máquina, servidor de licenças (ativação, renovação, webhook Efí Pix, registro privado) e a separação open core |
| [adr/0054-separar-o-codigo-pago-em-repositorio-privado.md](adr/0054-separar-o-codigo-pago-em-repositorio-privado.md) | ADR-0054: código pago em repositório privado (`@ezproof/empresa`) carregado por ponto de extensão com versão de contrato; compartilhar pacote na empresa exige licença; o histórico público continua aberto |
| [adr/0055-sdd-com-principios-analise-e-mais-ambientes.md](adr/0055-sdd-com-principios-analise-e-mais-ambientes.md) | ADR-0055: SDD com princípios do projeto (`specs/principios.md`), `workflow analyze` (spec e plano contra o código alterado), perguntas de domínio opcionais e adapter Gemini CLI (Codex e Cursor via AGENTS.md) |
| [adr/0056-analista-de-contexto-e-nota-minima-85.md](adr/0056-analista-de-contexto-e-nota-minima-85.md) | ADR-0056: agente da E0 renomeado para `analista-de-contexto` (compatível com o log antigo) e nota mínima da clarificação 85 em todos os modos |
| [adr/0057-login-do-git-do-sistema-para-repositorio-privado.md](adr/0057-login-do-git-do-sistema-para-repositorio-privado.md) | ADR-0057: o EZProof reaproveita só o ajudante de credencial do Git do sistema (lista fixa) para acessar repositório privado no Windows; plano B `gh auth setup-git`; mensagens de erro de login |
| [guias/licenca.md](guias/licenca.md) | O que é grátis e o que é pago, como instalar o pacote `@ezproof/empresa`, `license activate`, `status`, `renew`, `deactivate`, renovação, tolerância e problemas comuns |
| [guias/automacao-do-dev.md](guias/automacao-do-dev.md) | O que o EZProof faz sozinho (setup, atualização dos oficiais, envio com push, arquivar, custo por sessão) e o que continua com a pessoa |
| [guias/auditoria-central.md](guias/auditoria-central.md) | Criar e proteger o hub de auditoria da empresa, enviar o log, conferir, gerar a evidência da empresa e arquivar meses |
| [guias/recursos-para-empresas.md](guias/recursos-para-empresas.md) | Destino do envio (Git, servidor, S3), envio automático, servidor do hub, painel, `ezproof login` (OIDC) e aprovação com chave física ou celular |
| [guias/relatorio-de-evidencia.md](guias/relatorio-de-evidencia.md) | Gerar e conferir o relatório de evidência, ficha de mudança por commit (itens do board, conciliação com o Git, `--redact-paths`), pacotes por norma, lockfile do APM e trabalho com vários repositórios |
| [matriz-publica.md](matriz-publica.md) | Matriz pública do que cada ambiente bloqueia (gerada dos adapters por `npm run matrix`) |
| [guias/catalogo-de-pacotes.md](guias/catalogo-de-pacotes.md) | Catálogo de pacotes: fixar na configuração, pesquisar com `search`, publicar e assinar o `catalogo.json` |
| [guias/visao-geral-do-ezproof.md](guias/visao-geral-do-ezproof.md) | Visão geral: memória, regras, gates de aprovação, qualidade e segurança, diferença para agentes genéricos e limites conhecidos |
| [guias/quickstart.md](guias/quickstart.md) | Quickstart: instalar o EZProof num projeto em 5 minutos, com sessão completa de workflow |
| [guias/manual-do-usuario.md](guias/manual-do-usuario.md) | Manual do usuário: instalar com `setup`, desinstalar com `uninstall`, usar, automação, auditoria central, recursos para empresas, pacotes da empresa, licença e problemas comuns; versão ilustrada em PDF (`manual/manual-ezproof.pdf`), `ezproof uninstall` (desinstalar antes do `npm rm`) e logotipo (`manual/logo.svg`) |
| [guias/linguagem-natural-na-ide.md](guias/linguagem-natural-na-ide.md) | Usar o EZProof por texto comum na IDE: servidor MCP `ezproof mcp serve`, skill `linguagem-natural` e o que fica só na CLI |
| [guias/benchmark-ab.md](guias/benchmark-ab.md) | Protocolo do benchmark A/B (com e sem EZProof): régua, grupos e como registrar o resultado |
| [guias/prova-manual-claude-code-e-copilot.md](guias/prova-manual-claude-code-e-copilot.md) | Roteiro para provar no Claude Code e no Copilot (`/agents`, `/hooks`, `/mcp`, `git push --force`) o que o `apply` gera |
| [guias/criar-pacotes.md](guias/criar-pacotes.md) | Como criar, versionar e assinar um pacote |
| [guias/versionamento-e-compatibilidade.md](guias/versionamento-e-compatibilidade.md) | Semver, versão de schemas, depreciação e migração |
| [guias/seguranca-para-usuarios.md](guias/seguranca-para-usuarios.md) | O que o EZProof garante e não garante; boas práticas |
| [guias/checklist-de-release.md](guias/checklist-de-release.md) | Checklist de release com evidências (fecha o M4) |
| [guias/notas-da-versao-beta-1.md](guias/notas-da-versao-beta-1.md) | Notas da 0.1.0-beta.1 em linguagem simples e passos de publicação |
| [guias/notas-da-versao-beta-2.md](guias/notas-da-versao-beta-2.md) | Notas da 0.1.0-beta.2: ficha de mudança, ordem de atualização (hub antes dos devs) e peer do hub |
| [guias/notas-da-versao-beta-3.md](guias/notas-da-versao-beta-3.md) | Notas da 0.1.0-beta.3: ficha automática (changeRecord), aviso de não misturar versões e atualização da beta.2 |
| [modelos/release-npm.yml](modelos/release-npm.yml) | Modelo de origem do workflow de release no npm (ativo em `.github/workflows/release-npm.yml`) |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | Como contribuir: fluxo, commits, checks e changesets |
| [_templates/](_templates/) | Modelos de ADR, spec e guia (fora da checagem do índice) |
| [adr/0058-pacotes-fora-do-git-do-cliente-e-configuracao-em-yaml.md](adr/0058-pacotes-fora-do-git-do-cliente-e-configuracao-em-yaml.md) | ADR-0058: Pacotes fora do Git do cliente e configuração em YAML |
| [guias/configuracao-em-yaml-e-pacotes-fora-do-git.md](guias/configuracao-em-yaml-e-pacotes-fora-do-git.md) | Quais arquivos do EZProof ficam no Git do cliente, como baixar pacotes (install, ensure), notas de versão, rollback, migrate e CI |
| [adr/0059-nome-do-produto-ezproof.md](adr/0059-nome-do-produto-ezproof.md) | ADR-0059: o produto se chama EZProof; o que foi renomeado e o que ficou |
| [adr/0062-guarda-das-ferramentas-nativas-do-ambiente.md](adr/0062-guarda-das-ferramentas-nativas-do-ambiente.md) | ADR-0062: hook `PreToolUse` (`ezproof hook guard`) e `permissions.deny` barram Bash, Edit e Write pela policy; recusas no log (`tool-denied`) |
| [adr/0060-aprovacao-de-pacote-so-por-pessoa.md](adr/0060-aprovacao-de-pacote-so-por-pessoa.md) | ADR-0060: `--approve` e `--accept-permissions` só com terminal real e frase de confirmação |
| [adr/0072-pacotes-de-norma-lgpd-e-banco-central.md](adr/0072-pacotes-de-norma-lgpd-e-banco-central.md) | ADR-0072: pacotes pagos `policy-lgpd` e `policy-bacen` (LGPD, Resolução CMN 4.893 e BCB 85), mapa regra por artigo e fontes conferidas |
| [adr/0061-regras-iso-e-soc2-por-espelho-no-servidor-de-licencas.md](adr/0061-regras-iso-e-soc2-por-espelho-no-servidor-de-licencas.md) | ADR-0061: regras ISO 27001 e SOC 2 pagas chegam por espelho Git do servidor de licenças (licença como senha) |
| [adr/0068-ficha-de-mudanca-no-relatorio-do-auditor.md](adr/0068-ficha-de-mudanca-no-relatorio-do-auditor.md) | ADR-0068: ficha de mudança (evento `change`) no relatório do auditor: commit, arquivos, aprovação, mudança após aprovação, itens do board, conciliação com o Git, `--redact-paths` e pendências |
| [adr/0069-ficha-automatica-sem-hub-e-avisos-de-pacote-antes-do-apply.md](adr/0069-ficha-automatica-sem-hub-e-avisos-de-pacote-antes-do-apply.md) | ADR-0069: `changeRecord: auto` (ficha automática sem hub), aviso de pacote sem aprovação no `plan` e regras afrouxadas no `package submit` |
| [adr/0064-conectores-de-board.md](adr/0064-conectores-de-board.md) | ADR-0064: conectores de board (Azure DevOps, Jira) por MCP oficial, credencial com o dev, escrita com confirmação, padrão da empresa como rascunho de pacote publicado pelo Gestor |
| [guias/conectores-de-board.md](guias/conectores-de-board.md) | Conectar o board (`ezproof board connect`), o que o agente lê e escreve, aprender o padrão e publicar o pacote |
