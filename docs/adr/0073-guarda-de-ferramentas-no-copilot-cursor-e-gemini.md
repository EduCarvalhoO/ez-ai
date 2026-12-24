# ADR-0073: Guarda de ferramentas no Copilot, no Cursor e no Gemini CLI

> Status: Aceito · Data: 2026-12-24 · Relacionados: [ADR-0062](0062-guarda-das-ferramentas-nativas-do-ambiente.md), [ADR-0016](0016-governanca-por-nivel-de-enforcement.md), [ADR-0055](0055-sdd-com-principios-analise-e-mais-ambientes.md), [spike do Copilot](../arquitetura/spike-enforcement-copilot.md), [matriz de capacidades](../arquitetura/matriz-de-capacidades.md)

## Contexto
O [ADR-0062](0062-guarda-das-ferramentas-nativas-do-ambiente.md) criou o hook `ezproof hook guard`, que barra comandos e edições proibidos pela policy, mas só no Claude Code. Eduardo aprovou (2026-12-24) levar a mesma barreira ao GitHub Copilot, ao Cursor e ao Gemini CLI. Nenhuma das três IAs está instalada no PC de desenvolvimento, então o teste real (spike) ainda não foi feito: o código entra agora, o nível de cada IA fica **"só orienta"** na matriz e só sobe para "bloqueia" depois do teste real.

## Alternativas
| Tema | Recomendada | Impacto no projeto | Outras formas e por que não |
|---|---|---|---|
| D1. Núcleo da decisão | **Um só núcleo (`executarGuarda`) e uma camada fina que traduz a entrada e a saída de cada IA.** | A policy, as regras fixas e o log são os mesmos nas quatro IAs; corrigir uma regra corrige todas. | Um guard por IA: recusada, quatro cópias da regra divergiriam. |
| D2. Como cada IA chama | **`ezproof hook guard <ia>` (copilot, cursor, gemini); sem nome continua Claude Code.** O hook de cada IA chama o lançador `.harness/guard.cjs`, que acha o `ezproof` e roda a CLI. | Hook antigo do Claude Code segue igual. Nome de IA desconhecido barra. | Um comando por IA (`guard-copilot`): recusada, polui a CLI. Comando inline no JSON de cada IA: recusada, o quoting de `node -e` muda entre bash, PowerShell e cmd; um arquivo `.cjs` roda igual no Windows, no macOS e no Linux. |
| D3. Falha | **Fechada, como no ADR-0062:** o lançador sai com 2 se não achar o `ezproof`, se der erro ou passar de 25 s; no Cursor o hook leva `failClosed: true`. Saída: código 2 e o motivo no erro padrão (valem nas três) e, no Copilot e no Cursor, também o JSON de decisão. | Erro não desliga a proteção em silêncio. | Falhar aberto: recusada. Limite: o **Gemini CLI falha aberto** em erro do processo que não seja a saída 2; isso é da ferramenta, fica dito na matriz. |
| D4. Registro | **O evento `tool-denied` ganha o campo opcional `environment` (claude-code, copilot, cursor, gemini-cli), sem o valor dos parâmetros.** O painel de valor usa esse campo para contar barrados por IA. | Leitores antigos que validam o schema estrito do evento rejeitam o campo novo (mesmo custo já aceito no ADR-0062). | Evento por IA: recusada, multiplica tipos. Sem o campo: recusada, não dá para saber qual IA foi barrada. |
| D5. Ambiente Cursor | **Novo ambiente `cursor` (só instala a guarda); o apelido `--environments cursor` liga `agents-md` e `cursor`.** | Quem já usava `cursor` continua recebendo o AGENTS.md. | Manter o apelido só para `agents-md`: recusada, não haveria como ligar a guarda. |
| D6. Proteção dos arquivos | **A IA não edita nem apaga `.harness/guard.cjs`, `.github/hooks/*.json`, `.cursor/hooks.json` e `.gemini/settings.json`** (regras fixas, também no shell). | Fecha o desvio mais simples: a IA apagar o próprio hook. | Deixar à policy: recusada, a pessoa que escreve a policy esqueceria. |
| D8. Nome e campos da ferramenta | **A tradução não confia no nome nem em um campo só:** confere todos os valores de comando e de caminho da chamada (listas, objetos aninhados e os cabeçalhos de um patch), classifica a ferramenta pelo nome e manda cada valor pelas mesmas regras. Ferramenta de arquivo ou shell conhecida sem o campo é barrada. | Um modelo não passa por ferramenta com nome novo nem por campo-isca. | Lista fechada de nomes: recusada, cada versão da IA cria nomes novos e o desconhecido passaria. |
| D7. Nível na matriz | **"Só orienta" nas três até o teste real; "bloqueia" só com prova** ([ADR-0016](0016-governanca-por-nivel-de-enforcement.md)). | O produto não promete o que não mediu. | Declarar "bloqueia" pela documentação: recusada, o formato dos hooks muda entre versões e não foi testado. |

## Decisão
Aplicar D1 a D7. O `setup` e o `apply` (via `manterArranque`) gravam o lançador e o hook de cada IA ligada em `environments`: `.github/hooks/ezproof.json` (arquivo inteiro nosso), `.cursor/hooks.json` e `.gemini/settings.json` (mesclados, sem tocar no que é de outros donos). O `uninstall` tira só o que é nosso.

## Consequências
- Positivas: a policy do projeto vale para as quatro IAs que têm hook; toda recusa fica no log encadeado com a IA de origem.
- Limites que o produto precisa dizer ([guia de segurança](../guias/seguranca-para-usuarios.md)): a pessoa pode apagar o hook local (a trava que ninguém desliga é a regra de empresa, fora deste escopo); ferramentas internas do Cursor que não passam pelos hooks ficam sem evento; o Gemini falha aberto em erro do processo; nomes e campos das ferramentas de cada IA foram lidos na documentação e podem diferir (por isso o spike); o shell segue sendo guardado por texto (ADR-0062).
- O comando do hook é relativo (`node .harness/guard.cjs <ia>`): roda certo quando a IA executa o hook na raiz do projeto (a verificar no spike, G7). Fora dela o `node` sai com 1 sem carregar o lançador: no Cursor o `failClosed` barra, no Gemini a chamada passa (falha aberta, limite da ferramenta).
- O shell é conferido por texto (ADR-0062); as pastas `.cursor` e `.gemini` só contam como alvo inteiras ou nos arquivos do hook, para não barrar código como `conn.cursor()`.
- Custos: um processo `node` por chamada de ferramenta nas outras IAs (cerca de 0,4 s no Windows no Claude Code).

## Em aberto
Spike real de cada IA (Copilot no VS Code e no CLI, Cursor, Gemini CLI): formato de entrada, nomes de ferramenta, saída que realmente barra, tempo esgotado. Cada resultado atualiza a matriz e, se mudar o nível, este ADR.
