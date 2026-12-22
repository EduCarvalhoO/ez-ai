# Configuração em YAML e pacotes fora do Git

> Status: Vivo · Atualizado: 2026-12-22 · Relacionados: [ADR-0058](../adr/0058-pacotes-fora-do-git-do-cliente-e-configuracao-em-yaml.md), [pacotes da empresa](pacotes-da-empresa.md), [quickstart](quickstart.md)

## Quando usar
Para saber quais arquivos do ez-ai vão para o Git do projeto, como um clone novo baixa os pacotes e como ver as notas de versão ou voltar uma versão.

## Pré-requisitos
- `ez-ai` instalado (devDependency ou global) e Git com login no GitHub quando o pacote vem de repositório privado (`gh auth login` e `gh auth setup-git`).

## Passos
1. **O que fica no Git:** `.harness/ez-ai.yaml` (pacotes, origens, ambientes), `.harness/ez-ai.policy.yaml` (governança; se existir), `.harness/ez-ai.lock.json` (não edite) e os arquivos compartilhados (`.claude/settings.json`, `.mcp.json`, `AGENTS.md`). O que o ez-ai baixa ou gera fica num bloco `# >>> ez-ai` do `.gitignore`.
2. **Projeto novo:** na pasta do projeto, `ez-ai setup`. Resultado esperado: `.harness/ez-ai.yaml` criado, pacotes baixados e o bloco no `.gitignore`.
3. **Clone de projeto que já usa o ez-ai:** `ez-ai setup` (ou `ez-ai install`). Baixa só o que o lockfile trava, confere o hash e projeta nos ambientes. No Claude Code isso também acontece sozinho ao abrir a sessão; se faltar pacote no pedido, a IA não trabalha até baixar.
4. **Conferir sem baixar:** `ez-ai ensure` (sem rede) ou `ez-ai doctor`.
5. **Atualizar:** `ez-ai update` mostra as notas de versão (CHANGELOG.md do pacote) e a diferença de permissões; leve o lockfile novo num PR. Com `autoUpdate: notify` o ez-ai só avisa que há versão nova.
6. **Voltar uma versão:** `ez-ai rollback <login/pacote>` lista as versões; `ez-ai rollback <login/pacote> --to 1.2.0` volta (e fixa a versão na configuração; edite `version` para voltar a acompanhar um intervalo).
7. **Projeto antigo (JSON, pacotes no Git):** `ez-ai migrate --dry-run`, depois `ez-ai migrate`; siga o passo a passo impresso (`git rm -r --cached ...` e commit).
8. **CI:** rode `ez-ai install` antes de `ez-ai validate --ci`, com token de leitura do repositório de pacotes.

## Verificação
`ez-ai doctor` mostra `ok pacotes baixados e iguais ao lockfile`; `git status` não lista `.harness/packages/` nem os arquivos projetados.

## Problemas comuns
| Sintoma | Causa | Solução |
|---|---|---|
| Pedido barrado: "os pacotes não estão baixados" | Clone novo, sem rede ou sem login no repositório de pacotes | `ez-ai install`; se for repositório privado, `gh auth login` e `gh auth setup-git` |
| `install`: "não cabe no intervalo" | `version` da configuração mudou sem atualizar o lockfile | `ez-ai update` e revise o diff |
| `install`: "já existe e não é deste pacote" | Arquivo projetado antigo diferente | Apague o arquivo ou rode `ez-ai install --force` (a cópia vai para `.harness/local/`) |
| `migrate`: "o YAML novo já tem esta seção" | Seção em JSON e em YAML com conteúdos diferentes | Escolha um e apague o outro; nada foi apagado pelo ez-ai |
| Copilot/Gemini/Cursor/Codex não barram o pedido | Só o Claude Code tem hook que bloqueia | A instrução pede `ez-ai ensure`; a trava real é o CI |
