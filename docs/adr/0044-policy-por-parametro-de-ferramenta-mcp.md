# ADR-0044: Policy por parâmetro de ferramenta MCP

> Status: Aceito · Data: 2026-12-19 · Relacionados: [ADR-0020](0020-policy-declarativa-so-restritiva-com-precedencia.md), [ADR-0016](0016-governanca-por-nivel-de-enforcement.md), [ADR-0034](0034-servidor-mcp-da-base-fontes-do-projeto-e-niveis-de-confianca.md), [spec da policy](../specs/policy.md), [ADR-0043](0043-tres-modos-de-workflow-leve-medio-e-complexo.md)

## Contexto
A policy atual ([ADR-0020](0020-policy-declarativa-so-restritiva-com-precedencia.md)) avalia o que um pacote **declara** (permissões, hooks, MCP). O servidor MCP do próprio ez-ai (`ez-ai mcp serve`) recebe chamadas de agentes com parâmetros livres (`file`, `agent`, `item`...) e hoje só tem regras fixas no código (G1 e G3 são só de pessoa). Faltava o projeto restringir **valores de parâmetro** (por exemplo, proibir `ez_documento` de ler `segredo/**`). Item adiado da Sprint 23.

## Alternativas
| Tema | Opção escolhida | Descartadas |
|---|---|---|
| D1. Onde mora a regra | **Arquivo próprio `.harness/mcp-policy.json`, mesmo espírito da policy (só restritivo: `warn`, `require-approval`, `deny`; nunca "permitir").** Impacto: o contrato da policy v0 e o `validate` não mudam; nenhum pacote antigo quebra. | Novas categorias na policy v0: recusada agora, mexeria em schema, afrouxamentos, casamento e `validate --server`; fica como evolução. |
| D2. Quem aplica | **O servidor MCP do ez-ai, antes de cada `tools/call`, nas ferramentas dele e da base.** Garantia: imposta pelo ez-ai nesse servidor; servidor MCP de terceiros continua com a garantia do ambiente ([ADR-0016](0016-governanca-por-nivel-de-enforcement.md)). | Prometer para qualquer MCP: recusada, o ez-ai não intermedia servidores de terceiros e isso seria falsa promessa. |
| D3. Arquivo ausente, inválido ou ilegível | **Ausente = sem regras. Inválido ou ilegível = falha fechada: nenhuma ferramenta roda e a mensagem diz o erro.** | Ignorar o arquivo quebrado: recusada, um erro de digitação desligaria a proteção em silêncio. |
| D4. Como casar o valor | **Glob com `*` e `?`, sem regex, sobre o valor cru e sobre o valor normalizado (`\` vira `/`, `./` e `..` resolvidos); a exceção só vale se as duas formas estiverem nela.** Impacto: `docs/../segredo/a.md` não escapa de uma regra sobre `segredo/*`. | Casar só o texto cru: recusada, `..` e barra invertida furariam a regra. Regex do usuário: recusada, risco de ReDoS (laço de regex que trava). |
| D5. `require-approval` | **Recusa com a orientação para a pessoa rodar o comando na CLI; agente não aprova.** | Aprovação dentro do MCP: recusada, o agente poderia aprovar a si mesmo ([ADR-0041](0041-log-travado-gravacao-atomica-e-reparo.md)). |

## Decisão
Aplicar D1 a D5. Formato: `{ "mcpPolicyVersion": 0, "rules": [{ "id", "effect", "tool", "param", "patterns", "except"?, "reason" }] }`. O efeito mais forte entre as regras que casam vence. `warn` executa e acrescenta uma linha de aviso no início da resposta.

## Consequências
- Positivas: o projeto limita o que agentes fazem pelo MCP do ez-ai com uma regra legível; proteção que falha fechada.
- Custos: mais um arquivo de configuração; só vale no servidor do ez-ai.
- Riscos aceitos: o agente pode acessar o mesmo arquivo por outro caminho (a CLI, o shell do ambiente); a regra não substitui a policy do ambiente. Valor não textual (objeto, lista) não casa e portanto passa. Quem apaga ou edita `.harness/mcp-policy.json` desliga a proteção: o ez-ai não o protege sozinho (use deny de escrita do ambiente e revisão de PR).

## Revisão de segurança
Agente `seguranca`, 2026-12-19: nenhum alto; dois médios e quatro baixos, todos tratados no mesmo PR.
- **Omitir o parâmetro** escapava (`map` sem `folder` lista tudo): campo opcional `matchMissing` trata o ausente como valor vazio.
- **Grafias que o Windows iguala** (`SEGREDO/`, `segredo./`, `segredo /`, Unicode não-NFC): a forma normalizada passa a ser NFC, minúscula, sem ponto e espaço no fim de cada trecho.
- **Valor enorme (DoS):** acima de 4096 caracteres a regra que o alcança é aplicada sem comparar (falha fechada).
- **Nome da ferramenta sem escape na recusa:** agora escapado.
- **Apagar o arquivo desliga a proteção:** risco aceito abaixo; a imposição de escrita fica com o ambiente (deny de escrita em `.harness/mcp-policy.json`) e o CI.
- **Linha no modelo de ameaças:** adicionada (E9).

## Em aberto
Levar `mcp-param` para a policy v0 em quatro níveis (organização e pacote). A auditoria das recusas no log e a mesma policy para as ferramentas nativas do Claude Code (Bash, Edit, Write) entraram no [ADR-0062](0062-guarda-das-ferramentas-nativas-do-ambiente.md).
