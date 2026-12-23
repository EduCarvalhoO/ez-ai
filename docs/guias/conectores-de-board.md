# Conectores de board: Azure DevOps e Jira

> Status: Vivo · Atualizado: 2026-12-23 · Relacionados: [ADR-0064](../adr/0064-conectores-de-board.md), [pacotes da empresa](pacotes-da-empresa.md)

O EZProof liga o agente ao board da empresa para ele ler e preencher atividades **no padrão da empresa**. Nada de segredo vai para o Git.

## Roteiro rápido (5 minutos, sem termos técnicos)
**Azure DevOps (o mais comum)**
1. Abra o terminal na pasta do projeto e rode: `npx ezproof board connect azure-devops --org <nome da sua organização> --area "<nome do projeto>"`. O nome da organização é o que aparece em `dev.azure.com/<organização>`.
2. Digite a frase que o terminal pedir (`conectar azure-devops`). Isso garante que foi uma pessoa, não o agente.
3. Para entrar com a conta Microsoft, deixe como está. Se a empresa exige token pessoal (PAT), crie um em *User settings > Personal access tokens* com permissão de ler e escrever **Work Items**, guarde em uma variável de ambiente (ex.: `ADO_TOKEN`, valor = `email:token` em base64) e rode o comando de novo com `--token-env ADO_TOKEN`. O valor do token nunca é gravado no projeto.
4. Reabra o Claude Code e confira com `npx ezproof board status` (deve listar o board, sem avisos).
5. Diga ao agente: "aprenda o padrão do board". Ele faz poucas perguntas (quais campos são obrigatórios, como escrever o título, exemplos) e salva um rascunho em `padrao-do-board/`.

**Jira Cloud**
1. Rode: `npx ezproof board connect jira --org https://<empresa>.atlassian.net --area <CHAVE-DO-PROJETO>` e digite `conectar jira`.
2. Abra o Claude Code, digite `/mcp`, escolha o servidor do Jira e faça o login da Atlassian no navegador. Não existe token para configurar.
3. Rode `npx ezproof board status` e peça: "aprenda o padrão do board".

**Depois (Gestor):** confira o texto do rascunho, rode `package new`, `package add`, `package check` e publique (seção 4). A aba **Conexões** do painel da empresa mostra quem conectou qual board, depois do envio da auditoria ao hub.

## 1. Conectar (uma pessoa, num terminal)
O comando pede que você digite `conectar <board>`; agente e CI não conseguem. No Windows nativo ele grava `cmd /c npx` para o servidor do Azure DevOps.
```bash
# Azure DevOps: login Microsoft no navegador (sem token)
npx ezproof board connect azure-devops --org <organização> --area "<projeto>"
# Azure DevOps com token pessoal (PAT): só o NOME da variável
npx ezproof board connect azure-devops --org <organização> --token-env ADO_TOKEN
# Jira Cloud: login da Atlassian (OAuth), feito no Claude Code com /mcp
npx ezproof board connect jira --org https://<empresa>.atlassian.net --area <CHAVE>
```
Esperado: `Gravei .harness/board.json, .mcp.json e .claude/settings.json.` Use `--dry-run` para ver sem gravar. Jira não usa `--token-env`. Com PAT, defina a variável com o base64 de `email:pat` e reabra o Claude Code.

## 2. O que o agente pode fazer
| Tipo | Exemplos | Regra |
|---|---|---|
| Leitura | ver item, listar campos, comentários, buscar | liberada |
| Escrita | criar, atualizar, comentar, ligar itens | o Claude Code pergunta antes de cada uma |
| Bloqueada (Jira) | apagar, criar/alterar projeto, sprint ou tela | negada |

No Azure DevOps 2.x as ferramentas são consolidadas (`wit_work_item_write` etc., com a operação num parâmetro): escrever pede confirmação e **desvincular item é bloqueado** pela guarda (ela confere o parâmetro `action`; depende do hook, `ezproof install`, e `board status` avisa se faltar). Não existe ferramenta de apagar item nessa versão. Remover um campo (`op: remove`) só pede confirmação.

`ezproof board status` mostra o que está ligado.

## 3. Aprender o padrão da empresa
Peça ao agente: "aprenda o padrão do board". Ele faz as perguntas (`ezproof board pattern questions`), lê 1 ou 2 itens bem preenchidos e salva um **rascunho** em `padrao-do-board/<nome>/` (`ez_board_padrao_salvar`, ou `ezproof board pattern save --from padrao.json`). Formato do `padrao.json`: `board`, `name`, `types[]` (`type`, `fields[]` com `name`, `required`, `rule`, `example`) e `notes[]`. Texto com cara de segredo é recusado.

## 4. Publicar para o resto da empresa (Gestor)
Conferido de ponta a ponta com dados de exemplo (conectar, salvar o padrão, `package new`, `package add --type skill`, `package check` terminando em PRONTO); a publicação no GitHub e a instalação pelo próximo dev seguem o guia de pacotes.
O rascunho **não está publicado**. O Gestor confere o texto e usa o fluxo de [pacotes da empresa](pacotes-da-empresa.md): `ezproof package add <pasta-do-pacote> padrao-do-board/<nome>`, `package check`, `package sign` e sobe no hub/catálogo (recurso do plano Empresa). Os próximos devs instalam o pacote e o agente já preenche no padrão. Aprovar o pacote exige terminal real e a frase de confirmação (ADR-0060).

## Problemas comuns
- Os comandos `board` e o evento `board-connected` só existem a partir da `0.1.0-beta.1` (a `beta.0` do npm não tem). O hub (`@ezproof/empresa`) precisa estar nessa versão ou mais nova ANTES dos devs: uma versão antiga que lê o evento acusa "log de auditoria quebrado". Se isso acontecer, **não rode `ezproof audit repair`** (ele selaria eventos legítimos): atualize o ezproof e o hub.
- `servidor "ezproof-..." diferente do oficial`: há uma entrada antiga no `.mcp.json`; remova-a à mão.
- Azure DevOps remoto (`mcp.dev.azure.com`) não funciona no Claude Code hoje; usamos o servidor local oficial.
- Já existe rascunho com o mesmo nome: o EZProof não sobrescreve; apague a pasta `padrao-do-board/<nome>` ou use outro `name`.
- Trocar de board ou de variável de token: rode `board connect` de novo; a entrada antiga que o EZProof gerou é substituída.
- Jira: confira os nomes das ferramentas com `/mcp` no Claude Code após o login; se a Atlassian renomeou alguma, ela cai no comportamento padrão (pergunta).
