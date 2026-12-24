# Automação do dev: o que o EZProof faz sozinho e o que continua com a pessoa

> Status: Estável · Atualizado: 2026-12-20 · Relacionados: [ADR-0052](../adr/0052-automatizar-os-passos-do-dev.md), [auditoria central](auditoria-central.md), [recursos para empresas](recursos-para-empresas.md), [manual](manual-do-usuario.md)
>
> O envio automático ao hub, os lembretes de login e o `hub fetch` vêm do pacote `@ezproof/empresa` ([guia da licença](licenca.md), ADR-0054); `setup` e a atualização dos oficiais são do núcleo grátis.

## Objetivo
Ligar a automação da Sprint 34: instalar com um comando, manter os pacotes oficiais na versão mais nova e enviar o log de auditoria ao hub (com push no Git) sem o dev rodar nada.

## 1. Instalar com um comando
Na pasta do projeto, no terminal:
```
npx ezproof setup
```
Com pacotes de norma: `npx ezproof setup --with policy-iso27001,policy-soc2` (também `policy-owasp-agentic`, `policy-lgpd` e `policy-bacen`).

Esperado: o setup cria `.harness/ezproof.yaml`, liga o catálogo oficial e `"autoUpdate": "notify"`, registra `educarvalhoo/workflow-feature` com `>=0.1.0 <1.0.0` (a versão mais nova assinada da série 0.x), roda o `apply` e termina em "Pronto.". Não precisa mexer em `allowedSources`: as origens oficiais (workflow-feature e `policy-*`) já vêm liberadas, e o catálogo vale pela configuração `catalog`. `ezproof list` mostra `confiança: official` quando a assinatura confere.

Se o apply pedir aprovação própria ou permissão nova, o setup para e mostra o comando: é decisão da pessoa, no terminal.

## 2. Pacotes oficiais sempre na versão mais nova
Com `"autoUpdate": "official"` (você liga; o setup deixa em `notify`), no início de cada sessão do Claude Code, no máximo uma vez por dia, o EZProof roda o `update` só dos pacotes oficiais:
- só instala se a assinatura do release conferir;
- se a versão nova pede permissão a mais ou aprovação própria, não troca nada e avisa o comando (`ezproof update --accept-permissions`);
- o lockfile e os arquivos mudam na pasta de trabalho: confira o diff e leve ao PR como qualquer mudança.
Troca de major (1.0) continua manual: mude o intervalo e rode `ezproof update`. Para desligar: `"autoUpdate": "off"`.

## 3. Envio do log sem tocar em nada
No `.harness/audit-hub.json` (PR com review de aprovador):
```json
{ "auditHubVersion": 0, "repo": "api", "auto": "always", "archive": "after-ship",
  "destination": { "kind": "git", "path": "../ezproof-auditoria", "push": true } }
```
- `"auto": "always"`: envia depois de cada etapa do workflow, no início e no fim de cada sessão (hooks do workflow-feature 0.11.0) e no `ezproof audit sync`. O que falhar vai de novo no próximo gatilho.
- `"push": true` (só no git): o EZProof faz commit **só da pasta da corrente desta máquina** e `git push` do clone, com a credencial Git que você já tem; se outro dev empurrou antes, faz `pull --rebase` e tenta de novo. Hooks do clone nunca rodam.
- `"archive": "after-ship"` (opcional): depois de um envio confirmado (push conferido no remoto, ou servidor/S3 que aceitou), arquiva os meses fechados. No git exige `"push": true`. Só roda no `ezproof audit ship` que você roda no terminal (nunca nos gatilhos automáticos nem pelo agente) e nunca com destino nesta máquina (loopback).
- Envio interrompido: com push ligado, o próximo envio tira sozinho o pacote incompleto que nunca foi commitado.
Para enviar agora, à mão: `ezproof audit ship` (ou `ezproof audit ship --hub ../ezproof-auditoria --repo api --push`).

Pré-requisito do push: o clone do hub **fora da pasta do projeto** (ex.: ao lado), com upstream configurado (`git push` funciona nele sem pedir senha no terminal: gerenciador de credenciais ou chave SSH). Se algum arquivo da corrente estiver ignorado pelo Git (`.gitignore` do hub ou global), o push não acontece e o EZProof avisa.

## 4. Hooks de sessão
O workflow-feature 0.11.0 instala dois hooks no `.claude/settings.json` (`sessao-inicio` e `sessao-fim`). Eles acham o EZProof instalado no projeto (`npm install --save-dev ezproof`) ou global e:
- no fim: gravam o consumo da sessão em `.harness/usage/sessions/` (o `ezproof cost` mostra) e enviam o log;
- no início: atualizam os oficiais, enviam o que faltou e lembram do login vencido ou de envio que falhou.
Nunca travam a sessão. Quem já tinha a 0.10.0 aceita a permissão nova uma vez: `ezproof update --accept-permissions`.

## 5. Hub em S3 e CI do hub
- Conferir sem AWS CLI: na pasta do projeto, `ezproof hub fetch --output ../hub-copia`, depois `ezproof hub verify --project ../hub-copia` (e `hub evidence`, `hub dashboard`). Arquivo local diferente do bucket é acusado, nunca trocado.
- Os modelos de CI do hub (`docs/modelos/hub-verificacao.*`) gravam o painel e, no dia 1 de cada mês, a evidência do mês anterior como artefato do job.

## 6. O que continua com a pessoa
G1 e G3; cadastrar a chave de aprovador; review e merge de PR de `audit-hub.json`, `allowedSources`, `trustRoots` e `approver-keys.json`; criar e proteger o hub e `hub add`; o código do `ezproof login` no navegador (o lembrete avisa quando vence); `audit repair` e `learn accept`; aceitar permissão nova de pacote.

## Gotchas
- Sem o EZProof instalado no projeto ou global, os hooks de sessão não fazem nada (avisam no terminal do Claude Code).
- O push usa a sua configuração Git: se o hub exige commit assinado, a assinatura também precisa funcionar sem prompt.
- O G3 aprovado por clique na IDE envia no próximo gatilho (etapa, fim da sessão ou `audit sync`), não na hora.
- O estado do último envio e da última atualização fica em `~/.ezproof/` (fora do projeto).
