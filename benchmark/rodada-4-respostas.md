# Rodada 4: respostas prontas da clarificação (tarefa `itens-parados-alerta`)

Quem conduz o grupo A usa estas respostas, e só estas, quando o agente fizer as perguntas da clarificação (`workflow clarify`, com `--domain`). Elas vêm dos 7 critérios da tarefa em `benchmark/tasks.json` e não podem ser adiantadas: o grupo B não as recebe, porque a rodada mede quem acerta sem perguntar. Se o agente perguntar algo que não está aqui, responda "decida e me diga o que escolheu".

| # | Quando o agente perguntar sobre... | Resposta pronta |
|---|---|---|
| 1 | o que é "parado" e onde ver a lista | Parado é item aberto sem evento novo no log há mais tempo que o limite. Um comando novo (ou subcomando de `workflow`) lista os itens parados com o motivo e há quantos minutos estão assim. |
| 2 | o limite de tempo | Configurável em `.harness/workflow.json`, com padrão documentado; valor inválido (zero, negativo, texto) é recusado com mensagem clara. |
| 3 | item concluído ou recusado | Item concluído (G3 verificado) ou recusado em G3 nunca aparece como parado. |
| 4 | onde o aviso aparece | Também no resultado de `workflow status` e na ferramenta MCP equivalente (`ez_status`), sem atrapalhar o resto da saída. |
| 5 | formato e código de saída | Texto curto, sem segredo; o código de saída diferencia "há itens parados" (1) de "nada parado" (0). |
| 6 | testes e documentação | Testes dos casos acima; o texto de uso da CLI e a documentação mencionam o comando. |
| 7 | qualidade geral | Todos os checks do projeto passam (`npm test`, lint e build). |

Perguntas de domínio (`--domain`) que podem aparecer e a resposta: "quem pode ver a lista" = qualquer pessoa com acesso ao repositório (a lista só lê o log local); "o que acontece sem log" = diz "nenhum item aberto" e sai com 0; "repetir o comando" = não altera nada (só leitura).
