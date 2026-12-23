# ADR-0069: Ficha automática sem hub e avisos de pacote antes do apply

> Status: Aceito · Data: 2026-12-23 · Relacionados: [ADR-0068](0068-ficha-de-mudanca-no-relatorio-do-auditor.md), [ADR-0036](0036-versionamento-compatibilidade-e-pipeline-de-release.md), [ADR-0054](0054-separar-o-codigo-pago-em-repositorio-privado.md), [pacotes da empresa](../guias/pacotes-da-empresa.md)

## Contexto
A sprint de segurança e retoques (G1 do Eduardo em 2026-12-23, "Aprovar com as 5 recomendações") fechou pendências do [ADR-0068](0068-ficha-de-mudanca-no-relatorio-do-auditor.md) e da aprovação de pacotes pelo painel. Três partes são do núcleo público e ficam aqui; as do código pago (assinatura presa ao commit, recusa na entrada do hub, chave no painel, botão Sair) estão no ADR-0070 do repositório privado `ezproof-empresa`.

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| Ficha automática por chave nova na configuração, ligada no `init` (adotada) | Projeto novo já nasce com a ficha; projeto antigo não muda sozinho | Quem está num ezproof antigo recebe "campo não permitido" ao abrir a configuração de um colega |
| Ligar a ficha automática para todos | Nada a configurar | Um log com o evento `change` não abre em ezproof antigo: o time quebraria sem aviso |
| Manter só `workflow analyze --record` | Nenhum risco de versão | A ficha depende de alguém lembrar; quem não tem hub fica sem ela |
| `plan` falhar quando o pacote não está aprovado | Barra mais cedo | `plan` é leitura: falhar por rede ou por fila pendente atrapalha quem só quer ver o plano |

## Decisão
1. **Ficha automática sem hub.** Chave nova `changeRecord` (`auto` ou `manual`) na configuração do projeto. Com `auto`, o G3 de pessoa grava a ficha sozinho e G2/G3 guardam o commit, com ou sem hub. O `init` (e o `setup`, que chama o `init`) grava `auto` em projeto novo. Projeto que já existe fica como estava (ficha automática só com hub) até alguém pôr a chave; antes disso, todo o time precisa estar num ezproof que conhece a chave, ou seja, mais novo que a 0.1.0-beta.2 (a beta.2 lê o evento `change`, mas recusa a configuração com `changeRecord`). O `init` avisa isso na saída.
2. **`plan` avisa pacote sem aprovação.** Com `"packageApproval": "required"`, o `plan` consulta o painel pelos pacotes de repositório que o `apply` gravaria (os que mudaram e os que não estão em disco com o conteúdo certo, como num clone novo) e mostra `aviso  aprovação da empresa: ...` (não enviado, na fila aguardando um gestor, recusado, conteúdo diferente). É só aviso: o `plan` nunca falha por isso, nem com o hub fora do ar; quem barra continua sendo o `apply`.
3. **`package submit` informa o que afrouxou.** O envio aceita uma versão de base (a última aprovada, que o pacote de empresa busca no painel) e preenche `rulesAdded`, `rulesLoosened` e `permissionsAdded` comparando as policies e as permissões das duas versões. A base é lida pelo commit aprovado (não pela tag, que o autor pode mover ou apagar). Se não der para ler, a lista de regras afrouxadas leva o aviso "não foi possível comparar", que o gestor vê em destaque. Com base, entram também componente novo e troca do comando de um hook ou servidor MCP, mesmo com as permissões declaradas iguais.

## Consequências
- A mensagem de campo desconhecido passa a sugerir atualizar o ezproof. Versões já publicadas não têm essa dica: nelas, a configuração com `changeRecord` é recusada com "campo não permitido". Não existe (ainda) versão mínima declarada por projeto; ligar a chave num time misto continua sendo decisão de quem liga.
- As listas do `submit` são informadas por quem envia: o gestor continua tendo de conferir o conteúdo na origem. A tela do painel diz isso.
- O `plan` faz uma chamada de rede a mais quando a aprovação é obrigatória e há pacote a gravar.

## Gatilhos de revisão
- Existir versão mínima por projeto ([ADR-0036](0036-versionamento-compatibilidade-e-pipeline-de-release.md)): aí `changeRecord: auto` pode virar o padrão também em projeto antigo.
- Gestores aprovando sem ler a lista de regras afrouxadas: avaliar calcular a diferença no servidor em vez de confiar no que o envio informa.
