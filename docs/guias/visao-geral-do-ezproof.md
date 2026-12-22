# Visão geral do EZProof: o que oferece, como opera e o que garante

> Status: Vivo · Atualizado: 2026-12-20 · Relacionados: [quickstart](quickstart.md), [pipeline agêntico](../specs/pipeline-agentico.md), [ADR-0016](../adr/0016-governanca-por-nivel-de-enforcement.md), [ADR-0021](../adr/0021-rag-em-camadas-local-first-e-medido.md), [ADR-0039](../adr/0039-qualidade-de-componentes-evals-e-catalogo-assinado.md)

## Quando usar
Você quer entender, antes de instalar, o que o EZProof faz, como ele guarda regras e conhecimento, quais portões (gates) ele tem e em que difere de usar agentes genéricos direto no Claude. Para instalar, use o [quickstart](quickstart.md).

## O que é
Uma CLI (programa de linha de comando) que instala num projeto agentes, skills, regras e um workflow com gates, projeta tudo nos arquivos de cada ambiente (Claude Code e Copilot) e registra cada etapa num log de auditoria encadeado por hash.

## Memória, aprendizado e regras
| Pergunta | Resposta |
|---|---|
| Tem memory bank? | Sim, local: a base de conhecimento (`knowledge index`, `search`, `map`, servidor MCP). Mapa do código e índice de busca BM25 (ranking por palavras), sem custo e sem rede ([ADR-0021](../adr/0021-rag-em-camadas-local-first-e-medido.md)). Busca por significado (embeddings) ainda não existe. |
| Aprende sozinho? | Não. Aprende por registro explícito: `docs/gotchas.md` (skill `gotchas-do-projeto`), ADRs e o registro de encerramento de 3 a 5 linhas gravado na E5. Não há treino nem memória automática. |
| Onde ficam as regras? | Nos arquivos do projeto (`.claude/rules`, `.claude/agents`, `.claude/skills`, AGENTS.md), versionados no Git. `.harness/config.json` diz o que instalar e `.harness/lock.json` guarda versão e hash. |
| E a policy? | `.harness/policy.json`, só restritiva: `deny` vence `require-approval`, que vence `warn` ([spec](../specs/policy.md)). |

## Portões
| Tipo | O que confere |
|---|---|
| Aprovação | G0 documentação (revisor), G1 plano (humano), G2 verificação (revisor reexecuta), G3 entrega (humano). Laços com limite de 2 revisões; o motor para sozinho após 60 passos, 10 na mesma etapa ou padrão repetido 3 vezes. `skipped` nunca conta como aprovado ([spec](../specs/pipeline-agentico.md)). |
| Qualidade | Testes primeiro, saída real como evidência, `quality` (checklist de agentes e skills), `doctor`, `validate` e `validate --ci`. |
| Segurança | Permissões declaradas e diff no `plan`; aprovação própria presa ao hash; `scan` de conteúdo malicioso; assinatura Sigstore (assinatura pública de pacotes); o harness nunca executa código de pacote; hook que barra `git push --force` e `rm -rf` no Claude Code. |

Limite honesto ([ADR-0016](../adr/0016-governanca-por-nivel-de-enforcement.md)): só o Claude Code bloqueia de verdade, por hook. No Copilot a regra só pede; a garantia vem do CI.

## Diferença para agentes genéricos
Processo igual para todos, evidência reexecutada em vez de relato, contexto indexado, instalação com revisão de permissões, configuração reproduzível por lockfile (arquivo que trava versões) e custo com limites e exportação ao Langfuse (painel de observabilidade). Isso é o que o desenho garante.

## O que está comprovado e o que não está
- **Comprovado: governança e auditoria.** Portões humanos registrados, ordem das etapas, log encadeado, spec com critérios (`AC-n`) rastreados até plano, tarefas e testes, e configuração reproduzível. Nenhum agente genérico entrega esse rastro sozinho.
- **Não comprovado: economia.** No [benchmark A/B](../arquitetura/benchmark-ab-resultado.md) (rodadas 1 a 3, n=1 por célula) o EZProof gastou de 1,2 a 2,9 vezes os tokens de saída e até 3,3 vezes o tempo ativo do grupo sem ele, com os mesmos critérios atendidos e sem menos achados de revisão. Não prometa menos custo.
- **Em medição:** se o SDD (spec antes do código, com clarificação) paga o custo em tarefas grandes e ambíguas. A rubrica da spec foi calibrada na Sprint 27 para não dar 100 a pedidos vagos.

## Para empresas (Sprints 29 a 34)
| Recurso | O que faz | Onde ler |
|---|---|---|
| Instalação num comando | `ezproof setup` instala com as origens oficiais liberadas; `autoUpdate: official` mantém os oficiais assinados na versão mais nova | [automação do dev](automacao-do-dev.md) |
| Relatório de evidência | Pasta com JSON, Markdown, trecho do log e manifesto que o auditor confere offline; mapa de controles ISO 27001, SOC 2 e OWASP é rascunho que apoia, não garante | [relatório de evidência](relatorio-de-evidencia.md) |
| Hub de auditoria central | Log de cada máquina enviado a um repositório Git, servidor próprio ou bucket S3; envio automático; painel; evidência da empresa | [auditoria central](auditoria-central.md), [recursos para empresas](recursos-para-empresas.md) |
| Aprovação forte | G1 e G3 só em terminal interativo; chave física ou celular (WebAuthn) opcional ou obrigatória | [recursos para empresas](recursos-para-empresas.md) |
| Pacotes próprios | A empresa cria, assina e publica pacotes; GHES, espelho e raiz de confiança próprios | [pacotes da empresa](pacotes-da-empresa.md) |
| Vários repositórios | `ezproof workspace` e matriz pública do que cada ambiente bloqueia | [relatório de evidência](relatorio-de-evidencia.md) |

Limite honesto: o log local é evidência de adulteração ingênua, não proteção; o que ainda não foi enviado ao hub fica só na máquina ([modelo de ameaças](../arquitetura/modelo-de-ameacas.md)).

## Limites conhecidos em 2026-12-20
- Custo por agente fora do Claude Code só entra se alguém informar o consumo (`--usage arquivo.json`); sem isso o `cost` mostra "indisponível".
- Pacote `workflow-feature` v0.11.0 (com hooks de sessão e a skill de linguagem natural) e catálogo estão publicados e assinados; instalação pelo GitHub testada com `minTrust: "verified"`. O EZProof ainda não está no npm.
- Custo por sessão agora é gravado sozinho pelos hooks do Claude Code; no Copilot continua manual.
- Prova manual do que o Copilot bloqueia (spike M2) segue pendente.
- Copilot: agentes e skills são gravados; hooks e MCP ainda não.
