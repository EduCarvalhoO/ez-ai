# workflow-feature

Pacote oficial do [EZProof](https://github.com/educarvalhoo/ezproof): workflow de feature com gates (ficha, revisão da documentação, execução, revisão de código e entrega), quatro agentes (analista de contexto, arquiteto, implementador, revisor), a instrução do fluxo e sete skills: `registrar-etapa`, `revisao-de-pr` (com checklist em `references/`), `depuracao-estruturada`, `gotchas-do-projeto`, `linguagem-natural` (pedidos em português viram as ferramentas `ez_*` do servidor `ezproof mcp serve`), `pacotes-da-empresa` (leva uma skill ou agente seu para os pacotes da empresa, conferindo o padrão) e `ajuda-ezproof` (como configurar o EZProof sem o manual).

## Instalar

No projeto onde quer usar, um comando só:

```bash
npx ezproof setup
```

Ele faz `init`, registra este pacote com `--range ">=0.1.0 <1.0.0"` (a versão mais nova assinada da série 0.x), liga o catálogo oficial e a atualização automática e roda o `apply`. A origem é oficial: não precisa entrar em `allowedSources`. Desde a 0.11.0 o pacote traz dois hooks de sessão para o Claude Code (`sessao-inicio` e `sessao-fim`, veja [hooks/sessao.md](hooks/sessao.md)); eles só configuram `.claude/settings.json` e rodam `hooks/sessao.mjs`, que chama o `ezproof hook ...` instalado (no projeto ou global). Quem já tinha a 0.10.0 aceita essa permissão uma vez com `npx ezproof update --accept-permissions`.

## O que entra no projeto
- `.claude/agents/*.md` e `.github/agents/*.agent.md`: os quatro agentes.
- `.claude/rules/` e `.github/instructions/`: a instrução do workflow.
- `.claude/skills/` e `.github/skills/`: as sete skills.
- `.claude/settings.json`: os hooks de início e fim de sessão (só Claude Code).

## Usar
Registre cada etapa com `npx ezproof workflow step <item> <etapa> <resultado> --agent <id>`; veja o exemplo completo no [quickstart do EZProof](https://github.com/educarvalhoo/ezproof/blob/main/docs/guias/quickstart.md).

## Publicar uma versão (para quem mantém este repositório)
1. Esta pasta é a raiz do repositório `educarvalhoo/workflow-feature`: `harness-package.json` fica na raiz, ao lado de `agentes/`, `instrucoes/` e `skills/`.
2. Suba a versão em `harness-package.json` (semver) e marque a tag `v<versao>` no mesmo commit.
3. Para o nível `verified`, assine o hash do conteúdo (`npx ezproof hash-package .`) pelo workflow do repositório, como descrito no [runbook de assinatura](https://github.com/educarvalhoo/ezproof/blob/main/docs/guias/runbook-assinatura.md).

Licença: FSL-1.1-ALv2 (veja o campo `license` do manifesto).
