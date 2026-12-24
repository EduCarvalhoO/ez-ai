# Architecture Decision Records

> Status: Vivo · Atualizado: 2026-12-20 · Relacionados: [índice](../indice.md)
>
> Formato e regras: [padrão de documentação](../guias/padrao-de-documentacao.md#4-convenções). Template: [adr.md](../_templates/adr.md).

| ADR | Título | Status |
|---|---|---|
| [0001](0001-alvos-iniciais-claude-code-e-copilot.md) | Alvos iniciais: Claude Code e GitHub Copilot | Aceito |
| [0002](0002-stack-typescript-node.md) | Stack TypeScript/Node | Aceito |
| [0003](0003-controle-de-usuarios-faseado.md) | Controle de usuários faseado | Aceito |
| [0004](0004-observabilidade-langfuse-opcional.md) | Observabilidade com Langfuse self-hosted e opcional | Aceito |
| [0005](0005-distribuicao-git-lockfile.md) | Distribuição de pacotes via Git + lockfile | Aceito |
| [0006](0006-workflow-mvp-feature-com-gates.md) | Workflow do MVP: feature com gates | Aceito |
| [0007](0007-suporte-multiplataforma.md) | Suporte a Windows, macOS e Linux | Aceito |
| [0008](0008-agentes-por-ambiente-com-regras-em-fonte-unica.md) | Agentes: um arquivo por ambiente, regras em fonte única | Aceito |
| [0009](0009-time-de-agentes-para-executar-o-roadmap.md) | Time de agentes para executar o roadmap | Aceito |
| [0010](0010-pacote-unico-com-fronteiras-internas.md) | Pacote único com fronteiras internas | Aceito |
| [0011](0011-pipeline-agentico-com-laco-de-revisao-humana.md) | Pipeline agêntico com laço de revisão humana | Aceito |
| [0012](0012-licenca-fsl-e-modelo-open-core.md) | Licença FSL e modelo open core | Aceito |
| [0013](0013-fluxo-de-branches-develop-para-main.md) | Fluxo de branches `develop` → `main` | Aceito |
| [0014](0014-economia-de-tokens-no-pipeline-agentico.md) | Economia de tokens no pipeline agêntico | Aceito |
| [0015](0015-nucleo-sem-io-com-portas-e-adapters-puros.md) | Núcleo sem I/O, com portas, e adapters puros | Aceito |
| [0016](0016-governanca-por-nivel-de-enforcement.md) | Governança por nível de enforcement do ambiente | Aceito |
| [0017](0017-propriedade-de-pacotes-por-identidade-github.md) | Propriedade de pacotes por identidade do GitHub | Aceito |
| [0018](0018-invariantes-de-seguranca-da-instalacao.md) | Invariantes de segurança da instalação | Aceito |
| [0019](0019-validacao-de-contratos-com-cfworker-json-schema.md) | Validação de contratos com JSON Schema e `@cfworker/json-schema` | Aceito |
| [0020](0020-policy-declarativa-so-restritiva-com-precedencia.md) | Policy declarativa, só restritiva, com precedência por nível | Aceito |
| [0021](0021-rag-em-camadas-local-first-e-medido.md) | RAG em camadas, local-first e medido | Aceito |
| [0022](0022-auditoria-e-evidencias-com-log-encadeado-e-aprovacao-no-lockfile.md) | Auditoria e evidências com log encadeado e aprovação própria no lockfile | Aceito |
| [0023](0023-nucleo-da-cli-parte-1-comandos-de-leitura-sobre-portas.md) | Núcleo da CLI (parte 1): comandos de leitura sobre portas, conteúdo em texto UTF-8 | Aceito |
| [0024](0024-nucleo-da-cli-parte-2-comandos-que-alteram-arquivos.md) | Núcleo da CLI (parte 2): comandos que alteram arquivos e camada local de customização | Aceito |
| [0025](0025-adapters-puros-que-projetam-o-pacote-nos-ambientes.md) | Adapters puros que projetam o pacote nos ambientes (Claude Code e Copilot) | Aceito |
| [0026](0026-policy-ligada-ao-plan-apply-e-gate-de-validate-ci.md) | Policy ligada ao plan/apply/update e gate de `validate --ci` | Parcial |
| [0027](0027-hooks-e-mcp-de-pacote-mesclados-em-arquivos-compartilhados.md) | Hooks e MCP de pacote mesclados em arquivos compartilhados (Claude Code) | Aceito |
| [0028](0028-job-de-servidor-aprovadores-e-evidencia-de-ci.md) | Job de servidor: aprovadores da base, S-aud1 e evidência de CI | Aceito |
| [0029](0029-exportacao-opt-in-de-auditoria-como-spans-otlp.md) | Exportação opt-in da auditoria como spans OTLP para o Langfuse | Aceito |
| [0030](0030-langfuse-self-host-consumo-por-agente-e-metricas-da-base.md) | Langfuse self-host, consumo por agente, métricas da base e correções da revisão de segurança | Aceito |
| [0031](0031-motor-de-workflow-com-estado-no-log-e-pacote-oficial.md) | Motor de workflow com estado no log e pacote oficial workflow-feature | Aceito |
| [0032](0032-base-de-conhecimento-c0-c1-agentes-do-pacote-e-benchmark.md) | Base de conhecimento C0/C1, agentes do pacote e benchmark com datasets | Aceito |
| [0033](0033-protecao-contra-laco-orcamento-saidas-por-etapa-e-retomada.md) | Proteção contra laço infinito, orçamento, saídas por etapa, verificador de documentação e retomada | Aceito |
| [0034](0034-servidor-mcp-da-base-fontes-do-projeto-e-niveis-de-confianca.md) | Servidor MCP da base de conhecimento, fontes do projeto e níveis de confiança de pacotes | Aceito |
| [0035](0035-assinatura-sigstore-papeis-sbom-e-confianca-verificada.md) | Assinatura Sigstore de pacotes, papéis versionados, SBOM e confiança verificada | Aceito |
| [0036](0036-versionamento-compatibilidade-e-pipeline-de-release.md) | Versionamento, compatibilidade e pipeline de release da v1.0 | Aceito |
| [0037](0037-nome-do-produto-ez-ai.md) | Nome do produto é ez-ai | Aceito |
| [0038](0038-scan-de-conteudo-agents-md-e-import.md) | Varredura de conteúdo dos pacotes (`scan`), adapter AGENTS.md e `import` | Aceito |
| [0039](0039-qualidade-de-componentes-evals-e-catalogo-assinado.md) | Qualidade de agentes, skills e scripts (`qualidade`), evals determinísticos, catálogo assinado (`search`) e perguntas-modelo | Aceito |
| [0040](0040-catalogo-endurecido-piso-do-scan-e-origens-oficiais.md) | Catálogo endurecido (tag vista, ID do repositório, bytes brutos), piso do scan na policy e origens oficiais | Aceito |
| [0041](0041-log-travado-gravacao-atomica-e-reparo.md) | Log de auditoria travado, gravação atômica e comando de reparo (`ez-ai auditoria reparar`) | Aceito |
| [0042](0042-interface-em-ingles-antes-da-v1.md) | Interface (CLI, schemas, enums e arquivos) em inglês antes da v1.0; troca da pasta no `apply` e reparo completo | Aceito |
| [0043](0043-tres-modos-de-workflow-leve-medio-e-complexo.md) | Três modos de workflow (leve, médio, complexo): o agente sugere com o porquê, a pessoa decide | Aceito |
| [0044](0044-policy-por-parametro-de-ferramenta-mcp.md) | Policy por parâmetro de ferramenta MCP em `.harness/mcp-policy.json`, só restritiva e com falha fechada | Aceito |
| [0045](0045-aprovacao-de-g1-e-g3-por-clique-na-ide.md) | G1 e G3 aprovados por clique na IDE (MCP elicitation), com ator `human` e canal no log | Aceito |
| [0046](0046-spec-driven-development-com-clarificacao-por-nota.md) | SDD: spec versionada (spec, plano, tarefas), nota por rubrica antes do G1, rastreio por critério e commits coautorados | Aceito |
| [0047](0047-evidencia-conformidade-e-workspace.md) | Evidência para auditor, pacotes de policy por norma, matriz pública, leitura do APM e workspace de vários repositórios | Aceito |
| [0048](0048-endurecimento-pos-code-review.md) | Endurecimento pós code review: último push pelo ruleset, G1/G3 só com terminal e confirmação, log que só acrescenta | Aceito |
| [0049](0049-hub-de-auditoria-da-empresa.md) | Hub de auditoria da empresa num repositório Git, envio por dev, evidência da empresa e arquivamento com âncora | Aceito |
| [0050](0050-pacotes-da-empresa-hosts-e-raizes-de-confianca.md) | Pacotes da empresa: hosts confiáveis, raízes de confiança, assinatura por chave, comando `package` e afrouxamento do workflow | Aceito |
| [0051](0051-recursos-para-empresas-hub-remoto-painel-oidc-e-chave-externa.md) | Recursos para empresas: hub remoto (servidor e S3), envio automático, painel, login OIDC e aprovação com chave externa | Aceito |
| [0052](0052-automatizar-os-passos-do-dev.md) | Automatizar os passos do dev: push do hub, gatilhos de sessão, setup com pacotes oficiais e atualização automática | Aceito |
| [0053](0053-licenca-e-pacote-de-empresa.md) | Licença assinada, servidor de licenças e separação do pacote de empresa (open core) | Aceito |
| [0054](0054-separar-o-codigo-pago-em-repositorio-privado.md) | Código pago em repositório privado (`@ez-ai/empresa`), carregado por ponto de extensão com versão de contrato; compartilhar pacote na empresa passa a exigir licença | Aceito |
| [0055](0055-sdd-com-principios-analise-e-mais-ambientes.md) | SDD com princípios do projeto, `workflow analyze`, perguntas de domínio e adapter Gemini CLI | Aceito |
| [0056](0056-analista-de-contexto-e-nota-minima-85.md) | Agente da E0 renomeado para `analista-de-contexto` (log antigo continua válido) e nota mínima da clarificação 85 em todos os modos | Aceito |
| [0057](0057-login-do-git-do-sistema-para-repositorio-privado.md) | Repositório privado no Windows: só o ajudante de credencial do Git do sistema (lista fixa) é reaproveitado; plano B `gh auth setup-git` | Aceito |
| [0058](0058-pacotes-fora-do-git-do-cliente-e-configuracao-em-yaml.md) | Pacotes fora do Git do cliente e configuração em YAML | Aceito |
| [0059](0059-nome-do-produto-ezproof.md) | Nome do produto passa a ser EZProof | Aceito |
| [0060](0060-aprovacao-de-pacote-so-por-pessoa.md) | Aprovação de pacote só por pessoa | Aceito |
| [0068](0068-ficha-de-mudanca-no-relatorio-do-auditor.md) | Ficha de mudança no relatório do auditor: evento `change`, itens do board, conciliação com o Git e `--redact-paths` | Aceito |
| [0073](0073-guarda-de-ferramentas-no-copilot-cursor-e-gemini.md) | Guarda de ferramentas no Copilot, no Cursor e no Gemini CLI (`hook guard <ia>`, falha fechada, nível "só orienta" até o spike) | Aceito |
| [0069](0069-ficha-automatica-sem-hub-e-avisos-de-pacote-antes-do-apply.md) | Ficha automática sem hub (`changeRecord`), `plan` avisa pacote sem aprovação e `package submit` informa regras afrouxadas | Aceito |
| [0064](0064-conectores-de-board.md) | Conectores de board (Azure DevOps, Jira) e padrão da empresa como rascunho de pacote | Aceito |
| [0062](0062-guarda-das-ferramentas-nativas-do-ambiente.md) | Guarda das ferramentas nativas do ambiente (Bash, Edit, Write) | Aceito |
| [0072](0072-pacotes-de-norma-lgpd-e-banco-central.md) | Pacotes de norma para LGPD e Banco Central (`policy-lgpd`, `policy-bacen`) | Aceito |
| [0061](0061-regras-iso-e-soc2-por-espelho-no-servidor-de-licencas.md) | Regras ISO e SOC 2 por espelho do servidor de licenças | Aceito |

## Decisões em aberto

| Tema | Prazo | Observação |
|---|---|---|
| Nome do produto/CLI | Antes da F8 | Codinome `harness-ai`; checar npm, marca e domínio (colisão com Harness.io) |
