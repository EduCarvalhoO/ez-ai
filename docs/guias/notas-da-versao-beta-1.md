# Notas da versão 0.1.0-beta.1

> Status: Vivo · Atualizado: 2026-12-23 · Relacionados: [checklist de release](checklist-de-release.md), [manual do usuário](manual-do-usuario.md), [quickstart](quickstart.md)

Segunda versão beta do EZProof. A beta.0 só preparou o pacote; esta é a primeira pensada para quem vai usar no dia a dia. Em linguagem simples:

## Ficou mais fácil de usar
- **Ajuda por camadas:** `ezproof` sem argumentos mostra o essencial; `ezproof help --all` mostra tudo; `ezproof <comando> --help` explica um comando. Comando digitado errado sugere o certo (`delete` → `remove`).
- **Erros que dizem o que fazer:** item de workflow inválido mostra o formato e exemplos; resultados também aceitam português (`verificado`, `falhou`); aprovação pendente explica quem aprova e como; `rollback` sem nome orienta.
- **`doctor` com resumo final** e avisos sem jargão interno; `list` com legenda e mensagem quando não há pacote.
- **`ezproof explain gates`:** glossário das etapas E0–E5 e dos portões G0–G3 (quem aprova o quê).
- **`ezproof workflow pending` ("Aguardando você"):** mostra os itens que esperam sua aprovação (G1/G3) com o comando exato. Só lê; aprovar continua sendo decisão de pessoa em terminal real.
- **`profile ask`:** assistente de perguntas para a ficha do projeto (só em terminal real; sem terminal, use as flags `--scale`, `--performance`, `--availability`, `--architecture`).
- **`cost`, `knowledge`, `package new` e `evidence verify`** ensinam o próximo passo quando não há dado, e `evidence verify` diz o escopo do que foi conferido.

## Novidades
- **`ezproof uninstall`:** tira o EZProof do projeto antes do `npm rm`. Só pessoa em terminal real, digitando a confirmação; mostra o plano antes (`--dry-run` para só ver); guarda cópia em `.ezproof-backup/` (ignorada pelo Git); preserva o log de auditoria e sua pasta `.harness/local/`. Recusa projeto com policy da organização ou pacotes não baixados (rode `ezproof install` antes). O hook de segurança continua fail-closed (ADR-0058).
- **Relatório de evidência** conta só as aprovações de pessoa (G1/G3), diferenciando aprovada e reprovada.
- **Guarda das ferramentas nativas do Claude Code** (Bash/Edit/Write) com log das recusas.
- **Conectores de board (Azure DevOps e Jira)** e padrão da empresa como rascunho de pacote (ADR-0064); evento `board-connected` no log; bloqueio de desvincular item no Azure DevOps.
- **Regras ISO 27001 e SOC 2 e OWASP agentic** entregues por espelho do servidor de licenças (exige licença).

## Limites conhecidos
- macOS está com os testes de CI suspensos temporariamente.
- O log de auditoria detecta edição no meio, mas não a remoção das últimas linhas (assinatura do log vem depois).
- O mapa de controles ISO/SOC 2/OWASP é rascunho sem revisão de auditor.

## Para publicar (só você, Eduardo)
Passos em [checklist-de-release.md](checklist-de-release.md). Resumo: 1) mesclar este PR e depois `develop` → `main`; 2) conferir `npm view ezproof` (nome reservado) e o trusted publisher; 3) criar a tag `v0.1.0-beta.1` na `main` (dispara o workflow `release-npm.yml`, com aprovação sua no ambiente `release`); 4) conferir `npm view ezproof` e `npx ezproof --version` numa pasta nova.
