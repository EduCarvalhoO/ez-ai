# ADR-0055: SDD com princípios do projeto, `workflow analyze`, perguntas de domínio e mais ambientes

> Status: Aceito · Data: 2026-12-21 · Relacionados: [ADR-0046](0046-spec-driven-development-com-clarificacao-por-nota.md), [ADR-0038](0038-scan-de-conteudo-agents-md-e-import.md), [ADR-0043](0043-tres-modos-de-workflow-leve-medio-e-complexo.md), [spec do SDD](../specs/sdd.md), [spec da sprint](../../specs/sprint-37-sdd/spec.md)

## Contexto
O ADR-0046 trouxe o SDD (desenvolvimento guiado por especificação: escrever e aprovar a spec antes do código) com nota de qualidade e rastreio de critério a teste. Comparado ao Spec Kit (ferramenta de SDD do GitHub), faltavam quatro coisas: regras permanentes da empresa que valem para todo item (a "constitution" do Spec Kit), uma análise que confira a spec contra o código de verdade (o `trace` só olha documentos e testes), perguntas sobre o negócio e não só sobre a forma da spec, e mais ambientes de IA além de Claude Code e Copilot. O Eduardo aprovou os cinco itens (o quinto é a rodada 4 do benchmark) em 2026-12-21. Este ADR cobre os quatro de código.

## Alternativas e decisões
Cada decisão traz: recomendação, o que ela muda no projeto, as outras formas e por que foram ou não escolhidas.

### D1. Princípios do projeto
- **Recomendado: `specs/principios.md`, uma lista de `P-n` (regra conferível, 20+ caracteres, sem pendência nem termo vago), validada por `ez-ai workflow principles`; o G1 é recusado se o arquivo existe e está inválido; o `analyze` lista os princípios para o revisor e recusa citação de `P-n` inexistente.** Impacto: a empresa escreve suas regras uma vez; o revisor (agente) recebe a lista a cada análise; o CI as confere porque o arquivo do próprio repositório é validado por teste, e `workflow principles` roda em qualquer pipeline. O ez-ai não "executa" o princípio: ele garante que existe, está claro e é citado só quando existe.
- Outras: (a) parágrafo livre em `AGENTS.md`: sem ID, ninguém consegue citar nem conferir; (b) regras escritas como código executável (lint próprio): confere de verdade, mas cada regra vira um programa a manter, e a maioria das regras da empresa é de julgamento; (c) princípio com campo de verificação automática: fica como melhoria futura, depois de ver como as empresas escrevem as regras.

### D2. `workflow analyze`
- **Recomendado: comando determinístico (sem modelo de IA) que cruza `spec.md`, `plan.md` e `tasks.md` com a lista de arquivos alterados no git (commits desde a base, mudanças locais e arquivos novos). Erro (código 1): plano promete arquivo que não mudou; arquivo declarado "fora de escopo" mudou; critério com código mudado sem teste que o cite; tarefa marcada como feita sem mudança; `AC-n` ou `P-n` citado e inexistente. Aviso: critério sem caminho no plano, código alterado fora do plano, teste que não mudou no diff, tarefa aberta com arquivo já mudado.** O plano cita o arquivo entre crases na linha do `AC-n`. Impacto: pega o desvio "a spec diz uma coisa e o código fez outra" antes do G2, sem custo de tokens e com o mesmo resultado a cada rodada. Limite honesto: confere caminhos e citações, não o mérito do código.
- Outras: (a) um modelo de IA lê o diff e opina: cobre mérito, mas muda a cada rodada, custa tokens e não serve de prova para auditor; (b) estender o `trace`: o `trace` não depende do git e roda em qualquer pasta, misturar os dois o deixaria dependente do repositório; (c) só aviso, nunca erro: a análise viraria ruído que ninguém lê.
- O núcleo continua sem fazer entrada e saída: o git é lido por `src/plataforma/diff-local.ts` (argumentos em array, base validada, nenhum hook roda) e entregue pelo campo `arquivosAlterados` do contexto. `--changed a,b` informa a lista à mão, para CI e testes.

### D3. Perguntas de domínio na clarificação
- **Recomendado: `workflow clarify --domain` (e `domain: true` em `ez_clarificar`) acrescenta perguntas de negócio, por assunto que a spec toca (permissão, dinheiro, tempo, arquivo, remoção, notificação, lista, integração, dado pessoal) e uma pergunta estrutural quando falta seção de regras de negócio ou casos de borda. A lista é fixa, ordenada e limitada a 12; não entra na nota, no veredito nem no código de saída.** Impacto: a pessoa é lembrada de decisões de negócio que uma spec bem escrita ainda esquece (arredondamento, fuso, repetição de pedido); o agente usa a lista como ponto de partida e acrescenta as suas. A nota continua reproduzível.
- Outras: (a) entrar na nota: a nota deixaria de ser reproduzível e cada projeto pagaria por perguntas que não fazem sentido para ele; (b) deixar o modelo inventar todas as perguntas: pergunta melhor, mas não auditável nem repetível (o agente ainda pode fazer isso por cima da lista); (c) modo ligado por padrão: ruído em tarefa pequena, e o ADR-0043 pede que o modo leve seja leve.

### D4. Mais ambientes: Gemini CLI, Codex e Cursor
- **Recomendado: Codex e Cursor já leem o `AGENTS.md`, que o adapter `agents-md` (ADR-0038) preenche; `--environments codex` e `--environments cursor` passam a ser apelidos de `agents-md`. O Gemini CLI lê `GEMINI.md`: novo adapter `gemini-cli` com o mesmo desenho (instruções em blocos delimitados, resto do arquivo intacto; agentes, skills, hooks e MCP com aviso de que não se aplicam). `import` também lê `GEMINI.md`.** Impacto: três ambientes a mais com o custo de um adapter pequeno; sem prometer o que não existe (sem hook, sem bloqueio: a matriz pública marca "não bloqueia").
- Outras: (a) adapters nativos para cada um (`.cursor/rules`, `.codex`, `.gemini/`): dão agentes e MCP, mas cada um precisa de prova manual no ambiente real, que não dá para fazer agora; ficam como próximos passos; (b) um único adapter "universal" gravando os dois arquivos: um ambiente ligaria arquivos de outro sem a pessoa pedir.

### D5. Rodada 4 do benchmark
- **Recomendado: deixar protocolo, passo a passo e respostas de clarificação prontos (`docs/guias/benchmark-ab.md`, `benchmark/rodada-4-respostas.md`) e executar com o Eduardo.** Impacto: a execução exige cliques de G1 e G3 e sessões independentes de revisão, que um agente sozinho não faz sem violar a regra de que aprovação humana é humana. O número só entra na apresentação depois da execução.
- Outras: simular os cliques por um agente: invalidaria exatamente o que o benchmark mede.

## Consequências
Contrato novo: `Contexto.arquivosAlterados` (opcional), `ambiente gemini-cli`, `APELIDOS_DE_AMBIENTE`, flags `--domain`, `--base`, `--changed`, ferramentas MCP `ez_analisar` e `ez_principios`. Schemas JSON de config e manifesto aceitam `gemini-cli` (aditivo). Sem o arquivo de princípios nada muda para projetos existentes.

## Em aberto
Nenhuma. Próximos passos fora desta sprint: adapters nativos de Cursor e Gemini CLI com prova manual, princípio com verificação automática e pacote `workflow-feature` com as instruções novas (publicação assinada, ação do Eduardo).
