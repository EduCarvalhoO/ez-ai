# ADR-0062: Guarda das ferramentas nativas do ambiente (Bash, Edit, Write)

> Status: Aceito · Data: 2026-12-22 · Relacionados: [ADR-0044](0044-policy-por-parametro-de-ferramenta-mcp.md), [ADR-0016](0016-governanca-por-nivel-de-enforcement.md), [ADR-0058](0058-pacotes-fora-do-git-do-cliente-e-configuracao-em-yaml.md), [ADR-0041](0041-log-travado-gravacao-atomica-e-reparo.md)

## Contexto
Em teste real no Claude Code, o EZProof barrou a sessão com pacote adulterado e impediu a IA de abrir o `.env` pelas ferramentas do EZProof (MCP). Faltavam dois pontos: (1) comandos e edições que a IA faz direto no Claude Code (Bash, Edit, Write) só dependiam das permissões do próprio ambiente; (2) a recusa do MCP não ia para o log encadeado (item já listado como em aberto no ADR-0044).

## Alternativas
| Tema | Opção escolhida | Descartadas |
|---|---|---|
| D1. Como barrar Bash/Edit/Write | **Um hook `PreToolUse` oficial (`ezproof hook guard`) que lê a policy e nega com saída 2, fechado em caso de erro e com timeout, mais `permissions.deny` gerado no `.claude/settings.json`.** Impacto: duas travas independentes (a do EZProof e a do ambiente). | Só `permissions.deny`: recusada, o ambiente casa por prefixo e não normaliza `..`, `\`, caixa nem aspas. Só hook: recusada, uma falha do hook deixaria sem a segunda trava. |
| D2. Onde mora a regra | **Mesmo arquivo da policy do MCP (`.harness/mcp-policy.json`, seção `mcp` do `ezproof.policy.yaml`): `tool` = nome da ferramenta do ambiente (`Bash`), `param` = campo (`command`, `file_path`).** Impacto: um formato só, um validador só, sem schema novo. | Arquivo novo: recusada, duplicaria formato e revisão. |
| D3. Desvios por grafia e caminho | **Mesmo casamento do ADR-0044 (cru e normalizado: `..`, `\`, NFC, caixa, ponto e espaço no fim), mais o caminho relativo à raiz do projeto e, para `Bash`, o comando com espaços colapsados e sem aspas, crase e barra invertida.** | Casar só o texto cru: recusada, `r""m -rf` e `src/../.env` furariam. |
| D4. Arquivos de governança | **Regras fixas, sempre ligadas: Edit, Write, MultiEdit e NotebookEdit não mexem em `.harness/*.yaml`, `.harness/*.json` (layout novo e antigo), `.harness/audit/`, `.harness/packages/`, `.claude/settings*.json` e `node_modules/ezproof/` (o executável do próprio hook). No shell (Bash, PowerShell, Monitor), qualquer subcomando que cita esses arquivos ou as pastas `.claude` e `.harness` e não é só leitura (`cat`, `ls`, `git diff`, a própria CLI `ezproof`...) é barrado.** Isso fecha o risco aceito no ADR-0044 (a IA apagar a policy). | Deixar à policy do projeto: recusada, quem escreve a policy esqueceria. |
| D5. Falha | **Fechada: entrada ilegível, ferramenta sem nome, entrada acima de 8 MB, policy inválida, erro interno, `ezproof` ausente ou demora acima de 25 s barram.** | Falha aberta: recusada, um erro desligaria a proteção em silêncio. |
| D6. Registro | **Novo tipo de evento `tool-denied` (origem `hook` ou `mcp`, ferramenta, efeito, ids das regras), sem o valor dos parâmetros, que pode ser segredo.** | Reusar `policy-decision`: recusada, é por pacote. Gravar o comando: recusada, vazaria segredo no log. |

## Decisão
Aplicar D1 a D6. O `setup` e o `apply` (via `manterArranque`) instalam o hook com `matcher` `Bash|PowerShell|Monitor|Edit|MultiEdit|Write|NotebookEdit|Read|Grep|Glob` e acrescentam ao `permissions.deny` (só acrescentam, nunca apagam) os arquivos protegidos e cada regra `deny` sem `except` que o Claude Code sabe expressar. `require-approval` também barra e manda a pessoa rodar no terminal.

## Consequências
- Positivas: o que a policy proíbe vale para as ferramentas do Claude Code, e toda recusa (hook e MCP) fica no log encadeado, visível em `audit` e na evidência.
- Custos: dois processos `node` por chamada de ferramenta (o lançador e a CLI), cerca de 0,4 s por chamada medido no Windows; ponto de entrada mais leve fica como melhoria. Evento novo no schema do log (`tool-denied`), que leitores antigos não conhecem.
- Riscos aceitos: o texto de um comando de shell não se fecha por padrão (`$(...)`, variáveis, base64, script que escreve o arquivo): vale como barreira de erro e de IA descuidada, não contra um adversário determinado; contra isso valem o ambiente (`permissions.deny`, sandbox) e o CI. Servidores MCP de terceiros (`mcp__*`) não passam pelo hook, e symlink ou junction que aponte para fora não é resolvido (o `permissions.deny` do Claude Code confere o alvo, o hook não). O `onFailure: "block"` pede Claude Code 2.1.295 ou mais novo; antes, `node` ausente ou estouro do limite do hook deixa passar. O `permissions.deny` só ganha entradas (regra tirada da policy continua negando até a pessoa apagar a linha) e só é atualizado em `setup`/`apply`. Regras com `except` ou padrão que o Claude Code não diz valem só no hook (o `apply` avisa quais). Só o Claude Code tem hook `PreToolUse`: Copilot, Gemini e `AGENTS.md` seguem só por instrução e CI. A policy do ambiente pode ser editada à mão pela pessoa (é o desenho).

## Em aberto
Policy por parâmetro em quatro níveis (organização e pacote) e `ask` do Claude Code para `require-approval`.
