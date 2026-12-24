# Configuração em YAML e pacotes fora do Git

> Status: Vivo · Atualizado: 2026-12-22 · Relacionados: [ADR-0058](../adr/0058-pacotes-fora-do-git-do-cliente-e-configuracao-em-yaml.md), [pacotes da empresa](pacotes-da-empresa.md), [quickstart](quickstart.md)

## Quando usar
Para saber quais arquivos do EZProof vão para o Git do projeto, como um clone novo baixa os pacotes e como ver as notas de versão ou voltar uma versão.

## Pré-requisitos
- `ezproof` instalado (devDependency ou global) e Git com login no GitHub quando o pacote vem de repositório privado (`gh auth login` e `gh auth setup-git`).

## Passos
1. **O que fica no Git:** `.harness/ezproof.yaml` (pacotes, origens, ambientes), `.harness/ezproof.policy.yaml` (governança; se existir), `.harness/ezproof.lock.json` (não edite) e os arquivos compartilhados (`.claude/settings.json`, `.mcp.json`, `AGENTS.md`). O que o EZProof baixa ou gera fica num bloco `# >>> ezproof` do `.gitignore`: `.harness/packages/`, `cache/`, `evidence/` (relatórios), `usage/` (consumo), `evals/`, `learn/`, `state/` (visão derivada do log) e `catalog-seen.json` (último catálogo visto nesta máquina), além dos arquivos projetados. O log `.harness/audit/` tem `.gitignore` próprio. `.harness/local/` (suas customizações) continua no Git. O `setup` cria o bloco logo depois do `init`, mesmo com aprovação de pacote pendente, e `setup`/`apply` acrescentam as linhas novas em projeto existente (arquivo já versionado não é apagado: rode `git rm -r --cached <pasta>` à mão).
2. **Projeto novo:** na pasta do projeto, `ezproof setup`. Resultado esperado: `.harness/ezproof.yaml` criado, pacotes baixados e o bloco no `.gitignore`.
3. **Clone de projeto que já usa o EZProof:** `ezproof setup` (ou `ezproof install`). Baixa só o que o lockfile trava, confere o hash e projeta nos ambientes. No Claude Code isso também acontece sozinho ao abrir a sessão; se faltar pacote no pedido, a IA não trabalha até baixar.
4. **Conferir sem baixar:** `ezproof ensure` (sem rede) ou `ezproof doctor`.
5. **Atualizar:** `ezproof update` mostra as notas de versão (CHANGELOG.md do pacote) e a diferença de permissões; leve o lockfile novo num PR. Com `autoUpdate: notify` o EZProof só avisa que há versão nova.
6. **Voltar uma versão:** `ezproof rollback <login/pacote>` lista as versões; `ezproof rollback <login/pacote> --to 1.2.0` volta (e fixa a versão na configuração; edite `version` para voltar a acompanhar um intervalo).
7. **Projeto antigo (JSON, pacotes no Git):** `ezproof migrate --dry-run`, depois `ezproof migrate`; siga o passo a passo impresso (`git rm -r --cached ...` e commit).
8. **CI:** rode `ezproof install` antes de `ezproof validate --ci`, com token de leitura do repositório de pacotes.

## Verificação
`ezproof doctor` mostra `ok pacotes baixados e iguais ao lockfile`; `git status` não lista `.harness/packages/` nem os arquivos projetados.

## Problemas comuns
| Sintoma | Causa | Solução |
|---|---|---|
| Pedido barrado: "os pacotes não estão baixados" | Clone novo, sem rede ou sem login no repositório de pacotes | `ezproof install`; se for repositório privado, `gh auth login` e `gh auth setup-git` |
| `install`: "não cabe no intervalo" | `version` da configuração mudou sem atualizar o lockfile | `ezproof update` e revise o diff |
| `install`: "já existe e não é deste pacote" | Arquivo projetado antigo diferente | Apague o arquivo ou rode `ezproof install --force` (a cópia vai para `.harness/local/`) |
| `migrate`: "o YAML novo já tem esta seção" | Seção em JSON e em YAML com conteúdos diferentes | Escolha um e apague o outro; nada foi apagado pelo EZProof |
| Copilot/Gemini/Cursor/Codex não barram o pedido | Só o Claude Code tem hook que bloqueia | A instrução pede `ezproof ensure`; a trava real é o CI |
