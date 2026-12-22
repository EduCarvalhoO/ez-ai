# ADR-0057: Repositório privado no Windows: o ez-ai reaproveita só o ajudante de credencial do Git do sistema

> Status: Aceito · Data: 2026-12-22 · Relacionados: [ADR-0005](0005-distribuicao-git-lockfile.md), [ADR-0018](0018-invariantes-de-seguranca-da-instalacao.md), [ADR-0054](0054-separar-o-codigo-pago-em-repositorio-privado.md), [modelo de ameaças](../arquitetura/modelo-de-ameacas.md)

## Contexto
O ez-ai roda o `git` com `GIT_CONFIG_NOSYSTEM=1` (trava de segurança: a configuração do computador não pode mudar o comportamento da leitura de pacotes). No Windows, o Git instalado pelo instalador padrão guarda o login do GitHub (`credential.helper=manager`, o Git Credential Manager) **só** na configuração do sistema. Teste feito em 2026-12-22 na máquina do Eduardo: o `git` normal acessa o repositório privado `ezproof-empresa`; o ez-ai falha com "could not read Username ... terminal prompts disabled", e o erro mostrado não falava em login. Qualquer cliente com Windows e Git padrão teria o mesmo problema ao usar pacote privado.

## Decisão
| # | Decisão | Por quê | Alternativas |
|---|---|---|---|
| D1 | **Recomendado e adotado:** antes de rodar o `git`, o ez-ai lê **uma vez** `git config --system --get-all credential.helper` e repassa por `-c` só os ajudantes de uma lista fixa (`manager`, `manager-core`, `osxkeychain`, `wincred`, `libsecret`), **sem zerar a lista** e **só se a configuração do usuário não tiver nenhum `credential.helper` (nem por URL, nem vazio)**: quem configurou o próprio ajudante, ou o desligou, decide. O resto da configuração do sistema continua ignorado. Impacto: o cliente não faz nada e a trava continua. | Resolve a causa sem abrir a configuração inteira. Valor vazio na configuração do sistema zera os anteriores, como no git. Zerar a lista no comando anularia o ajudante do usuário (apontado pelas duas revisões), por isso não se faz. | (a) Aceitar a configuração do sistema inteira (remove `GIT_CONFIG_NOSYSTEM`): funciona, mas regras do computador (proxy, `url.insteadOf`, `core.*`) passariam a afetar a leitura de pacotes; recusada. (b) Aceitar qualquer ajudante: um `!comando` ou caminho executaria programa escolhido pela configuração; recusada. |
| D2 | Ajudante em forma de `!comando`, caminho, nome fora da lista e ajudante por URL (`credential.https://github.com.helper`) **não** são lidos. | Menos superfície; o `manager` padrão é global. | Ler os de URL: complica sem necessidade medida. Quem precisar usa o plano B. |
| D3 | **Plano B documentado:** `gh auth login` e depois `gh auth setup-git` (grava o ajudante na configuração do usuário, que o ez-ai já lê). | Funciona em qualquer ambiente, inclusive sem configuração de sistema. | Exigir sempre: passo manual e depende do GitHub CLI; só como reserva. |
| D5 | O ez-ai define `GIT_ASKPASS` e `SSH_ASKPASS` vazios (desligam também `core.askPass`), `GCM_INTERACTIVE=never`, `GCM_ALLOW_WINDOWSAUTH=false` e `LC_ALL=C` no ambiente do git. | O Git Credential Manager poderia abrir janela de login (phishing por `trustedHosts` de projeto alheio) ou usar autenticação integrada do Windows; só credencial já guardada vale. `LC_ALL=C` torna o texto de erro estável para classificar. | Deixar a janela abrir: mais conveniente, mas é superfície de ataque e trava CI. |
| D4 | Mensagens de erro novas, sem repetir a saída bruta do git: falta de login (cita D3), repositório não encontrado, rede, versão inexistente. A mensagem de login/404 nunca afirma qual é o caso, porque o GitHub responde igual a repositório inexistente e a privado sem acesso. | O erro antigo escondia a causa. | Mostrar o stderr do git: pode conter URL e é ruído. |

## Consequências e riscos
- O ajudante recebe credencial só do host que o ez-ai já aceita (github.com ou `trustedHosts`, ADR-0050) e roda o programa do próprio Git, não código do pacote.
- Risco: quem controla a configuração do sistema já controla a máquina. A lista fixa limita o que ela consegue executar pelo ez-ai.
- Quem ainda não fez login no Git recebe a mensagem de erro com o passo (D3), não uma janela.
- O leitor guarda o resultado da leitura; falha de leitura (timeout) vale "sem ajudante" só naquela chamada. Teste: `test/plataforma/git.test.ts`.
- Sem configuração de sistema ou com falha na leitura: nenhum ajudante, comportamento anterior.
- Prova: `listarTags` pelo caminho real do ez-ai no Windows do Eduardo leu o repositório privado sem mudar a configuração global do Git.
