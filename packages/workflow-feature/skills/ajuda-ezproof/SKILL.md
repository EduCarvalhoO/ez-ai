---
name: ajuda-ezproof
description: Responde como configurar o EZProof sem o manual: allowedSources, minTrust, assinatura de pacotes, raízes de confiança da empresa (Sigstore privado ou chave), GitHub Enterprise e espelho interno, catálogo próprio e publicação. Use quando a pessoa perguntar "como eu configuro...", "por que meu pacote não está verified?", "como uso o GitHub Enterprise?" ou "como monto o catálogo da empresa?". Não use para executar tarefas do workflow (use `linguagem-natural`).
---

# Ajuda do EZProof

Responda com o guia embutido do próprio EZProof, que acompanha a versão instalada: `ez_pacote_guia` (MCP) ou `npx ezproof package guide <tópico>` (CLI). Não responda de memória quando o guia cobre o assunto.

## Pergunta -> tópico
| A pessoa pergunta | Tópico |
|---|---|
| visão geral, "por onde começo?" | `overview` |
| "como publico?" | `publish` |
| "como libero/instalo um pacote?", minTrust | `sources` |
| assinatura, "por que está community?" | `signing` |
| Sigstore privado, chave da empresa, repositório privado | `trust-roots` |
| GitHub Enterprise, espelho interno | `hosts` |
| catálogo da empresa, `ezproof search` | `catalog` |
| tipos de componente, manifesto | `components` |

## Como responder
1. Chame o guia do tópico e adapte ao caso da pessoa (troque `acme` e os endereços pelos dela, se ela disser).
2. Quando houver ação dela, escreva em passos numerados: pasta, terminal, comandos na ordem e o resultado esperado.
3. Se a dúvida for sobre um pacote concreto, rode também `ez_pacote_conferir` e explique os `[erro]`.
4. Mudança de `allowedSources`, `trustRoots`, `trustedHosts` ou `publicSigstore` é afrouxar ou trocar confiança: avise que no PR o `validate --server` exige review de um aprovador.

## Gotchas
- `minTrust: "verified"` recusa todo pacote sem assinatura conferida; confirme que a pessoa quer isso.
- `publicSigstore: false` sem raiz em `trustRoots` deixa a configuração inválida.
- Chave da empresa: só EC P-256 ou RSA; Ed25519 não é aceita.
- O Sigstore público não assina workflows do GitHub Enterprise: lá é preciso Sigstore da empresa ou chave.
