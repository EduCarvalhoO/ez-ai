# Conectores de board: Azure DevOps e Jira

> Status: Vivo · Atualizado: 2026-12-23 · Relacionados: [ADR-0064](../adr/0064-conectores-de-board.md), [pacotes da empresa](pacotes-da-empresa.md)

O EZProof liga o agente ao board da empresa para ele ler e preencher atividades **no padrão da empresa**. Nada de segredo vai para o Git.

## 1. Conectar (uma pessoa, num terminal)
```bash
# Azure DevOps: login Microsoft no navegador (sem token)
npx ezproof board connect azure-devops --org <organização> --area "<projeto>"
# Azure DevOps com token pessoal (PAT): só o NOME da variável
npx ezproof board connect azure-devops --org <organização> --token-env ADO_TOKEN
# Jira Cloud: login da Atlassian (OAuth), feito no Claude Code com /mcp
npx ezproof board connect jira --org https://<empresa>.atlassian.net --area <CHAVE>
```
Esperado: `Gravei .harness/board.json, .mcp.json e .claude/settings.json.` Use `--dry-run` para ver sem gravar. Com PAT, defina a variável com o base64 de `email:pat` e reabra o Claude Code.

## 2. O que o agente pode fazer
| Tipo | Exemplos | Regra |
|---|---|---|
| Leitura | ver item, listar campos, comentários, buscar | liberada |
| Escrita | criar, atualizar, comentar, ligar itens | o Claude Code pergunta antes de cada uma |
| Bloqueada | apagar, desligar vínculo, criar/alterar projeto, sprint ou tela | negada |

`ezproof board status` mostra o que está ligado.

## 3. Aprender o padrão da empresa
Peça ao agente: "aprenda o padrão do board". Ele faz as perguntas (`ezproof board pattern questions`), lê 1 ou 2 itens bem preenchidos e salva um **rascunho** em `.harness/board/rascunho/<nome>/` (`ez_board_padrao_salvar`, ou `ezproof board pattern save --from padrao.json`). Formato do `padrao.json`: `board`, `name`, `types[]` (`type`, `fields[]` com `name`, `required`, `rule`, `example`) e `notes[]`. Texto com cara de segredo é recusado.

## 4. Publicar para o resto da empresa (Gestor)
O rascunho **não está publicado**. O Gestor confere o texto e usa o fluxo de [pacotes da empresa](pacotes-da-empresa.md): `ezproof package add <pasta-do-pacote> .harness/board/rascunho/<nome>`, `package check`, `package sign` e sobe no hub/catálogo (recurso do plano Empresa). Os próximos devs instalam o pacote e o agente já preenche no padrão. Aprovar o pacote exige terminal real e a frase de confirmação (ADR-0060).

## Problemas comuns
- `servidor "ezproof-..." diferente do oficial`: há uma entrada antiga no `.mcp.json`; remova-a à mão.
- Azure DevOps remoto (`mcp.dev.azure.com`) não funciona no Claude Code hoje; usamos o servidor local oficial.
