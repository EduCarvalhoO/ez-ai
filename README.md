# EZProof

> Codinome provisório. Plataforma modular de engenharia e governança de agentes de IA, instalável por CLI.

**Status:** pré-lançamento. O núcleo, os adapters, o workflow com gates, a auditoria, a evidência para auditor e os recursos para empresas estão implementados e testados (CI no Windows, macOS e Linux). Ainda **não está publicado no npm**: hoje a instalação é pelo GitHub. Veja o [roadmap](docs/roadmap.md) e o [manual do usuário](docs/guias/manual-do-usuario.md) (versão ilustrada em [PDF](docs/manual/manual-ezproof.pdf)).

## O que é

Uma camada local, instalada em projetos de software existentes, que adiciona um ecossistema de **agentes, skills, instructions, MCPs, policies, validadores e workflows** reutilizáveis — distribuídos em pacotes versionados, com governança configurável e integração com diferentes ambientes de IA.

> **Princípio central:** a IA executa o trabalho; o harness define como o trabalho é organizado, quais limites são respeitados e como os resultados são avaliados.

## Por que

O uso de IA em desenvolvimento costuma depender de prompts dispersos, configurações locais e convenções impossíveis de reproduzir ou auditar. O harness transforma isso em sistemas de trabalho **reutilizáveis, verificáveis e mensuráveis**. Detalhes em [contexto](docs/contexto.md#3-problema-que-queremos-resolver).

## O que o EZProof entrega (e o que ainda não prova)

O valor **comprovado** é **governança e auditoria**: processo igual para todos, portões com aprovação humana registrada, log encadeado de cada etapa, spec com critérios rastreáveis e instalação reproduzível. **O bloqueio tem limites claros:** no Claude Code o EZProof barra a sessão quando os pacotes são alterados, recusa chamadas proibidas às ferramentas MCP dele e, por um hook, barra comandos (Bash, PowerShell) e edições (Edit, Write) que a policy proíbe, registrando cada recusa no log; testado numa sessão real. Comando de shell é conferido por texto (um comando montado por variável ou script pode escapar), e o Copilot, o Cursor e o Gemini CLI já têm o mesmo hook, mas **sem teste real ainda** (valem como "só orienta" até o spike; a pessoa pode apagar o hook local), e `AGENTS.md` segue só por instrução e CI ([detalhes](docs/guias/seguranca-para-usuarios.md)). **Economia de tokens ou de tempo não está comprovada**: no [benchmark A/B](docs/arquitetura/benchmark-ab-resultado.md) o EZProof gastou de 1,2 a 2,9 vezes os tokens de saída do uso sem ele, com a mesma qualidade nas tarefas pequenas e médias. Ganho em tarefas grandes e ambíguas ainda está em medição.

Para empresas, o EZProof também entrega: `ezproof setup` (instala tudo num comando, com os pacotes oficiais já liberados e atualizados sozinhos), **relatório de evidência** que o auditor confere offline, pacotes de policy por norma (OWASP, ISO 27001, SOC 2, LGPD e Banco Central; o mapa de controles é rascunho que "apoia", não garante conformidade), **hub de auditoria central** (Git, servidor próprio ou S3) com envio automático do log, painel, login corporativo (OIDC) e aprovação de G1/G3 com chave física ou celular.

## Pilares

| Pilar | Como |
|---|---|
| **Governança fora do modelo** | Policies e validadores aplicados por hooks, pre-commit e CI — não só por texto de prompt |
| **Evidências** | Cada etapa é registrada como solicitada, executada, verificada, falhou ou ignorada |
| **Auditoria central** | Log local encadeado enviado a um hub da empresa (Git, servidor ou S3), evidência única para o auditor e painel; os dados ficam na infraestrutura do cliente |
| **Observabilidade** | Auditoria local sempre ativa; traces opcionais em Langfuse self-hosted (custo, tokens, qualidade) |
| **Supply chain segura** | Pacotes via Git com lockfile, hash de conteúdo, assinatura e permissões declaradas |
| **Portabilidade** | Adapters para Claude Code e GitHub Copilot; outros ambientes depois |
| **Local-first** | Sem conta ou servidor central para começar |

## Primeiros alvos

- **Ambientes:** Claude Code e GitHub Copilot (VS Code).
- **Workflow MVP:** feature com gates — `spec → plano → implementação → testes → review`.
- **Plataformas:** Windows, macOS e Linux.
- **Stack:** TypeScript/Node, distribuído via npm.

Justificativas em [ADRs](docs/adr/README.md).

## Documentação

| Documento | Conteúdo |
|---|---|
| [docs/indice.md](docs/indice.md) | Índice de toda a documentação (leia primeiro) |
| [docs/contexto.md](docs/contexto.md) | Visão, princípios e decisões resumidas |
| [docs/roadmap.md](docs/roadmap.md) | Fases até a v1.0, marcos, métricas e riscos |
| [docs/adr/](docs/adr/README.md) | Decisões arquiteturais |
| [docs/guias/manual-do-usuario.md](docs/guias/manual-do-usuario.md) | Manual: instalar, usar, auditoria central, pacotes da empresa (PDF em `docs/manual/`) |
| [docs/guias/quickstart.md](docs/guias/quickstart.md) | Instalar o EZProof num projeto em 5 minutos (e como desinstalar: `ezproof uninstall`, antes do `npm rm`) |
| [docs/guias/automacao-do-dev.md](docs/guias/automacao-do-dev.md) | O que o EZProof faz sozinho e o que continua com a pessoa |
| [docs/guias/auditoria-central.md](docs/guias/auditoria-central.md) | Hub de auditoria da empresa, evidência e arquivamento |
| [docs/guias/recursos-para-empresas.md](docs/guias/recursos-para-empresas.md) | Servidor do hub, S3, painel, login OIDC e chave de aprovação |
| [docs/guias/relatorio-de-evidencia.md](docs/guias/relatorio-de-evidencia.md) | Relatório de evidência, pacotes por norma e vários repositórios |
| [docs/guias/criar-pacotes.md](docs/guias/criar-pacotes.md) | Criar e assinar um pacote |
| [docs/guias/versionamento-e-compatibilidade.md](docs/guias/versionamento-e-compatibilidade.md) | Semver, schemas e migração |
| [docs/guias/seguranca-para-usuarios.md](docs/guias/seguranca-para-usuarios.md) | O que o EZProof garante e o que não |
| [docs/guias/padrao-de-documentacao.md](docs/guias/padrao-de-documentacao.md) | Como documentar neste repositório |
| [docs/guias/padrao-de-agentes-e-skills.md](docs/guias/padrao-de-agentes-e-skills.md) | Como criar agentes, skills e rules |
| [docs/guias/time-de-agentes.md](docs/guias/time-de-agentes.md) | Como o time de agentes executa o roadmap |

## Contribuindo

Ainda não aceitamos contribuições externas (veja [CONTRIBUTING.md](CONTRIBUTING.md)). Para trabalho interno com agentes de IA, veja [AGENTS.md](AGENTS.md). Arquivos temporários e auxiliares ficam em `.tmp/` (ignorado pelo Git).

## Licença

[FSL-1.1-ALv2](LICENSE.md) (Functional Source License). Em palavras simples:

- Você pode ler, usar, copiar e modificar o código, inclusive em uso interno e comercial na sua empresa.
- Você não pode usá-lo para oferecer um produto ou serviço que concorra com o harness.
- Cada versão vira Apache 2.0, uma licença aberta comum, dois anos depois de lançada.

O texto que vale é o do [LICENSE.md](LICENSE.md). Motivos em [ADR-0012](docs/adr/0012-licenca-fsl-e-modelo-open-core.md).

**Núcleo grátis, recursos de empresa por licença.** Este repositório tem o núcleo: agentes, regras, policy, workflow com gates, log local, relatório de evidência e pacotes locais. Hub de auditoria, painel, envio automático, login corporativo, chave de aprovação externa, relatório assinado e pacotes de norma vêm no pacote privado `@ezproof/empresa`, entregue com a licença ([guia](docs/guias/licenca.md), [ADR-0054](docs/adr/0054-separar-o-codigo-pago-em-repositorio-privado.md)). O código dos recursos de empresa publicado antes da Sprint 36 continua no histórico deste repositório, sob a FSL.
