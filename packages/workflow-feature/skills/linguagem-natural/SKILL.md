---
name: linguagem-natural
description: Traduz pedidos em português como "execute a tarefa X", "em que etapa estamos?" ou "retome de onde parou" para as ferramentas ez_* do EZProof (servidor MCP), com os mesmos gates da CLI. Use quando a pessoa pedir para executar, avançar, retomar ou consultar uma tarefa do workflow. Não use para instalar, remover ou atualizar pacotes, nem para registrar G1 ou G3 em nome da pessoa (use `ez_aprovar`, que pede o clique dela).
---

# Linguagem natural no EZProof

O pedido em texto comum vale como o comando equivalente da CLI: mesmo fluxo, mesmos gates, mesmo log de auditoria. Se as ferramentas `ez_*` não estiverem disponíveis, use a CLI (`npx ezproof ...`) com o mesmo efeito.

## Tabela de pedidos

| A pessoa diz | Você faz |
|---|---|
| "execute a tarefa X", "avance a X" | `ez_status` com `item: X`; faça o trabalho da próxima etapa aceita; registre com `ez_etapa` |
| "em que etapa está a X?" | `ez_status` com `item: X` |
| "retome de onde parou" | `ez_retomar` |
| "essa ficha está completa?" | `ez_documento` com o arquivo |
| "a spec está boa?", "clarifique a spec da X" | `ez_clarificar` com `item`; se a nota estiver abaixo do mínimo, faça as perguntas devolvidas à pessoa, atualize `specs/<item>/spec.md` com as respostas e chame de novo até ficar satisfatória |
| "tudo da X está coberto por teste?" | `ez_rastrear` com `item` |
| "o que muda se eu aplicar?" | `ez_plano` |
| "quanto gastamos?" | `ez_custo` |
| "aprove o plano / a entrega" | `ez_aprovar` com `item` e `step` G1 ou G3; só grava se a pessoa clicar em aprovar |
| "instale / atualize o pacote P" | Não faça; mostre o comando da CLI (`ezproof add`, `plan`, `apply`) e peça que a pessoa rode |

## Fluxo de "execute a tarefa X"
1. `ez_status` mostra as etapas aceitas. Se a tarefa ainda não existe, comece pela spec (E1) em `specs/<item>/spec.md` e rode `ez_clarificar` até a nota ficar satisfatória, perguntando à pessoa o que faltar, antes de pedir o G1.
2. Execute só a etapa aceita; registre com `ez_etapa` (resultado `executed`), com `document` e `evidence` quando a etapa exigir.
3. Ao chegar em G1 ou G3, resuma o que será aprovado e chame `ez_aprovar` com `item` e `step`: o cliente mostra um diálogo à pessoa e só ela aprova. Se a ferramenta disser que o cliente não suporta ou a pessoa recusar, pare e mostre o comando da CLI que ela pode rodar.
4. Se o disjuntor ou o orçamento escalar ao humano, mostre o motivo e pare.

## Gotchas
- A ferramenta recusa o que o comando recusaria; siga a ordem que a recusa indica, não tente outra rota.
- G1 e G3 são aprovações humanas: nunca as registre com `ez_etapa` nem tente repetir `ez_aprovar` depois de recusa; a decisão é da pessoa. Rejeitar ou pedir ajuste fica na CLI.
- Pedido ambíguo ("faça a tarefa") sem item conhecido: pergunte o nome do item em vez de inventar um.
- Commits levam o trailer `Co-Authored-By` do modelo em uso; nunca invente o modelo.
- Consumo de tokens sem medida do ambiente fica de fora; não invente números.
