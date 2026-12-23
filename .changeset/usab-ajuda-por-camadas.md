---
"ezproof": patch
---

Ajuda por camadas: `ezproof` sem argumentos e `--help` mostram um resumo curto (atenção: sem argumentos agora sai com código 0, antes saía com 2); `ezproof <comando> --help` e `ezproof help <comando>` explicam um comando; `ezproof help --all` mostra a lista completa. Comando digitado errado sugere o parecido (inclusive `uninstall` -> `remove`) em vez de despejar o uso inteiro, e o texto digitado sai com caracteres de controle escapados.
