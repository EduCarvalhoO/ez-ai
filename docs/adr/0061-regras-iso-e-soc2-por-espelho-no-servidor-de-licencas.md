# ADR-0061: Regras ISO 27001 e SOC 2 pagas chegam por um espelho Git do servidor de licenças

> Status: Aceito · Data: 2026-12-22 · Relacionados: [ADR-0050](0050-pacotes-da-empresa-hosts-e-raizes-de-confianca.md), [ADR-0053](0053-licenca-e-pacote-de-empresa.md), [ADR-0054](0054-separar-o-codigo-pago-em-repositorio-privado.md), [ADR-0057](0057-login-do-git-do-sistema-para-repositorio-privado.md)

## Contexto
Os repositórios `policy-iso27001` e `policy-soc2` ficaram privados em 2026-12-22 (decisão do Eduardo: regras de norma são parte paga do produto). Antes disso o `add` as baixava do GitHub público; com o repositório fechado, o cliente com licença não conseguiria instalá-las, e quem não tem licença nunca deveria conseguir. O servidor de licenças só entregava o pacote `@ezproof/empresa`. O Eduardo escolheu, num cartão de decisão, o espelho Git no servidor de licenças.

## Decisão
| # | Decisão | Impacto | Outras formas e por que não |
|---|---|---|---|
| D1 | **Recomendado e adotado:** o servidor de licenças (repositório privado `ezproof-empresa`) serve, só para leitura, uma cópia Git dos dois repositórios em `https://licencas.ezproof.com.br/educarvalhoo/<repo>`. A licença da máquina vai como `Authorization: Bearer`; o servidor confere assinatura, pagamento e se o plano tem o recurso `pacotes-de-conformidade`. | O instalador não ganha tipo novo de origem: é o espelho do ADR-0050 D2, em que manifesto e assinatura continuam os do repositório original no github.com e o espelho só entrega bytes. Quem controla o servidor não vira assinante. | (a) Embutir as regras no pacote pago e criar origem nova: mexe em cerca de 25 pontos do instalador e abre risco de segurança. (b) Convidar cada cliente como leitor no GitHub: sem código, serve ao piloto, mas cancelar a licença não corta o acesso e depende de o cliente ter conta GitHub. |
| D2 | O cliente manda a licença **só** quando o host do pacote é exatamente o host do servidor em que a licença foi ativada (https), por variável de ambiente `GIT_CONFIG_*` presa àquela URL, sem seguir redirecionamento. | A licença não vai ao github.com nem a outro espelho, e não aparece na lista de processos. | Argumento de linha de comando `-c`: visível a outros processos. Enviar sempre: vazaria a licença para qualquer host declarado no projeto. |
| D3 | `ezproof setup --with policy-iso27001,policy-soc2` passa a usar o espelho e **declara sozinho** `licencas.ezproof.com.br` em `trustedHosts` (tipo `mirror`, de `github.com`). As duas URLs do espelho entram em `ORIGENS_OFICIAIS`. | O cliente não edita configuração; o pacote vindo do espelho conta como oficial (a atualização automática o acompanha), desde que a assinatura confira. | Pedir que o cliente escreva o host: erro fácil e passo a mais. |
| D4 | O catálogo oficial **não lista** os dois pacotes pagos. O caminho é o `setup --with`. | Entrada de catálogo com host fora do github.com só vale com o host declarado; listar poderia reprovar o catálogo de quem não declarou. | Listar com a URL do espelho: arrisca o catálogo inteiro; listar com a URL do GitHub: aponta para repositório privado. |
| D5 | O espelho é uma cópia nua só de ramos e tags, atualizada a partir do GitHub com um token fine-grained de **leitura** nos dois repositórios (variável `EZPROOF_ESPELHO_GITHUB_TOKEN`), a cada N minutos ou pelo comando `espelho sincronizar`. | Tag nova publicada no GitHub chega aos clientes sem ação manual. | Sincronizar por webhook: mais peças para operar; fica para depois. |
| D6 | **Assinatura é obrigatória** para todo pacote que vem do espelho oficial, mesmo sem minTrust (`decidirAssinatura`): pacote sem assinatura, sem o arquivo do bundle, com identidade de outro repositório ou recusado pelo verificador não instala. (Achado alto da revisão: sem isso, um espelho comprometido instalaria conteúdo sem assinatura na primeira instalação.) | O espelho só entrega bytes; quem decide é a assinatura do repositório original. | Confiar no host: um servidor invadido viraria dono das regras. |

## Consequências e riscos
- Clone novo e CI instalam pelo mesmo espelho, então cada máquina (inclusive runner de CI) precisa de licença ativada; runner efêmero gasta uma vaga de ativação por execução. Caminho de CI (token só de leitura ou cache dos pacotes) fica como decisão de produto em aberto.
- Um espelho malicioso pode esconder tags novas e segurar o cliente numa versão antiga assinada; a assinatura não cobre isso. O protocolo v2 também entrega objetos não alcançáveis por tag: em incidente de segredo, rode `git gc --prune=now` no espelho.
- Exige git 2.31 ou mais novo na máquina do cliente (o envio da licença usa `GIT_CONFIG_COUNT`).
- Quem tiver o token de leitura ou acesso ao volume `dados` do servidor lê as regras: o servidor passa a guardar conteúdo pago, além de licenças. Mitigação: token de leitura restrito aos dois repositórios, volume fora da imagem.
- O espelho só serve `git-upload-pack` (leitura): `git-receive-pack` dá 404. Corpo de pedido limitado a 1 MB (descomprimido), tempo de 60 s por chamada.
- Assinatura Sigstore de repositório privado grava o nome do repositório no registro público (já era assim; o nome `educarvalhoo/policy-*` é público).
- Revogação: suspender a conta corta o espelho na chamada seguinte; o que o cliente já baixou fica na máquina dele (como qualquer software).
- A revisão das regras por um auditor continua pendente; este ADR não afirma conformidade.

## Verificação
Cliente: `test/plataforma/git-licenca.test.ts` (licença só para o host do servidor; token malformado não vai), `test/cli/automacao.test.ts` (setup com espelho). Servidor (repositório privado): `test/servidor-de-licencas/espelho.test.ts`, com Git de verdade: lista tags, busca o commit, protocolo v2, 401 sem licença, 403 sem o recurso, 404 para escrita e para repositório fora da lista.

## Atualização (2026-12-22, mesmo dia)

O Eduardo decidiu fechar também policy-owasp-agentic: ele passa a ser entregue pelo mesmo espelho e exige licença, como o ISO 27001 e o SOC 2. O catálogo público deixa de listar os três; a instalação é por `ezproof setup --with`.
