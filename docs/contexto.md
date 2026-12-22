# Contexto do Projeto — AI Harness Extensível

> Status: Vivo · Atualizado: 2026-11-05 · Relacionados: [roadmap](roadmap.md), [ADRs](adr/README.md)
>
> Este arquivo espelha o documento `AI_Harness_Contexto_Inicial.md` do Project no claude.ai. Ao alterar um, atualize o outro.

## 1. Propósito deste documento

Este documento registra a visão, o contexto e os princípios do projeto. Ele orienta descoberta, requisitos e desenho arquitetural. Decisões aprovadas ficam em ADRs (ver [§14](#14-decisões-registradas)); este documento só as resume e referencia.

Use este documento como contexto de trabalho, não como uma especificação definitiva. Decisões tomadas durante o projeto devem considerar os objetivos descritos aqui, explicitar alternativas e consequências e registrar os pontos que continuarem em aberto.

## 2. Visão do projeto

O objetivo é criar uma plataforma extensível de engenharia e governança de agentes de IA que possa ser incorporada a projetos de software existentes, inicialmente por meio de uma CLI.

A plataforma deverá permitir compor e distribuir capacidades reutilizáveis de IA — como agentes, skills, instructions, integrações MCP, políticas, validadores e workflows — para ajudar desenvolvedores e equipes a construir processos de trabalho práticos, consistentes e verificáveis.

A intenção não é apenas reunir prompts ou disponibilizar agentes isolados. O projeto busca organizar essas capacidades em sistemas de trabalho estruturados, com padrões explícitos, regras de governança, validações e evolução controlada.

A ferramenta deve ser segura, testável e funcional, com observabilidade e rastreabilidade suficientes para **quantificar resultados** (qualidade, custo, conformidade e adoção) e comprovar qualidade por evidências.

## 3. Problema que queremos resolver

O uso de IA no desenvolvimento de software costuma depender de configurações locais, instruções dispersas, agentes isolados e convenções difíceis de reproduzir entre projetos e pessoas.

Isso pode gerar problemas como:

- Dificuldade para reutilizar boas práticas entre diferentes repositórios.
- Configurações inconsistentes entre desenvolvedores e equipes.
- Falta de clareza sobre a origem, a versão e as dependências dos componentes utilizados.
- Dificuldade para combinar agentes, ferramentas e instruções em fluxos de trabalho coerentes.
- Pouca visibilidade sobre quais regras são aplicadas e como os resultados são validados.
- Risco de atualizações sobrescreverem personalizações ou introduzirem mudanças inesperadas.
- Dependência excessiva de um fornecedor, editor ou ambiente específico de IA.
- Confiança em instruções textuais sem mecanismos externos que verifiquem seu cumprimento.
- Ausência de métricas objetivas sobre o resultado do trabalho assistido por IA.

O projeto deve investigar como reduzir esses problemas sem criar uma plataforma excessivamente complexa ou exigir infraestrutura central desde o início.

## 4. Público e contexto de uso

- **Desenvolvedores individuais**, que desejam configurar e reutilizar capacidades de IA em seus projetos com menos trabalho manual.
- **Equipes de engenharia**, que precisam compartilhar padrões, controlar configurações e estabelecer processos de trabalho consistentes.
- **Contribuidores da comunidade**, que desejam publicar pacotes reutilizáveis e evoluir o ecossistema.
- **Mantenedores de projetos**, que precisam entender, validar e atualizar as capacidades instaladas.

A solução deve procurar atender tanto ao uso individual quanto a contextos colaborativos, sem presumir que todos os usuários terão as mesmas exigências de governança.

## 5. Direção conceitual

A visão atual é de uma **plataforma híbrida e evolutiva**.

Inicialmente, o projeto atua como uma camada local para instalar, compor, configurar e validar recursos de IA em projetos existentes. A arquitetura deve permitir investigar, em etapas posteriores, mecanismos mais avançados de workflows e orquestração.

A possibilidade de evoluir para um runtime próprio não é obrigação da primeira versão; é uma direção a avaliar conforme requisitos, limitações dos ambientes existentes e resultados do MVP.

O harness funciona como camada organizadora e de governança. Ele não substitui os modelos de IA, os editores ou as ferramentas que já executam o trabalho.

## 6. Conceitos que fazem parte do espaço do problema

A forma final, os nomes e os contratos são definidos nas specs (F1 do [roadmap](roadmap.md)).

- **Harness:** estrutura que organiza capacidades, configurações, regras e processos de trabalho assistidos por IA.
- **Agentes:** definições de papéis ou responsabilidades consumidas por ambientes de IA compatíveis.
- **Skills:** procedimentos ou conhecimentos especializados reutilizáveis.
- **Instructions:** instruções e convenções aplicáveis a projetos, equipes ou tarefas.
- **MCPs e integrações:** conexões com ferramentas e fontes externas, sujeitas a requisitos de configuração e segurança.
- **Policies:** regras e restrições que orientam ou limitam operações.
- **Validators:** verificações que avaliam configurações, artefatos ou resultados.
- **Workflows:** processos compostos por etapas, condições, verificações e possíveis aprovações.
- **Adapters:** mecanismos de integração com ambientes de IA, ferramentas ou sistemas externos.
- **Packages:** unidades versionadas de distribuição que agrupam um ou mais componentes.
- **CLI:** interface inicial para configurar e administrar o harness.
- **Package sources ou registry:** fontes das quais os pacotes são descobertos, recuperados e verificados.
- **Evidências:** registros que distinguem operação solicitada, executada e verificada.
- **Telemetria:** eventos locais de auditoria e, opcionalmente, traces exportados para análise (Langfuse).

Essas categorias não devem ser transformadas automaticamente em módulos de código independentes.

## 7. Princípios orientadores

### 7.1 Governança como parte da arquitetura
Governança, padrões e confiabilidade são prioridades centrais. Requisitos importantes devem ser apoiados por validações, permissões, verificações ou controles externos ao modelo de IA. Instruções dirigidas a um agente, isoladamente, não são fronteira de segurança confiável.

### 7.2 Extensibilidade sem acoplamento excessivo
Contribuições de terceiros e evolução independente de pacotes, com contratos claros o suficiente para compatibilidade e validação, sem exigir mudanças no núcleo.

### 7.3 Reutilização e composição
Capacidades reaproveitáveis em diferentes projetos e combináveis em conjuntos coerentes. Instalar um pacote não pressupõe que todos os componentes sejam executados pelo mesmo mecanismo.

### 7.4 Transparência e rastreabilidade
O usuário entende o que está instalado, de onde veio, quais versões, quais mudanças serão aplicadas e por que uma validação ou decisão de política ocorreu.

### 7.5 Atualizações controladas
Instalação, atualização e remoção consideram dependências, compatibilidade e personalizações locais. Mudanças relevantes são previsíveis e inspecionáveis.

### 7.6 Portabilidade com limites explícitos
Evitar dependência de um único fornecedor, reconhecendo que ambientes têm formatos e capacidades distintas. Portabilidade é construída por contratos e adaptadores, não presumida.

### 7.7 Evolução incremental
Começar com um conjunto pequeno de capacidades úteis e evoluir com evidências. Não introduzir infraestrutura, serviços ou abstrações apenas porque podem ser úteis no futuro.

### 7.8 Funcionamento local sempre que possível
Operar localmente, sem conta ou serviço central, nas primeiras versões. Observabilidade externa e controle de usuários centralizado são opcionais e faseados.

### 7.9 Evidências em vez de alegações
Distinguir operação solicitada, executada e verificada. Etapa ignorada ou com falha nunca é apresentada como aprovada.

### 7.10 Mensurabilidade
Todo workflow deve produzir dados suficientes para medir qualidade, custo, conformidade e adoção, sem expor segredos ou dados sensíveis.

### 7.11 Sem custo obrigatório
Sem custo obrigatório e com ferramentas open source; a chave de IA é do usuário. Detalhes nas [restrições do pipeline](specs/pipeline-agentico.md#restrições) e no [ADR-0012](adr/0012-licenca-fsl-e-modelo-open-core.md).

## 8. Segurança e confiança

Como o projeto distribui instruções, configurações, integrações e potencialmente código executável, a segurança é considerada desde as primeiras decisões. Pontos cobertos pelo [modelo de ameaças](arquitetura/modelo-de-ameacas.md):

- Procedência e integridade dos pacotes.
- Validação de manifestos e caminhos de arquivos.
- Permissões solicitadas por cada componente.
- Tratamento de segredos e credenciais, inclusive na telemetria.
- Execução de comandos e scripts de terceiros.
- Aprovação de operações sensíveis ou destrutivas.
- Conflitos entre regras do núcleo, do projeto e dos pacotes.
- Registro de decisões e resultados relevantes.
- Prompt injection vinda de conteúdo de pacotes ou integrações.
- Diferença entre verificar a integridade de um artefato e confiar que ele é seguro.

A presença de um pacote em fonte conhecida ou a correspondência de hash não é, por si só, prova de segurança.

Propriedade de pacotes ([ADR-0017](adr/0017-propriedade-de-pacotes-por-identidade-github.md)): todo pacote de colaborador pertence a uma conta do GitHub (`<login>/<pacote>`) e só o dono publica versões, provado por assinatura ligada a essa conta. Pacotes de terceiros nunca se misturam com o núcleo: no repositório do harness não entra código de terceiros, e no projeto que instala cada pacote fica em pasta própria, só leitura, separada dos arquivos do núcleo e do projeto.

## 9. Distribuição e comunidade

Pacotes compartilhados via repositórios Git ([ADR-0005](adr/0005-distribuicao-git-lockfile.md)); catálogo/registry avaliado após a v1.0.

Cada colaborador publica no próprio repositório do GitHub; o nome do pacote carrega o login do dono e a troca de dono é bloqueada até aprovação humana ([ADR-0017](adr/0017-propriedade-de-pacotes-por-identidade-github.md)).

O modelo de contribuição considera: identidade e versionamento, licença e autoria, compatibilidade com versões do harness e ambientes de IA, dependências e integridade, permissões necessárias, documentação e testes, processo de publicação/atualização e tratamento de componentes incompatíveis ou perigosos.

## 10. Evolução esperada

O caminho concreto está no [roadmap](roadmap.md): fundação → contratos e ameaças → núcleo da CLI → adapters → governança → observabilidade → workflow MVP → supply chain e identidade → release v1.0. Itens pós-v1 (servidor, registry, web, orquestração própria) dependem de evidências de uso.

## 11. Como conduzir decisões

Para cada decisão arquitetural relevante:

1. Descrever o problema e os requisitos que motivam a decisão.
2. Identificar alternativas plausíveis, incluindo não implementar algo agora.
3. Comparar benefícios, custos, riscos, complexidade e impacto na evolução.
4. Diferenciar fatos conhecidos, hipóteses e preferências.
5. Registrar a decisão em ADR ([padrão](guias/padrao-de-documentacao.md)), com justificativa e consequências.
6. Definir quais evidências justificariam revisá-la.

Agentes de IA tratam este documento como contexto e princípios, não como autorização para inventar decisões não aprovadas.

## 12. Perguntas em aberto

| Pergunta | Status |
|---|---|
| Qual ambiente de IA deve ser o primeiro alvo? | Decidido — [ADR-0001](adr/0001-alvos-iniciais-claude-code-e-copilot.md) |
| Qual problema demonstrar no MVP? | Decidido — [ADR-0006](adr/0006-workflow-mvp-feature-com-gates.md) |
| Como os pacotes serão identificados, versionados e instalados? | Parcial — [ADR-0005](adr/0005-distribuicao-git-lockfile.md); spec na F1 |
| Requisitos que justificariam serviço central ou interface web? | Parcial — [ADR-0003](adr/0003-controle-de-usuarios-faseado.md), [ADR-0004](adr/0004-observabilidade-langfuse-opcional.md) |
| Menor conjunto de componentes para validar a proposta | Em aberto — F1 |
| Responsabilidades do núcleo vs. adapters | Decidido — [ADR-0015](adr/0015-nucleo-sem-io-com-portas-e-adapters-puros.md), [mapa de módulos](arquitetura/mapa-de-modulos.md) |
| Preservação de customizações | Decidido (ADR-0024, sprint 03): pacote somente leitura em `.harness/packages/`; customização em `.harness/local/`, nunca tocada; edição à mão em arquivo instalado faz `apply`/`update` recusarem, e `--force` guarda cópia em `.harness/local/<pacote>/previous/`. Mesclagem automática e projeção por ambiente ficam para a F3 |
| Combinação e precedência de políticas de diferentes origens | Decidido — [ADR-0020](adr/0020-policy-declarativa-so-restritiva-com-precedencia.md), [spec da policy](specs/policy.md) |
| Operações que exigem aprovação explícita | Parcial — policy do núcleo ([ADR-0020](adr/0020-policy-declarativa-so-restritiva-com-precedencia.md)); aprovação própria definida no [ADR-0022](adr/0022-auditoria-e-evidencias-com-log-encadeado-e-aprovacao-no-lockfile.md), imposta no servidor na F4 |
| Representação de validações e evidências | Decidido — [ADR-0022](adr/0022-auditoria-e-evidencias-com-log-encadeado-e-aprovacao-no-lockfile.md), [spec](specs/auditoria-e-evidencias.md) |
| Garantias de compatibilidade | Em aberto — F8 |
| Testes de pacotes antes do compartilhamento | Em aberto — F7 |
| Quando a orquestração própria será necessária | Em aberto — pós-v1 |
| Licença do projeto | Decidido — [ADR-0012](adr/0012-licenca-fsl-e-modelo-open-core.md) |
| Nome do produto/CLI | Em aberto — antes da F8 (codinome `ezproof`) |

## 13. Resultado esperado da fase de descoberta

Ao final da F1: problema e usuários claros; escopo de MVP com critérios de aceite verificáveis; mapa de módulos; contratos e esquemas iniciais; modelo de confiança, permissões e validação; estratégia de distribuição e compatibilidade; ADRs das decisões relevantes; plano incremental com riscos e dependências.

## 14. Decisões registradas

| Tema | Decisão | ADR |
|---|---|---|
| Ambientes alvo | Claude Code + GitHub Copilot no MVP | [0001](adr/0001-alvos-iniciais-claude-code-e-copilot.md) |
| Stack | TypeScript/Node, distribuição via npm | [0002](adr/0002-stack-typescript-node.md) |
| Controle de usuários | Faseado: identidade Git + papéis versionados até v1; servidor RBAC/SSO pós-v1 | [0003](adr/0003-controle-de-usuarios-faseado.md) |
| Observabilidade | Eventos locais sempre; Langfuse self-hosted opt-in via OTel | [0004](adr/0004-observabilidade-langfuse-opcional.md) |
| Distribuição | Git + lockfile com hash e assinatura | [0005](adr/0005-distribuicao-git-lockfile.md) |
| Workflow MVP | Feature com gates (spec → plano → impl → testes → review) | [0006](adr/0006-workflow-mvp-feature-com-gates.md) |
| Plataformas | Windows, macOS e Linux | [0007](adr/0007-suporte-multiplataforma.md) |
| Agentes do repositório | Um arquivo por ambiente (`.claude/agents/`, `.github/agents/`), regras em fonte única em `docs/` | [0008](adr/0008-agentes-por-ambiente-com-regras-em-fonte-unica.md) |
| Time de agentes do repositório | Arquiteto, pesquisador, implementador, revisor, seguranca e doc-writer, no fluxo com gates do ADR-0006 | [0009](adr/0009-time-de-agentes-para-executar-o-roadmap.md) |
| Estrutura do código | Pacote único com fronteiras internas (núcleo ← adapters ← CLI), npm, Node 22.12+, 24 ou 26 | [0010](adr/0010-pacote-unico-com-fronteiras-internas.md) |
| Camadas do código | Núcleo sem I/O, com portas; única via de escrita em `src/plataforma`; adapters puros; exportadores de telemetria em `src/exportadores` (F5) | [0015](adr/0015-nucleo-sem-io-com-portas-e-adapters-puros.md) |
| Governança por ambiente | Regra crítica só conta como imposta onde o ambiente bloqueia de fato; onde não, validador externo (CI, pre-commit, CODEOWNERS) ou aviso explícito; base na [matriz de capacidades](arquitetura/matriz-de-capacidades.md) | [0016](adr/0016-governanca-por-nivel-de-enforcement.md) |
| Propriedade de pacotes | Pacote de colaborador no repositório GitHub dele, nome `<login>/<pacote>`; dono provado por Sigstore e gravado no lockfile; instalado em `.harness/packages/<login>/<pacote>/` só leitura, separado do núcleo; CODEOWNERS no repositório do harness | [0017](adr/0017-propriedade-de-pacotes-por-identidade-github.md) |
| Segurança da instalação | O harness nunca executa código de pacote em `add`/`apply`/`update`; até a F7 só instala de origens permitidas; prompt injection tratada por contenção; ameaças no [modelo de ameaças](arquitetura/modelo-de-ameacas.md) | [0018](adr/0018-invariantes-de-seguranca-da-instalacao.md) |
| Manifesto e permissões | `harness-package.json` em JSON validado por JSON Schema 2020-12 (`@cfworker/json-schema`, sem `eval`); permissões neutras por componente (`read`, `write`, `execute`, `network`, `secrets`, `configureEnvironment`); limites fixos; aumento entre versões exige nova aprovação; [spec](specs/manifesto-de-pacote.md) | [0019](adr/0019-validacao-de-contratos-com-cfworker-json-schema.md) |
| Configuração e lockfile | `.harness/config.json` (pacotes, `allowedSources` por repositório exato, `local:` dentro do projeto, limites só reduzíveis) e `.harness/lock.json` (versão, tag, commit, hash `sha256` da árvore inteira e retrato das permissões aprovadas, sem data); [spec](specs/configuracao-e-lockfile.md) | [0018](adr/0018-invariantes-de-seguranca-da-instalacao.md) |
| Policy e precedência | Policy em JSON só com efeitos restritivos (`deny`, `require-approval`, `warn`); vence o mais restritivo entre núcleo, organização (pacote em `organizationPolicy`), projeto (`.harness/policy.json`) e pacote (só sobre si); núcleo exige aprovação própria para escrita executável, leitura sensível, `configureEnvironment` e segredos; garantia por ambiente e `critical` falha fechado; [spec](specs/policy.md) | [0020](adr/0020-policy-declarativa-so-restritiva-com-precedencia.md) |
| Base de conhecimento (RAG) | Recurso oficial do harness para os projetos instalados e para o próprio harness: índice local, servidor MCP próprio (`buscar`, `abrir`, `mapa`) e skill de regra de uso; camadas C0 mapa, C1 palavras (BM25), C2 significado (embeddings locais) e C3 refino (chave do usuário), ligadas só com ganho medido; pacotes só declaram fontes; nada sai da máquina sem opt-in | [0021](adr/0021-rag-em-camadas-local-first-e-medido.md) Spec v0: [base-de-conhecimento](specs/base-de-conhecimento.md). |
| Auditoria e evidências | Evento JSONL com envelope único e catálogo fechado de tipos, log local não versionado e encadeado por hash; evidência com prova e nível (o log local nunca passa de "só pedido"); aprovação própria nomeada e presa ao conteúdo no lockfile, imposta por review de `approvers` na F4; consumo de tokens lido do OpenTelemetry do ambiente pela porta `LeitorDeConsumo`. Auditoria central: hub num repositório Git da empresa recebe pacotes de cada máquina (`audit ship`), gera a evidência da empresa e permite arquivar meses com âncora | [0022](adr/0022-auditoria-e-evidencias-com-log-encadeado-e-aprovacao-no-lockfile.md), [0049](adr/0049-hub-de-auditoria-da-empresa.md) |
| Adapters (F3) | Adapter = função pura do pacote para arquivos em memória e avisos; núcleo planeja e grava. Escreve só arquivos do harness (`.claude/rules`, `agents`, `skills`; `.github/instructions`, `agents`, `skills`) com nome `<login>-<pacote>-<id>`; agente ou skill com `hooks`, `mcpServers`, `permissionMode` ou `allowed-tools` no frontmatter não é projetado; hooks, MCP e settings ficam para a F4 com aviso explícito; `plan`/`update` mostram o diff das instruções; Copilot = VS Code harness Local | [0025](adr/0025-adapters-puros-que-projetam-o-pacote-nos-ambientes.md) |
| Pipeline agêntico | Etapas E0–E5 com gates G0 (revisão da documentação) a G3 (revisão humana da entrega), laços de volta com limite e rodadas de revisão humana até aprovar; pacote na F6 | [0011](adr/0011-pipeline-agentico-com-laco-de-revisao-humana.md) |
| Base de conhecimento, agentes e benchmark (F6) | Comando `knowledge` (mapa C0 + índice C1 com `node:sqlite`, local, consulta segura, resultado marcado como dado citado), quatro agentes no pacote `workflow-feature`, comando `benchmark` (golden tasks pontuadas pelo log) e datasets no formato Langfuse; recall@5 C0 0,77 -> C0+C1 0,90 | [0032](adr/0032-base-de-conhecimento-c0-c1-agentes-do-pacote-e-benchmark.md) |
| Proteção contra laço, orçamento e retomada (Sprint 12) | Disjuntor ligado por padrão (60 passos, 10 por etapa, 3 repetições seguidas) escala ao humano; orçamento opcional de tokens e minutos ativos; saídas exigidas por etapa (`--document`, `--evidence`); `workflow docs` confere a completude de ficha/spec/ADR; `workflow resume` lista itens abertos e parados | [0033](adr/0033-protecao-contra-laco-orcamento-saidas-por-etapa-e-retomada.md) |
| Servidor MCP da base e níveis de confiança (Sprint 13) | `knowledge serve` expõe `buscar`, `abrir` e `mapa` por MCP (stdio, sem dependência nova, `abrir` só no que a base indexa); fontes extras em `.harness/knowledge.json`; nível de confiança derivado da origem (`local`, `community`, `verified`, `official`) mostrado no `list` e exigível por `minTrust` na configuração | [0034](adr/0034-servidor-mcp-da-base-fontes-do-projeto-e-niveis-de-confianca.md) |
| Assinatura, papéis e SBOM (Sprint 14) | Pacote assinado com Sigstore (workflow do próprio repositório, bundle fora do hash) chega a `verified`; `official` exige origem na lista **e** assinatura; troca de assinante exige `remove` + `add`; papéis em `.harness/roles.json` (mantenedor/aprovador/leitor) somam-se aos `approvers`; `hash-package` e `npm run sbom`; raiz de confiança fixada no código (verificação offline) | [0035](adr/0035-assinatura-sigstore-papeis-sbom-e-confianca-verificada.md) |
| Evidência e conformidade (Sprint 29) | Relatório de evidência (`ezproof evidence`, manifesto SHA-256, `evidence verify` offline), mapa de controles ISO 27001/SOC 2/OWASP como rascunho que só "apoia", pacotes de policy por norma em `packs/`, matriz pública do que cada ambiente bloqueia, leitura do lockfile do APM e `ezproof workspace` para vários repositórios | [0047](adr/0047-evidencia-conformidade-e-workspace.md) |
| Endurecimento pós code review (Sprint 30) | Job de servidor lê o ruleset (aprovação do último push), G1/G3 pela CLI só em terminal interativo com o item digitado, log que só acrescenta (`O_APPEND`) e gira em 4 MB, `workflow.json` e `mcp-policy.json` exigem review | [0048](adr/0048-endurecimento-pos-code-review.md) |
| Auditoria central (Sprint 31) | Hub de auditoria da empresa num repositório Git privado; `audit ship` por dev, `hub verify`, `hub evidence` (evidência única da empresa), `audit archive` só depois do push, CI do hub | [0049](adr/0049-hub-de-auditoria-da-empresa.md) |
| Pacotes da empresa (Sprint 32) | Origens em hosts confiáveis (`trustedHosts`: GHES e espelho interno, que nunca vira dono); raízes de confiança configuráveis (`trustRoots`: Sigstore privado ou chave EC/RSA, `publicSigstore: false`), raiz gravada no lockfile; `ezproof package new/add/check/sign/guide` e skills `pacotes-da-empresa`/`ajuda-ezproof`; evidência assinada (`evidence --sign`, `verify --key`); `workflow.json` comparado pelo significado no job de servidor | [0050](adr/0050-pacotes-da-empresa-hosts-e-raizes-de-confianca.md) |
| Recursos para empresas (Sprint 33) | Destino do envio em `.harness/audit-hub.json` (Git, servidor próprio `hub serve` ou S3), envio automático depois do G3; painel HTML da empresa; login corporativo OIDC por dispositivo; G1/G3 assinados com chave física ou celular (WebAuthn), obrigatórios com `approval.requireKey` | [0051](adr/0051-recursos-para-empresas-hub-remoto-painel-oidc-e-chave-externa.md) |
| Automação do dev (Sprint 34) | `ezproof setup` instala tudo com as origens oficiais já liberadas; `autoUpdate: official` mantém os oficiais na versão mais nova assinada; `auto: always` + `push: true` envia o log ao hub (commit e push no Git) a cada etapa e sessão; arquivar opcional depois do envio confirmado; custo por sessão; `hub fetch` do S3 | [0052](adr/0052-automatizar-os-passos-do-dev.md) |
| Licença e pacote pago (Sprint 35) | Núcleo grátis; recursos de empresa por licença Ed25519 presa à máquina (~30 dias, tolerância de 5, conferida offline, renovada sozinha); servidor de licenças com Efí Pix e registro privado do `@ezproof/empresa`; o endereço do servidor é configuração (ADR-0053, runbook) |
| Código pago em repositório privado (Sprint 36) | O código dos recursos de empresa e o servidor de licenças moraram num repositório privado (`@ezproof/empresa`); o núcleo público o carrega por import dinâmico, com versão de contrato, só depois do portão de licença; `package sign` e catálogo próprio exigem licença; o histórico público anterior continua aberto sob a FSL | [0054](adr/0054-separar-o-codigo-pago-em-repositorio-privado.md) |
| Nome, versionamento e release (Sprint 15) | Produto, pacote e CLI se chamam **EZProof** (pasta `.harness/` e `harness-package.json` mantidos); semver da CLI, schemas com versão própria e leitura das duas últimas; depreciação em um minor e remoção no major; release por tag com npm provenance via OIDC (modelo, não ativo); checklist de release | [0036](adr/0036-versionamento-compatibilidade-e-pipeline-de-release.md), [0037](adr/0037-nome-do-produto-ez-ai.md) |
| Ferramental | Biome para lint e format (o typescript-eslint não suporta o TypeScript 7); Conventional Commits por script próprio sem dependência e hook `commit-msg` via `core.hooksPath`; cobertura V8 com 80% de linhas; changesets 3.0.3; dependências com idade mínima de 7 dias e sem scripts de instalação (`min-release-age=7` e `ignore-scripts=true` no `.npmrc`; idade conferida no CI por `scripts/verificar-idade-deps.mjs`) | [padrão de código](guias/padrao-de-codigo-e-testes.md) |
| CI | GitHub Actions em Ubuntu, Windows e macOS (macOS religado em 2026-11-11) com Node 22, 24 e 26 (última correção) mais o piso 22.12.0; token só leitura, actions fixadas por SHA, sem cache | [padrão de código §5](guias/padrao-de-codigo-e-testes.md#5-ci), [0007](adr/0007-suporte-multiplataforma.md) |
| Segurança do repositório e da cadeia de suprimentos | Repositório público (decisão do Eduardo em 2026-10-17) para ter de graça branch protection, CodeQL, secret scanning com push protection e reporte privado de vulnerabilidade; `npm audit` sem nível de corte e `npm audit signatures` no CI; zizmor e actionlint nos workflows; Dependabot (npm, actions, pip) com cooldown de 7 dias; `SECURITY.md` | [padrão de código §5](guias/padrao-de-codigo-e-testes.md#5-ci), [SECURITY.md](../SECURITY.md) |
| Licença e modelo comercial | FSL-1.1-ALv2 no repositório público (cada versão vira Apache 2.0 após 2 anos); extensões pagas depois em repositório privado com GitHub Pro; o teto de ~US$ 4/mês era só do protótipo e foi retirado em 2026-11-11 (custos novos são estimados e o Eduardo decide) | [0012](adr/0012-licenca-fsl-e-modelo-open-core.md) |
| Fluxo de branches | PRs miram a `develop` (branch padrão); a `main` só recebe PR da `develop`; só merge commit | [0013](adr/0013-fluxo-de-branches-develop-para-main.md) |
| Capacidade/horizonte | 1 pessoa + agentes, ~6 meses até a v1.0 | [roadmap](roadmap.md) |
| Métricas | Qualidade, custo/eficiência, conformidade, adoção | [roadmap](roadmap.md#métricas-de-sucesso) |

## 15. Convenções de trabalho

- Documentação segue o [padrão de documentação](guias/padrao-de-documentacao.md) e é criada pelo agente `doc-writer` (`.claude/agents/doc-writer.md` e `.github/agents/doc-writer.agent.md`, ver [ADR-0008](adr/0008-agentes-por-ambiente-com-regras-em-fonte-unica.md)).
- Agentes, skills e rules seguem o [padrão de agentes e skills](guias/padrao-de-agentes-e-skills.md).
- Itens do roadmap são executados pelo [time de agentes](guias/time-de-agentes.md) ([ADR-0009](adr/0009-time-de-agentes-para-executar-o-roadmap.md)); código segue o [padrão de código e testes](guias/padrao-de-codigo-e-testes.md).
- Arquivos temporários, testes manuais e scripts auxiliares ficam em `.tmp/` (ignorado pelo Git).

---

## Resumo

Plataforma extensível para organizar, distribuir e governar capacidades de IA aplicadas a engenharia de software, com componentes reutilizáveis, pacotes da comunidade, integração com ambientes de IA e processos verificáveis e mensuráveis. A prioridade é uma base confiável, transparente e evolutiva: começar pequeno, validar contratos e demonstrar valor real antes de mecanismos mais complexos.
