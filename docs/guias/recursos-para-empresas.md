# Recursos para empresas: hub remoto, envio automático, painel, login corporativo e chave de aprovação

> Status: Estável · Atualizado: 2026-12-20 · Relacionados: [ADR-0051](../adr/0051-recursos-para-empresas-hub-remoto-painel-oidc-e-chave-externa.md), [auditoria central](auditoria-central.md), [guia do aprovador](guia-do-aprovador.md)
>
> Estes recursos precisam de licença (ADR-0053) e do pacote `@ezproof/empresa` (ADR-0054): veja o [guia da licença](licenca.md); sem a licença os comandos pagos param e nada é apagado; sem o pacote eles explicam como obtê-lo.

## Objetivo
Levar o hub de auditoria (ADR-0049) para o jeito que a empresa já opera: um servidor próprio ou um bucket S3 além do Git, envio sem esforço do dev, um painel para a liderança, login com a conta corporativa e aprovação de G1/G3 com chave física ou celular.

## 1. Escolher o destino do envio
Crie `.harness/audit-hub.json` no repositório de código e faça o PR (o job de servidor exige review para este arquivo). Três formas:

```json
{ "auditHubVersion": 0, "repo": "api", "auto": "after-gate",
  "destination": { "kind": "git", "path": "../ezproof-auditoria" } }
```
```json
{ "auditHubVersion": 0, "repo": "api", "auto": "after-gate",
  "destination": { "kind": "server", "url": "https://auditoria-ia.empresa.com" },
  "oidc": { "issuer": "https://login.empresa.com", "clientId": "ezproof" } }
```
```json
{ "auditHubVersion": 0, "repo": "api", "auto": "after-gate",
  "destination": { "kind": "s3", "bucket": "empresa-auditoria-ia", "region": "sa-east-1", "prefix": "ezproof" } }
```

- `repo` é o nome cadastrado no hub (`ezproof hub add api`).
- `auto: "after-gate"`: depois de cada G3 aprovado, o EZProof envia sozinho; se o envio falhar, só avisa. `auto: "always"` (Sprint 34) envia também a cada etapa e no início e fim da sessão. Com `git`, acrescente `"push": true` no `destination` para o EZProof fazer o commit e o push do clone ([automação do dev](automacao-do-dev.md)).
- Enviar à mão continua valendo: `ezproof audit ship` (sem flags, usa este arquivo).

## 2. Hub num bucket S3 (ou MinIO)
1. Crie o bucket privado com **Object Lock** (modo Compliance) e uma política que nega `s3:DeleteObject` a todos os devs.
2. Suba o cadastro uma vez: crie o hub numa pasta (`ezproof hub init` e `hub add`, como no guia da auditoria central) e copie `ezproof-hub.json` para a raiz do prefixo.
3. Cada dev define `AWS_ACCESS_KEY_ID` e `AWS_SECRET_ACCESS_KEY` (e `AWS_SESSION_TOKEN`, se temporárias) com permissão só de `GetObject`, `PutObject` e `ListBucket` no prefixo.
4. MinIO ou outro compatível: acrescente `"endpoint": "https://minio.empresa.com:9000"`.
5. Para conferir e gerar evidência: na pasta do projeto, `ezproof hub fetch --output ../hub` (ou `aws s3 sync s3://empresa-auditoria-ia/ezproof ../hub`) e depois `ezproof hub verify --project ../hub` e `ezproof hub evidence --project ../hub`.

## 3. Servidor próprio do hub
Numa máquina da empresa, com o clone do hub em `D:\auditoria\ezproof-auditoria` (ou `/srv/ezproof-auditoria`):
1. Gere um token por pessoa ou por CI: `ezproof hub token ana --role ship` (o token aparece uma vez; a linha JSON vai para a configuração).
2. Crie `servidor-do-hub.json` **fora** da pasta do hub:
   ```json
   { "serverVersion": 0,
     "tokens": [ { "name": "diretoria", "sha256": "<hex>", "roles": ["view"] } ],
     "oidc": { "issuer": "https://login.empresa.com", "audience": "ezproof",
               "shippers": ["empresa.com"], "viewers": ["cto@empresa.com"] } }
   ```
3. Suba: `ezproof hub serve --project D:\auditoria\ezproof-auditoria --config servidor-do-hub.json --bind 0.0.0.0 --port 8443 --tls-cert cert.pem --tls-key chave.pem`. Fora do `127.0.0.1` o TLS é obrigatório (ou um proxy HTTPS na mesma máquina).
4. Esperado: a linha `servidor do hub em https://...:8443 (painel em /dashboard)`.

O servidor só acrescenta: confere a corrente antes de aceitar cada pacote, nunca troca um arquivo e grava em `receipts/` quem enviou (atestado pelo token ou pelo login). Cada corrente é de quem enviou o primeiro pacote: outra pessoa não lê nem continua. O papel por e-mail exige `email_verified: true` no token (no Entra ID, configure a declaração ou use tokens do servidor). Faça backup da pasta e, se quiser o histórico no Git, um commit periódico dela.

## 4. Painel da empresa
- Arquivo: dentro do clone do hub, `ezproof hub dashboard --output painel.html`; abra no navegador (não precisa de internet).
- No servidor: `https://auditoria-ia.empresa.com/dashboard`; o navegador pede usuário e senha: qualquer usuário e o token de papel `view` como senha.
- O que mostra: repositórios e correntes, pessoas, G1/G3 por canal (`webauthn` = chave externa), bloqueios da policy, custo por mês e por agente e se o hub confere. Hub que não confere aparece em vermelho no topo.

## 5. Login corporativo (OIDC)
1. No provedor (Entra ID, Okta, Google Workspace, Keycloak), registre um app público com **fluxo de dispositivo** e escopos `openid email profile`. Anote o issuer e o client id.
2. Ponha o bloco `oidc` no `.harness/audit-hub.json` (seção 1).
3. Cada dev, na pasta do projeto: `ezproof login`. Esperado: um link e um código; abra no computador ou no celular e entre com a conta da empresa.
4. `ezproof login status` mostra quem está logado e até quando; `ezproof login logout` apaga o token.
O token fica em `~/.ezproof/`, fora do projeto. No CI, use `EZPROOF_HUB_TOKEN`.

## 6. Aprovar G1 e G3 com chave física ou celular
1. Cada aprovador cadastra a chave uma vez, na pasta do projeto: `ezproof approver enroll --id ana-yubikey --owner ana@empresa.com`. O terminal mostra um endereço `http://localhost:<porta>/...`; abra no navegador da mesma máquina, clique em **Usar a chave** e toque na chave (ou escolha o celular no QR code do navegador).
2. Faça o PR de `.harness/approver-keys.json`. Outro aprovador revisa (o job de servidor exige).
3. Para aprovar: `ezproof workflow step <item> G1 verified --agent human --with-key` e use a chave na página que abrir.
4. Depois do merge, copie o `.harness/approver-keys.json` aprovado para a **raiz do hub** (`approver-keys.json`, com commit no hub ou na pasta do servidor). É a cópia que vale: o arquivo do projeto, na máquina do dev, pode ser trocado por um agente; o `hub verify`, o servidor e o painel conferem cada assinatura contra a cópia do hub.
5. Para obrigar a chave em todo G1/G3: `"approval": { "requireKey": true }` no `.harness/workflow.json` (desligar depois exige review).
6. Para conferir no repositório: `ezproof audit approvals --keys <clone-do-hub>/approver-keys.json`. No hub: `ezproof hub verify`.
7. **Proteja a cópia do hub.** No hub Git, ponha `approver-keys.json` no `CODEOWNERS` com review obrigatório, e no CI do hub rode `ezproof hub verify --keys <approver-keys.json do repositório de código, já aprovado>`: assim um dev que commita no hub não planta uma chave. No S3, a política de escrita dos devs vale só para `repos/*`; a raiz fica com o administrador. Com gate assinado e nenhuma chave confiável, o `hub verify` falha (não só avisa).
8. Corrente vinda do Git para o servidor: ela não tem recibo, então ninguém a continua até o administrador gravar `receipts/<repo>/<corrente>/<pacote>.json` com a identidade do dono.

## Problemas comuns
| Sintoma | Causa | O que fazer |
|---|---|---|
| `o servidor do hub recusou o acesso (401)` | login expirado ou token errado | `ezproof login` de novo ou confira `EZPROOF_HUB_TOKEN` |
| `o pacote não fecha a corrente (422)` | envio interrompido ou hub diferente | rode `ezproof audit ship` de novo; persistindo, `hub verify` no servidor |
| `S3 recusou ... AccessDenied` | política do bucket | confira a política do prefixo (seção 2) |
| a página da chave diz `NotAllowedError` | cancelado ou tempo esgotado | rode o comando de novo e use a chave em até 2 minutos |
| `a chave usada não está cadastrada` | chave nova sem PR mergeado | faça o `approver enroll` e o PR |
