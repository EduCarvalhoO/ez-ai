# Quickstart: instalar o ez-ai num projeto

> Status: Estável · Atualizado: 2026-12-20 · Relacionados: [criar pacotes](criar-pacotes.md), [versionamento](versionamento-e-compatibilidade.md), [guia do aprovador](guia-do-aprovador.md), [prova manual no Claude Code e no Copilot](prova-manual-claude-code-e-copilot.md)

## Quando usar
Primeira vez no ez-ai: você quer adicionar um pacote de agentes e regras a um projeto seu, em cerca de 5 minutos.

## Pré-requisitos
- Node (ambiente que executa JavaScript fora do navegador) 22.12 ou mais novo, e Git.
- Claude Code e/ou GitHub Copilot no VS Code.

## Passos
1. Na pasta do projeto: `npx ez-ai init --environments claude-code,copilot`. Cria `.harness/config.json` (sem tocar em nada mais).
2. Adicione o pacote oficial `workflow-feature` (workflow de feature com gates e quatro agentes): `npx ez-ai add https://github.com/educarvalhoo/workflow-feature --range "^0.10.0"`. A origem precisa estar em `allowedSources` do `config.json`. O repositório e a tag `v0.10.0` estão publicados e assinados; se preferir não usar a rede, copie a pasta para dentro do projeto e use `npx ez-ai add local:<pasta>`.
3. Veja o que vai mudar: `npx ez-ai plan`. Mostra um resumo por componente (linhas novas e removidas), os arquivos que irão para cada ambiente e as permissões. `--details` mostra o texto completo. Se algum item exige aprovação própria, o `plan` já mostra os `--approve <id>` para colar no `apply`.
4. Aplique: `npx ez-ai apply`. Se o pacote pede permissões novas, aprove com `--accept-permissions` depois de ler a lista.
5. Confira: `npx ez-ai list` (pacotes e nível de confiança) e `npx ez-ai doctor` (saúde da instalação).
6. Antes de abrir PR: `npx ez-ai validate`. No CI use `validate --ci`.

Dica: `--dry-run` em qualquer comando mostra o efeito sem gravar.

## Uma sessão completa de workflow
Cada feature é um "item" (aqui `f-soma`). Cada etapa e cada gate é registrado com o agente que o fez; o estado vem do log de auditoria, não da memória de ninguém. As etapas E0, E2 e E5 são opcionais: depois da E1 vale a E2 ou, pulando-a, o G0 direto (a E2 fica anotada como ignorada, nunca como aprovada).

```bash
npx ez-ai workflow step f-soma E1 executado --agent arquiteto
npx ez-ai workflow step f-soma G0 verificado --agent revisor
npx ez-ai workflow step f-soma G1 verificado --agent eduardo
npx ez-ai workflow step f-soma E3 executado --agent implementador
npx ez-ai workflow step f-soma G2 verificado --agent revisor
npx ez-ai workflow step f-soma E4 verificado --agent revisor
npx ez-ai workflow step f-soma E5 executado --agent implementador
npx ez-ai workflow step f-soma G3 verificado --agent eduardo
npx ez-ai workflow status f-soma
```
G1 e G3 são decisões de pessoa: pela CLI só funcionam num terminal interativo, e o ez-ai pede que você digite o nome do item (`f-soma`) para confirmar. Sem terminal (agente, script, CI) o comando é recusado e nada é gravado; na IDE, use o clique ([ADR-0045](../adr/0045-aprovacao-de-g1-e-g3-por-clique-na-ide.md)). Detalhe em [ADR-0048](../adr/0048-endurecimento-pos-code-review.md).

- Os gates (G0 a G3) e a E4 só passam com `verified`. Reprovou: use `failed`; o comando diz para onde voltar.
- `workflow status <item>` mostra as próximas etapas aceitas e as ignoradas.
- `npx ez-ai cost` mostra tokens por agente, ou "indisponível" quando o ambiente não informou a medida.
- `npx ez-ai export` só envia algo com a telemetria ligada; desligada, sai com código 0 e avisa.

## Níveis de confiança
`official` e `verified` exigem assinatura conferida; `community` não tem; `local` é uma pasta sua (o dono do pacote local vem do manifesto, não de uma conta verificada; o `add` avisa). Para só aceitar pacotes assinados, ponha `minTrust: "verificado"` no `config.json`.

## Se algo falhar
A mensagem de recusa diz o motivo. O comando `ez-ai doctor` lista o que está fora do lockfile. Vulnerabilidade: veja `SECURITY.md`.
