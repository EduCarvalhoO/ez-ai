---
name: pacotes-da-empresa
description: Leva uma skill, agente ou instrução que a pessoa criou para os pacotes compartilhados da empresa, conferindo antes se está no padrão do EZProof (manifesto, scan, qualidade, assinatura) e guiando a publicação. Use quando a pessoa disser "criei a skill X e quero adicionar aos pacotes da empresa", "quero publicar este agente para o time" ou "meu pacote está no padrão?". Não use para instalar pacotes de outros (isso é `ezproof add` na CLI).
---

# Pacotes da empresa

Você faz o que dá para fazer no projeto (criar a pasta do pacote, copiar o componente, conferir) e mostra à pessoa os passos que só ela faz (criar o repositório, push da tag, segredo do CI). Ferramentas `ez_pacote_*` do servidor MCP do EZProof; sem elas, use a CLI `npx ezproof package ...` com o mesmo efeito.

## Fluxo de "criei a skill X e quero pôr nos pacotes da empresa"
1. Ache o componente: skills ficam em `.claude/skills/<nome>/` (pasta com `SKILL.md`), agentes em `.claude/agents/<nome>.md`. Se não achar, pergunte o caminho.
2. Pergunte em qual pacote entra, se não estiver claro. Pacote existente = pasta com `harness-package.json` (procure em `pacotes/` ou pergunte). Sem pacote, pergunte o nome (`<conta>/<pacote>`) e o endereço do repositório da empresa e chame `ez_pacote_criar` (`folder`, `name`, `repository`; `trustRoot` se a empresa assina com chave própria).
3. Chame `ez_pacote_adicionar` com `folder` (pasta do pacote) e `source` (o componente).
4. Chame `ez_pacote_conferir`. Para cada `[erro]`, aplique o `conserto` indicado (ou explique à pessoa se depender dela) e confira de novo até terminar em `PRONTO`.
5. Mostre `ez_pacote_guia` com `topic: publish` e diga, em passos numerados, o que a pessoa roda: pasta, terminal, comandos na ordem e o resultado esperado.
6. Nova versão de um pacote já publicado: suba `version` no manifesto e o fim da identidade (`@refs/tags/vX.Y.Z`), confira e oriente a tag nova.

## Gotchas
- Nunca publique sozinho: push, tag, merge e segredos são da pessoa. Você prepara e mostra os comandos.
- Nunca leia, peça nem grave a chave privada da empresa; ela fica no segredo do CI (`EZPROOF_SIGNING_KEY`).
- `[aviso]` de `allowedSources` é normal no projeto onde o pacote nasce: quem instala é que libera a origem.
- Hook e MCP pedem comando e permissões declarados à mão (`ez_pacote_guia` tópico `components`).
- Conteúdo com achado do scan não sobe: remova o trecho apontado, não tente esconder.
