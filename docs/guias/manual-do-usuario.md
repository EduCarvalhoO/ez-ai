# Manual do EZProof: instalar e usar

> Status: Vivo · Atualizado: 2026-12-23 · Relacionados: [quickstart](quickstart.md), [relatório de evidência](relatorio-de-evidencia.md), [auditoria central](auditoria-central.md), [pacotes da empresa](pacotes-da-empresa.md), [recursos para empresas](recursos-para-empresas.md), [automação do dev](automacao-do-dev.md), [segurança para usuários](seguranca-para-usuarios.md)

## Quando usar
Você vai instalar o EZProof num projeto, usá-lo no dia a dia ou configurar a empresa (auditoria central e pacotes próprios). A versão ilustrada, para enviar a clientes, é o [manual em PDF](../manual/manual-ezproof.pdf); o logotipo está em [`docs/manual/`](../manual/logo.svg).

## 1. O que é o EZProof (em 3 linhas)
O EZProof é um programa de linha de comando (CLI: você digita comandos no terminal) que instala no seu projeto agentes de IA, regras e um fluxo de trabalho com portões de aprovação. Ele registra cada etapa num log que não dá para adulterar sem deixar rastro. Ele **não** economiza tokens: o ganho comprovado é governança e auditoria.

## 2. O que você precisa antes
| Item | Para quê | Como conferir |
|---|---|---|
| Node 22.12 ou mais novo (ambiente que roda JavaScript fora do navegador; o EZProof é escrito nele) | rodar o EZProof | `node --version` |
| Git | baixar pacotes e versionar a configuração | `git --version` |
| Claude Code e/ou GitHub Copilot no VS Code | os ambientes de IA onde os agentes rodam | abrir o programa |
| Chave de IA sua (paga por você) | o EZProof não vende IA; usa a sua assinatura | já configurada no Claude Code/Copilot |

## 3. Instalar no seu projeto
Abra o terminal **na pasta do projeto** e rode:

1. `npx ezproof setup` → cria `.harness/ezproof.yaml` (configuração em YAML), liga o catálogo oficial e a atualização automática, registra o pacote `workflow-feature` (workflow de feature com 4 agentes) na versão mais nova assinada e instala em `.claude/` e `.github/`. Resultado esperado: a lista de arquivos e "Pronto.". A origem oficial do `workflow-feature` já vem liberada: não edite `allowedSources`. O `npx` baixa e executa o EZProof sem instalar nada antes; só o Node é necessário. Pacotes de norma são da parte paga (seção 7b).
2. Se o setup parar pedindo aprovação ou permissão, leia e rode o comando que ele mostrar (decisão sua, no terminal).
3. `npx ezproof list` e `npx ezproof doctor` → conferem pacotes, nível de confiança e saúde da instalação. Esperado: pacote com confiança `official` e doctor sem pendências.

Os pacotes oficiais se atualizam sozinhos no início da sessão, uma vez por dia, só quando a assinatura confere e não há permissão nova; o diff vai para o seu PR. Detalhes: [automação do dev](automacao-do-dev.md). Passo a passo à mão (PDF, página 5; a configuração fica em `.harness/ezproof.yaml`; pacote de terceiro ou da empresa): `init`, URL em `allowedSources`, `add --range`, `plan`, `apply`.

Dica: `--dry-run` em qualquer comando mostra o efeito sem gravar.

**Pacotes fora do Git do projeto (ADR-0058):** o conteúdo dos pacotes instalados não vai para o Git; vão só `.harness/ezproof.yaml`, `.harness/ezproof.policy.yaml` (se existir) e `.harness/ezproof.lock.json` (não edite). Quem clona o projeto roda `npx ezproof setup` (ou `install`) e baixa o que o lockfile trava, com conferência de hash. `npx ezproof update` mostra as notas de versão e a diferença de permissões; `npx ezproof rollback <login/pacote> --to 1.2.0` volta uma versão. Aprovar pacote ou permissão nova é decisão de pessoa (ADR-0060): agente, script e CI não aprovam. Projeto antigo em JSON: `npx ezproof migrate --dry-run` e depois `migrate`. Guia: docs/guias/configuracao-em-yaml-e-pacotes-fora-do-git.md.

## 4. Usar no dia a dia
**Pelo chat (modo simples):** depois do apply, peça em linguagem natural no Claude Code ("quero adicionar login") e a skill de linguagem natural conduz o fluxo. Guia: docs/guias/linguagem-natural-na-ide.md.

**Pelo terminal (modo explícito):** cada feature é um "item". Exemplo com o item `f-soma`:
```
npx ezproof workflow step f-soma E1 executado --agent arquiteto
npx ezproof workflow step f-soma G0 verificado --agent revisor
npx ezproof workflow step f-soma G1 verificado --agent seu-nome   # você aprova o plano
npx ezproof workflow step f-soma E3 executado --agent implementador
npx ezproof workflow step f-soma G2 verificado --agent revisor
npx ezproof workflow step f-soma G3 verificado --agent seu-nome   # você aprova a entrega
npx ezproof workflow status f-soma
```
Gates (portões) G1 e G3 são **seus**; só passam com `verificado`. Desde a Sprint 30 (ADR-0048), pela CLI eles só funcionam em terminal interativo e pedem que você digite o nome do item (`f-soma`); agente, script e CI são recusados e nada é gravado. Na IDE, aprove pelo clique (ADR-0045). Reprovou: use `falhou` e o comando diz para onde voltar.

**Ajuda dentro da CLI:** `npx ezproof` sem argumentos mostra o essencial; `ezproof help --all` lista tudo; `ezproof <comando> --help` explica um comando. Se você digitar um comando errado (por exemplo `delete`), a CLI sugere o certo (`remove`). Os resultados do workflow aceitam português (`verificado`, `falhou`) e os erros dizem o que faltou e o próximo passo. O `doctor` termina com um resumo (quantos pontos pedem ação), e o `list` traz uma legenda.

**Ficha do projeto sem editar JSON:** `npx ezproof profile` detecta as stacks; `npx ezproof profile ask` pergunta no terminal o que o código não responde (escala, desempenho, disponibilidade, arquitetura; Enter pula). Sem terminal (CI, agente), passe as respostas por flags: `ezproof profile --scale "..." --performance "..." --availability "..." --architecture "..."`. Confira com `ezproof profile check`.

**Atualizar a beta:** `npm i ezproof@latest` na pasta do projeto, depois `npx ezproof setup` (baixa o que o lockfile trava e acrescenta o hook de guarda das ferramentas, se faltar) e `npx ezproof doctor`. A configuração, o lockfile, o log de auditoria e as pastas de evidência anteriores continuam válidos (testado da beta.0 para a beta.1). Notas: docs/guias/notas-da-versao-beta-1.md.

**Dúvida sobre G1/G3 ou o que espera por você:** `npx ezproof explain gates` explica as etapas E0-E5 e os portões G0-G3; `npx ezproof workflow pending` lista os itens que aguardam sua aprovação, com o comando exato.

**Modos leve, médio e complexo:** o agente sugere o modo conforme o tamanho da tarefa e você decide (ADR-0043). Tarefa pequena não precisa do rito completo.

**Comandos úteis:** `validate` (antes do PR; `--ci` no CI), `cost` (tokens por agente), `knowledge search` (busca na base local), `workflow trace` (rastreia critérios AC-n até testes), `export` (envia ao Langfuse, só se você ligar), `evidence` (relatório para auditor), `evidence verify <pasta> --expect sha256:<hash>` (auditor confere offline), `workspace` (vários repositórios: `init`, `add`, `status`, `validate`, `context`, `evidence`), `matrix` (o que cada ambiente bloqueia). Detalhes: docs/guias/relatorio-de-evidencia.md. O mapa de controles ISO 27001/SOC 2/OWASP é rascunho não revisado por auditor: diga "apoia", nunca "garante".

## 5. Níveis de confiança dos pacotes
`official` e `verified` exigem assinatura conferida; `community` não tem; `local` é pasta sua. Para aceitar só assinados: `minTrust: verified` no `.harness/ezproof.yaml`.

## 6. O que o EZProof garante e o que não
- Garante: processo igual para todos, aprovações humanas registradas, log encadeado, instalação reproduzível (lockfile), permissões declaradas.
- Não garante: economia de tokens (gasta 1,2x a 2,9x mais), nem bloqueio no Copilot (lá a regra só pede; a garantia vem do CI). No Claude Code o bloqueio é real, por hook (veja a seção 6b).
Detalhes: docs/guias/seguranca-para-usuarios.md.

## 6b. Bloqueio de comandos e edições no Claude Code (ADR-0062)
O `setup` instala um hook (gancho que roda antes de cada ação da IA) que confere Bash, Edit, Write, Read e afins contra a policy do projeto e barra o proibido; também acrescenta ao `permissions.deny` do `.claude/settings.json` o que o Claude Code sabe dizer. Se o hook falhar (erro, policy inválida ou demora), ele barra. A IA não edita `ezproof.policy.yaml`, `ezproof.yaml`, `ezproof.lock.json`, `audit/` nem `.claude/settings*.json`. Toda recusa vai para o log encadeado, sem o valor do parâmetro. **Exige Claude Code 2.1.295 ou mais novo** (`claude --version`).
Limites: vale como barreira contra erro e IA descuidada, não contra quem controla a máquina; comando de shell que monta o texto por dentro (variáveis, base64, script) pode escapar; servidores MCP de terceiros não passam pelo hook; Copilot, Gemini e `AGENTS.md` só orientam, e a trava real é o CI.

## 7. Problemas comuns
| Sintoma | O que fazer |
|---|---|
| "origem não permitida" | adicionar a URL em `allowedSources` |
| `doctor` lista arquivos fora do lockfile | rodar `plan` e `apply` de novo |
| Copilot não bloqueia | esperado; use `validate --ci` no CI |
| pedido barrado "pacotes não estão baixados" | clone novo ou sem rede: `ezproof install` (repositório privado: `gh auth login`) |
| bloqueio do Claude Code não barrou | atualizar o Claude Code para 2.1.295 ou mais novo |
| "o servidor de licenças recusou a licença desta máquina" | `ezproof license status` e depois `ezproof license renew` |
| custo "indisponível" | ambiente não informou consumo; use `--usage arquivo.json` |
| `npm rm ezproof` deixou o Claude Code barrando todo pedido | o hook de arranque continua no `.claude/settings.json`: apague à mão os hooks com `ezproof-arranque` e `ezproof-guarda`, ou reinstale e use `ezproof uninstall` |
Vulnerabilidade: veja SECURITY.md.

### Desinstalar
Rode **antes** do `npm rm ezproof`: `ezproof uninstall --dry-run` mostra o que sairia; `ezproof uninstall` pede que você digite "desinstalar" num terminal real (agente, pipe e CI são recusados). Ele remove os pacotes e os arquivos que projetaram, os hooks de arranque do `.claude/settings.json`, o bloco do `.gitignore` e os arquivos de `.harness/`, depois de guardar uma cópia em `.ezproof-backup/desinstalar-<data>/`. O log de auditoria (`.harness/audit/`) e a sua customização (`.harness/local/`) ficam. Para desfazer, copie de volta o conteúdo da pasta de cópia. Depois: `npm rm ezproof` (ou `npm rm -g ezproof`).

## 7b. Parte paga: licença, pacotes de norma e exemplo de uso
Fonte: docs/guias/licenca.md (ADR-0053, ADR-0061). O núcleo é grátis. Precisam de licença: hub e painel, envio automático, login da empresa, chave de aprovação, relatório assinado, compartilhar pacote na empresa e instalar os pacotes de norma **OWASP, ISO 27001, SOC 2, LGPD e Banco Central**, que são privados e vêm do servidor de licenças (quem já instalou continua usando). Exemplo de uso, numa empresa que precisa mostrar ao auditor quem aprovou o quê:
1. Ativar (uma vez por máquina, inclusive a do CI): `export EZPROOF_LICENSE_CODE="EZ-XXXXXX-XXXXXX-XXXXXX-XXXXXX"`, `ezproof license activate --server https://licencas.exemplo.com.br`, `ezproof license status` → "válida (faltam 30 dia(s))". A licença dura até 30 dias, renova sozinha quando faltam 10 ou menos, e tem 5 dias de tolerância se o pagamento atrasar.
2. Instalar as regras de norma: `ezproof setup --with policy-owasp-agentic,policy-iso27001,policy-soc2` (também `policy-lgpd` e `policy-bacen`) → a saída cita `trustedHosts: licencas.ezproof.com.br` e `ezproof list` mostra assinatura verificada. Pede git 2.31 ou mais novo.
3. Trabalhar como de costume: G1 e G3 e o log; com o pacote de empresa o log vai ao hub central e o painel mostra a empresa toda.
4. Entregar ao auditor: `ezproof evidence --sign --from AAAA-MM-DD --to AAAA-MM-DD`; ele confere com `ezproof evidence verify <pasta> --key empresa.pub`.
Sem licença, o comando pago explica como obter e nada é apagado. O mapa de controles apoia o auditor; não é certificação. Se existir `apm.lock.yaml` (lockfile do APM, da Microsoft), o `evidence` o lê e lista as dependências.

## 7c. Auditoria central da empresa (hub)
Fonte: docs/guias/auditoria-central.md (Sprint 31, ADR-0049). O log de cada pessoa fica **local** em `.harness/audit/` e **nunca entra no Git do código**; só vai ao hub quando a pessoa envia.
**Configurar o hub (uma vez):** (1) criar um repositório Git **privado** vazio (ex.: `ezproof-auditoria`); (2) proteger a branch principal: GitHub, Settings > Rules > Rulesets > New branch ruleset com *Block force pushes* e *Restrict deletions*; GitLab, Protected branches sem force push; (3) `git clone <url>`, `cd ezproof-auditoria`, `ezproof hub init acme`, `ezproof hub add api --description "API principal"`, `git add -A`, `git commit`, `git push`; (4) copiar o modelo de CI do hub (docs/modelos/hub-verificacao.github.yml ou .gitlab-ci.yml).
**Cada dev:** nada, com a automação ligada (`"auto": "always"` e `"push": true` no `.harness/audit-hub.json`, seção 7f): o EZProof envia e faz o push sozinho. À mão: `ezproof audit ship --hub ../ezproof-auditoria --repo api --push`. "truncado" ou "diverge do hub": parar, o hub guarda o original.
**Quem cuida da auditoria:** `ezproof hub verify`; `ezproof hub evidence --from AAAA-MM-DD --to AAAA-MM-DD` (guardar o hash); o auditor roda `ezproof evidence verify <pasta> --expect sha256:<hash>`.
**Arquivar meses fechados (opcional):** fazer `git push` do hub antes; `ezproof audit archive --hub ... --repo api --dry-run` e depois sem `--dry-run`; só pessoa, nunca agente.
**Envio interrompido:** com o push ligado, o próximo envio tira sozinho o pacote incompleto não commitado. Sem push: `git status`, `git clean -n repos/`, `git clean -fd <pasta-incompleta>` e refazer o `ship`. Pacote já commitado nunca se apaga.
No PDF: páginas 14 a 17.

## 7d. Criar e publicar pacotes da empresa
Fonte: docs/guias/pacotes-da-empresa.md (Sprint 32, ADR-0050); no PDF, páginas 18 e 19. A IA também faz o fluxo (skills `pacotes-da-empresa` e `ajuda-ezproof`, workflow-feature v0.10.0); texto de cada tópico: `ezproof package guide <overview|publish|sources|signing|trust-roots|hosts|catalog|components>`.
1. Criar: `npx ezproof package new pacotes/padroes --name acme/padroes --repository https://github.com/acme/padroes`; acrescentar: `npx ezproof package add pacotes/padroes .claude/skills/relatorio-mensal`; conferir: `npx ezproof package check pacotes/padroes` (termina em `PRONTO`; cada `[erro]` traz o conserto).
2. Assinar: repositório público = Sigstore público via GitHub Actions (projeto não configura nada); privado = chave da empresa (EC P-256 ou RSA, não Ed25519), CI assina com o segredo `EZPROOF_SIGNING_KEY`, projeto cadastra a chave pública em `trustRoots` (`.harness/trust/`); Sigstore da empresa/GHES = raiz `sigstore` em `trustRoots`.
3. Publicar: repositório próprio com o conteúdo na raiz, `git tag vX.Y.Z` e push da tag; a action grava `harness-package.sigstore.json` e move a tag.
4. Instalar nos projetos: URL exata em `allowedSources`, depois `add --range "^X.Y.0"`, `plan`, `apply`; `minTrust: "verified"` só aceita assinados.
5. GHES/espelho: host em `trustedHosts` (`ghes` ou `mirror` com `mirrorOf`). Catálogo: repositório com `catalogo.json` assinado; `ezproof search`. Evidência assinada: `EZPROOF_SIGNING_KEY=... ezproof evidence --sign`; auditor usa `evidence verify <pasta> --key empresa.pub`.
Atenção: nova origem, host ou raiz exige review de aprovador no PR; trocar a raiz de pacote instalado = `remove` e `add`.

## 7e. Recursos para empresas
Fonte: [recursos-para-empresas.md](recursos-para-empresas.md) (Sprint 33, ADR-0051); no PDF, páginas 18 a 20.
- **Destino do envio:** `.harness/audit-hub.json` no repositório de código (PR com review de aprovador) com `destination` `git`, `server` ou `s3`; `"auto": "after-gate"` envia sozinho depois de cada G3 (se falhar, só avisa). `ezproof audit ship` sem opções usa esse arquivo.
- **S3 ou MinIO:** bucket privado com Object Lock (modo Compliance) e política que nega `s3:DeleteObject` aos devs; devs com `GetObject`, `PutObject` e `ListBucket` só no prefixo; para conferir, `aws s3 sync` e depois `ezproof hub verify` e `hub evidence` na pasta.
- **Servidor do hub:** `ezproof hub token ana --role ship`; `servidor-do-hub.json` fora da pasta do hub; `ezproof hub serve --project <hub> --config servidor-do-hub.json --bind 0.0.0.0 --port 8443 --tls-cert cert.pem --tls-key chave.pem` (fora do 127.0.0.1, TLS é obrigatório). O servidor só acrescenta, confere a corrente e grava recibos em `receipts/`; fazer backup da pasta.
- **Painel:** `ezproof hub dashboard --output painel.html` (abre sem internet) ou `/dashboard` no servidor (qualquer usuário e o token `view` como senha); hub que não confere aparece em vermelho.
- **Login corporativo (OIDC):** app público com fluxo de dispositivo e escopos `openid email profile`; bloco `oidc` no `audit-hub.json`; cada dev roda `ezproof login` (e `login status`, `login logout`); no CI, `EZPROOF_HUB_TOKEN`.
- **Chave de aprovação (G1/G3):** `ezproof approver enroll --id ana-yubikey --owner ana@empresa.com` e PR de `.harness/approver-keys.json`; aprovar com `ezproof workflow step <item> G1 verified --agent human --with-key`; copiar o arquivo aprovado para `approver-keys.json` na **raiz do hub** (é a cópia que vale); `"approval": { "requireKey": true }` no `workflow.json` obriga a chave; proteger a cópia com CODEOWNERS ou `ezproof hub verify --keys` no CI do hub (no S3, só o administrador escreve na raiz); conferir com `ezproof audit approvals --keys`.

## 7f. Automação do dev (Sprint 34)
Fonte: [automacao-do-dev.md](automacao-do-dev.md) (ADR-0052); no PDF, página 11.
- `"auto": "always"`: envia o log depois de cada etapa, no início e no fim da sessão (hooks do workflow-feature 0.11.0) e no `ezproof audit sync`; o que falhar vai de novo.
- `"push": true` (destino git): commit só da pasta da sua corrente e `git push` do clone, com a sua credencial Git.
- `"archive": "after-ship"` (opcional): arquiva meses fechados depois do envio confirmado, só no `audit ship` que você roda no terminal.
- O fim da sessão grava o consumo em `.harness/usage/sessions/` (`ezproof cost` mostra); `doctor` e o início da sessão lembram do login vencido e de envio que falhou.
- S3: `ezproof hub fetch --output <pasta>` no lugar do `aws s3 sync`. O CI do hub grava painel e evidência mensal.
- Continuam seus: G1/G3, chave de aprovador, review de PR de configuração, criar o hub, código do login, aceitar permissão nova.

## 7g. Licença e pacote de empresa (Sprints 35 e 36)
Fonte: [licenca.md](licenca.md) (ADR-0053 e [ADR-0054](../adr/0054-separar-o-codigo-pago-em-repositorio-privado.md)). O PDF (`docs/manual/manual-ezproof.pdf`) ainda descreve só a Sprint 35 e será regenerado com este texto.

**O que fica no EZProof público (grátis):** instalação (`setup`, `init`), agentes e skills, regras e policy, modos leve, médio e complexo, G1 e G3 locais, log local encadeado (`audit repair`), relatório de evidência sem assinatura e `evidence verify`, criar, validar e usar pacote local (`package new|add|check`) e os pacotes oficiais.

**O que vem no pacote privado `@ezproof/empresa` (licença + pacote, entregues juntos):** hub e painel de auditoria (Git, servidor, S3: `hub *`, `audit ship|archive|sync|approvals`), envio automático e lembretes, login corporativo (`ezproof login`), chave externa (`approver *`, `workflow step ... --with-key`), relatório assinado (`evidence --sign`, conferir evidência da empresa) e os pacotes de norma (OWASP, ISO 27001, SOC 2).

**Compartilhar pacote na empresa agora exige licença** (recurso `pacotes-da-empresa`): `package sign` com a chave da empresa e pesquisar num catálogo próprio (`search`). Criar e usar pacote na sua máquina continua grátis.

- Ativar: `export EZPROOF_LICENSE_CODE="..."` e `ezproof license activate --server <endereço>`; conferir com `ezproof license status`; `renew` força a renovação; `deactivate` devolve a vaga (`--force` sem internet).
- Instalar o pacote: no arquivo do usuário (`npm config set @ezproof:registry <endereço>/npm/` e `npm config set //<host>/npm/:_authToken <token>`; o token é o campo `token` de `~/.ezproof/license.json`, nunca vai no `.npmrc` do projeto); depois `npm install @ezproof/empresa` no mesmo lugar do EZProof.
- Sem o pacote, o comando de empresa diz "o pacote @ezproof/empresa não está instalado" e como obter; sem licença, para antes de tocar no projeto. Nos dois casos nada é apagado nem trancado e o núcleo grátis segue funcionando.
- A licença é presa à máquina, vale até 30 dias (nunca além do período pago), é conferida sem internet e renova sozinha quando faltam 10 dias ou menos. Pagamento atrasado: 5 dias de tolerância com aviso, depois os recursos pagos param.
- Versão do EZProof e do pacote precisam combinar (versão de contrato); se não combinarem, o EZProof recusa o pacote e diz para atualizar os dois.
- **Repositório privado e login:** o EZProof usa o login do GitHub que o Git já tem na máquina (no Windows, o Git Credential Manager). Se aparecer "o GitHub pediu login", rode `gh auth login` e depois `gh auth setup-git` uma vez ([ADR-0057](../adr/0057-login-do-git-do-sistema-para-repositorio-privado.md)).
- O código de empresa publicado antes da Sprint 36 continua no histórico público do Git, sob a licença FSL; só as versões novas ficam privadas.

## 8. Pendente para este manual virar oficial
- Trocar `npx ezproof` por instalação pública só depois que o pacote existir no npm (hoje o nome está livre, mas nada foi publicado).
- Um vídeo/GIF curto do fluxo de 5 minutos.
- Testar este passo a passo numa pasta limpa no Windows, macOS e Linux.
