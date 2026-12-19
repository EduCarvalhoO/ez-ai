# ADR-0045: Aprovação de G1 e G3 por clique na IDE (MCP elicitation)

> Status: Aceito · Data: 2026-12-19 · Relacionados: [ADR-0044](0044-policy-por-parametro-de-ferramenta-mcp.md), [ADR-0041](0041-log-travado-gravacao-atomica-e-reparo.md), [ADR-0031](0031-motor-de-workflow-com-estado-no-log-e-pacote-oficial.md), [ADR-0043](0043-tres-modos-de-workflow-leve-medio-e-complexo.md), [guia de linguagem natural](../guias/linguagem-natural-na-ide.md), [modelo de ameaças](../arquitetura/modelo-de-ameacas.md)

## Contexto
Desde a Sprint 23, G1 (aprovação do plano) e G3 (aprovação da entrega) só podiam ser registrados na CLI, no terminal. Isso quebra o fluxo "em texto comum na IDE": a pessoa precisava abrir o terminal e digitar um comando a cada gate. O pedido do Eduardo (2026-12-19): aprovar com um clique na IDE, sem perder a prova de que foi uma pessoa.

## Alternativas
| Tema | Opção escolhida | Descartadas |
|---|---|---|
| D1. Como pedir a confirmação | **MCP elicitation (`elicitation/create`, MCP 2025-06-18): o servidor pede ao cliente, que mostra um diálogo à pessoa; o modelo de IA não recebe o pedido nem responde.** Impacto: um clique aprova G1/G3. | Parâmetro `confirmed: true` na ferramenta: recusada, o agente passaria sozinho. Código/token digitado no chat: recusada, o agente vê o chat. Só CLI: mantida como alternativa quando o cliente não suporta. |
| D2. Cliente sem suporte | **Nada é gravado; a mensagem ensina a CLI passo a passo.** Só vale o que o cliente declarou em `capabilities.elicitation` no `initialize`. | Aprovar mesmo assim: recusada. |
| D3. O que a aprovação cobre | **Só `verified` de G1 e G3 do item e da etapa mostrados. Recusar, cancelar, fechar ou expirar (5 min) não grava nada. Rejeitar/pedir ajuste continua na CLI.** | Rejeição por clique: adiada, evita estender o canal sem necessidade. |
| D4. Prova no log | **Evento com `actor.type = human` e `data.channel = "mcp-elicitation"` (campo novo, opcional, no schema do evento v0; ausente = terminal).** Quem audita vê por qual canal. | Gravar como `agent`: recusada, esconderia a aprovação humana. |
| D5. O que o diálogo mostra | **Texto montado só com dados do log (etapa, item validado por padrão, modo, rodadas), sem texto livre do agente.** | Mostrar justificativa do agente: recusada, vetor de prompt injection no diálogo. |
| D6. Estado mudou enquanto a pessoa decidia | **A cabeça do log (`hash` do último evento) é conferida de novo antes de gravar; se mudou, nada é gravado e a pessoa é chamada de novo.** | Gravar mesmo assim: recusada, a pessoa aprovaria algo que não viu. |
| D7. Desligar | **A policy de MCP ([ADR-0044](0044-policy-por-parametro-de-ferramenta-mcp.md)) pode negar `ez_aprovar` (regra `deny` na ferramenta).** | Chave nova de config: recusada, a policy já faz isso. |

## Decisão
Aplicar D1 a D7. Nova ferramenta MCP `ez_aprovar { item, step: G1|G3 }`. `ez_etapa` continua recusando G1/G3 do agente. O laço do servidor passa a tratar respostas do cliente a pedidos do servidor (id aleatório por pergunta, resposta com id desconhecido é ignorada, fim da conexão cancela as perguntas abertas), sem travar a leitura enquanto a pessoa decide. Este ADR supera em parte a D5 do ADR-0044 só para G1/G3, e só porque a confirmação vem da pessoa pelo cliente, não do agente.

## Consequências
- Positivas: aprovar G1/G3 leva um clique; o log registra a pessoa e o canal como indício.
- Custos: depende de o cliente suportar elicitation; o servidor passou a ter estado de conexão.
- Riscos aceitos: o `actor.type` e o `channel` são declarativos, não prova criptográfica: quem controla a máquina (um agente com shell que inicia o próprio `ez-ai mcp serve`, declara elicitation e responde o diálogo, ou que remove `CLAUDECODE` na CLI) consegue gravar o mesmo evento; o caminho da CLI já permitia isso. Um cliente que responde sozinho ao diálogo (por exemplo, hook `Elicitation` do Claude Code configurado para aceitar) anula a prova; `actor.type` continua autodeclarado ([spec de auditoria](../specs/auditoria-e-evidencias.md)) e não autoriza nada sozinho. A defesa em camadas segue sendo o CI e os aprovadores do servidor ([ADR-0028](0028-job-de-servidor-aprovadores-e-evidencia-de-ci.md)); revise hooks `Elicitation` do ambiente.

## Revisão de segurança
Agente `seguranca` (Opus), 2026-12-19: reprovou a primeira versão por duas lacunas de documentação; tratadas neste PR.
- **Servidor iniciado pelo próprio agente forja o clique (alta):** risco aceito e documentado (E10); "prova" virou "indício"; a autoridade real fica no CI e nos aprovadores do servidor ([ADR-0028](0028-job-de-servidor-aprovadores-e-evidencia-de-ci.md)).
- **Hook `Elicitation` que aceita sozinho (média):** registrado em E10; aviso no `doctor` fica em aberto.
- **Fila travava se uma requisição lançasse exceção, id com `Math.random`, diálogo sem referência ao estado (baixas):** corrigidos (erro -32603 e fila segue, `randomUUID`, hash curto do último evento no diálogo).
- **TOCTOU residual entre a segunda conferência e a gravação (baixa):** aceito; o motor revalida a ordem ao gravar.

## Em aberto
Aviso no `doctor` quando houver hook `Elicitation` em `.claude/settings*.json` ou G1/G3 com `channel` sem aprovador no servidor; conferir a cabeça do log dentro do `registrarEtapa`. Rejeitar ou pedir ajuste de G1/G3 por clique; aplicar o mesmo canal à decisão humana depois de uma escala.
