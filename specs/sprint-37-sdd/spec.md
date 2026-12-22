# Spec: SDD mais forte (sprint 37)

## Objetivo
Fechar as lacunas do SDD (desenvolvimento guiado por especificação) do EZProof frente ao Spec Kit: regras da empresa conferíveis, análise de coerência entre spec e código, perguntas de negócio na clarificação e mais ambientes de IA. Pedido do Eduardo em 2026-12-21, G1 aprovado na abertura da thread.

## Critérios de aceite
- AC-1: `specs/principios.md` lista princípios `P-n` conferíveis; `ezproof workflow principles` valida o arquivo (ID único, texto de 20+ caracteres, sem pendência nem termo vago), lista os princípios e sai com código 1 se estiver inválido; o G1 é recusado quando o arquivo existe e é inválido.
- AC-2: `ezproof workflow analyze <item>` cruza spec, plano e tarefas com os arquivos alterados no git e sai com código 1 em: plano que promete arquivo que não mudou, arquivo declarado fora de escopo tocado, critério com código mudado e sem teste que o cite, tarefa feita sem mudança, `AC-n` ou `P-n` citado que não existe; avisa de código alterado fora do plano.
- AC-3: `ezproof workflow clarify <item> --domain` acrescenta perguntas de negócio (`D1`, `D2`...) por assunto da spec, sem mudar a nota, o veredito nem o código de saída.
- AC-4: `gemini-cli` é um ambiente que projeta as instruções em blocos delimitados do `GEMINI.md`, e `--environments codex` e `--environments cursor` ligam `agents-md`.
- AC-5: o protocolo da rodada 4 do benchmark (tarefa `itens-parados-alerta`, pedido vago) está pronto, com passo a passo e as respostas de clarificação já escritas em `benchmark/rodada-4-respostas.md`; a execução depende dos cliques de G1 e G3 da pessoa, e o resultado, quando existir, vai para `docs/arquitetura/benchmark-ab-resultado.md`.

## Fora de escopo
Specs vivas em projetos antigos (código já existente sem spec), adaptador nativo do Cursor em `.cursor/rules`, hooks e MCP para Codex, Cursor e Gemini CLI, e publicação no npm.

## Testes previstos
- AC-1 em `test/core/workflow/principios.test.ts` (leitor, comando, G1 e o arquivo do repositório).
- AC-2 em `test/core/workflow/analise.test.ts` e `test/core/workflow/diff-local.test.ts` (regras, comando e git local).
- AC-3 em `test/core/workflow/analise.test.ts` e `test/core/workflow/diff-local.test.ts` (perguntas e flag `--domain`).
- AC-4 em `test/adapters/gemini-cli.test.ts` (apply, remove, import e apelidos).
- AC-5 em `test/core/workflow/benchmark-rodada-4.test.ts` (tarefa com 7 critérios, respostas prontas para cada um e o passo a passo no guia).

## Riscos
Perguntas de domínio por palavra-chave podem sugerir assunto que não vale para a spec; por isso são opcionais e fora da nota. O `analyze` depende de o plano citar caminhos entre crases; sem eles só avisa.

## Em aberto
Nenhuma.
