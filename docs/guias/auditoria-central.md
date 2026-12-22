# Auditoria central da empresa (hub de auditoria)

> Status: Estável · Atualizado: 2026-12-20 · Relacionados: [ADR-0049](../adr/0049-hub-de-auditoria-da-empresa.md), [relatório de evidência](relatorio-de-evidencia.md), [spec de auditoria](../specs/auditoria-e-evidencias.md), [recursos para empresas](recursos-para-empresas.md) (servidor, S3, envio automático, painel)
>
> O hub de auditoria é recurso de empresa: precisa de licença e do pacote `@ezproof/empresa` ([guia da licença](licenca.md), ADR-0054).

## Objetivo
Juntar num lugar só, na infraestrutura da empresa, o log de auditoria de todos os repositórios e de todos os devs, gerar um único pacote de evidência para o auditor e tirar da máquina os meses já guardados.

## Como funciona
- O log de cada dev fica na máquina dele, em `.harness/audit/` (nunca entra no Git do código).
- A empresa cria **um repositório Git só para auditoria** (o hub), por exemplo `empresa/ezproof-auditoria`.
- Cada dev roda `ezproof audit ship`, que grava no clone do hub um **pacote** com os eventos novos, e faz `git push` do hub.
- Cada máquina tem a própria pasta no hub (`repos/<repo>/<corrente>/`), então não há conflito entre devs.
- O hub confere a si mesmo: cada pacote precisa começar onde o anterior terminou, com o mesmo hash. Quem truncar ou reescrever o log local depois de enviar é barrado no próximo `audit ship`.

## 1. Criar o hub (uma vez, pela pessoa responsável pela auditoria)
1. No GitHub ou no GitLab da empresa, crie um repositório **privado** vazio, por exemplo `ezproof-auditoria`.
2. Proteja a branch principal:
   - GitHub: Settings > Rules > Rulesets > New branch ruleset, alvo a branch padrão, marque **Block force pushes** e **Restrict deletions**. Dê escrita só aos devs da empresa.
   - GitLab: Settings > Repository > Protected branches, branch padrão com "Allowed to force push" desligado.
3. No terminal, numa pasta de trabalho (ex.: `D:\WorkSpace`):
   ```
   git clone <url-do-ezproof-auditoria>
   cd ezproof-auditoria
   ezproof hub init acme
   ezproof hub add api --description "API principal"
   ezproof hub add mobile --description "App"
   git add -A
   git commit -m "chore(audit): cria o hub"
   git push
   ```
   Esperado: o hub passa a ter `ezproof-hub.json` (repositórios cadastrados), `.gitattributes` e `README.md`.
4. Copie o modelo de CI do hub, que confere tudo a cada push e uma vez por dia:
   - GitHub: [`docs/modelos/hub-verificacao.github.yml`](../modelos/hub-verificacao.github.yml) para `.github/workflows/verificar-hub.yml` do hub.
   - GitLab: [`docs/modelos/hub-verificacao.gitlab-ci.yml`](../modelos/hub-verificacao.gitlab-ci.yml) para `.gitlab-ci.yml` do hub.

O `.gitattributes` do hub marca `repos/**` com `-text` (sem troca de fim de linha, que mudaria o hash no Windows) e como gerado (`linguist-generated`, `gitlab-generated`), para os pacotes não poluírem a revisão. Se o hub já tinha `.gitattributes`, o `hub init` avisa e você acrescenta a linha à mão.

## 2. Enviar o log (cada dev, no fim de cada tarefa ou antes de abrir PR)
Com a automação da Sprint 34 ligada (`"auto": "always"` e `"push": true` no `.harness/audit-hub.json`, veja [automação do dev](automacao-do-dev.md)), o EZProof faz este passo sozinho, inclusive o push. O passo a passo abaixo é o manual.

Com o hub clonado ao lado do código (ex.: `D:\WorkSpace\ezproof-auditoria` e `D:\WorkSpace\api`):
1. Na pasta do código: `ezproof audit ship --hub ../ezproof-auditoria --repo api`
   Esperado: "Enviado ao hub: N evento(s) (seq A-B) da corrente <id>" e o passo a passo do Git.
2. Na pasta do hub:
   ```
   git pull --rebase
   git add repos/api
   git commit -m "chore(audit): api seq A-B"
   git push
   ```
Ou, numa linha só: `ezproof audit ship --hub ../ezproof-auditoria --repo api --push` (commit só da pasta da corrente e push). Rodar de novo sem eventos novos responde "Nada novo". `--dry-run` mostra o que seria enviado. O nome em `--repo` precisa estar cadastrado no hub (`ezproof hub add`).

Se o comando disser que o log local "foi truncado" ou "diverge do hub", **não continue**: alguém apagou ou reescreveu eventos já enviados. O hub tem a versão original.

## 3. Conferir o hub
Na pasta do hub: `ezproof hub status` (resumo por repositório e corrente) ou `ezproof hub verify` (falha se algo não confere).
Esperado: "Hub confere: N corrente(s), M evento(s), hashes e continuidade corretos". Problemas acusados: arquivo alterado, buraco na corrente, arquivo estranho e pasta de repositório não cadastrado.

## 4. Evidência da empresa para o auditor
Na pasta do hub:
1. `ezproof hub evidence --from 2026-10-01 --to 2026-12-31` (ou `--output <pasta>`; o padrão é `evidence/<instante>/`).
2. Esperado: "Evidência da empresa gravada em ..." e o hash do manifesto da empresa. Guarde o hash ou assine-o à parte.

A pasta tem `company-report.md` e `company-report.json` (resumo: repositórios, correntes, eventos, atores, controles com evidência) e uma subpasta `<repo>/<corrente>/` por máquina, cada uma no formato do [relatório de evidência](relatorio-de-evidencia.md). Se o hub não conferir, a evidência não sai.

O auditor confere, offline e em qualquer máquina: `ezproof evidence verify <pasta> --expect sha256:<hash>`. Esperado: "Evidência da empresa confere".

## 5. Arquivar meses fechados (opcional, para o log não crescer na máquina)
Depois que o hub recebeu o mês e o push foi feito, na pasta do código:
1. `ezproof audit archive --hub ../ezproof-auditoria --repo api --dry-run` (mostra o que sairia).
2. `ezproof audit archive --hub ../ezproof-auditoria --repo api`
   Esperado: "Arquivado: meses até AAAA-MM ... ficou a âncora .harness/audit/anchor.json".

**Faça o `git push` do hub antes de arquivar.** O EZProof confere o clone do hub, não o servidor: sem push, o clone na sua máquina é a única cópia.

Só saem meses fechados, com a corrente inteira no hub (contínua desde o seq 1), o mesmo hash em cada evento e sem etapa de item de workflow aberto. O mês corrente nunca sai. Só a pessoa roda este comando, nunca um agente. A âncora guarda o `seq` e o hash do último evento arquivado; a corrente local continua dela, e os meses arquivados ficam no hub.

## Recuperar um envio interrompido
Com o push ligado, o próximo envio faz isto sozinho (só para pacote nunca commitado).
Se o `audit ship` caiu no meio (ou dois rodaram ao mesmo tempo no mesmo clone), o `hub verify` acusa o pacote incompleto e o próximo `ship` recusa. Se esse pacote **ainda não foi commitado**, ele pode sair com segurança. Na pasta do hub:
1. `git status` (o pacote incompleto aparece como pasta não rastreada em `repos/<repo>/<corrente>/`).
2. `git clean -n repos/` (mostra o que seria apagado) e depois `git clean -fd repos/<repo>/<corrente>/<pasta-incompleta>`.
3. Na pasta do código, rode de novo `ezproof audit ship ...`.
Esperado: o pacote é recriado inteiro e o `hub verify` volta a conferir. Pacote **já commitado** nunca se apaga: abra um chamado com quem cuida da auditoria.

## Gotchas
- Se o `hub verify` avisar "mais de um remetente" numa corrente, confira no histórico do Git do hub quem enviou cada pacote: pode ser troca de e-mail do Git ou alguém continuando a corrente de outra pessoa com uma âncora forjada.
- Sem `--push` (ou `"push": true`), o EZProof não usa rede: o `git pull` e o `git push` do hub são seus.
- O ator e o `shippedBy` do pacote são o e-mail do Git, autodeclarado. Quem prova quem enviou é o provedor Git do hub (o commit e o push autenticados).
- O que ainda não foi enviado ao hub continua só na máquina, com o limite T-aud1 do [modelo de ameaças](../arquitetura/modelo-de-ameacas.md). Envie com frequência.
- Não edite nem apague pacotes no hub: o `hub verify` acusa, e a evidência da empresa deixa de sair.
- Âncora inválida trava o log da máquina (falha fechada). Relógio atrasado para um mês já arquivado também.
