# Runbook: colocar o servidor de licenças no ar

> Status: Vivo · Atualizado: 2026-12-20 · Relacionados: [ADR-0053](../adr/0053-licenca-e-pacote-de-empresa.md), [guia da licença](licenca.md), [recursos para empresas](recursos-para-empresas.md)

Este passo a passo coloca o servidor de licenças (o programa que emite, renova e bloqueia as licenças e guarda o pacote pago) no servidor que você já tem (o do Straxify), com o domínio novo que você comprar. Faça só depois de o produto estar fechado. Cada passo diz a pasta, o terminal, o comando e o resultado esperado.

Termos: **SSH** (acesso remoto por terminal ao servidor), **Docker** e **Docker Compose** (programa que roda o servidor numa "caixa" isolada; já deve existir no servidor do Straxify), **Caddy** (programa que recebe o acesso do domínio e liga o cadeado HTTPS sozinho), **DNS** (o cadastro que diz qual IP atende o domínio), **webhook** (aviso automático que a Efí manda ao seu servidor quando um Pix é pago).

## 0. Antes de começar
- Domínio comprado. Escolha o nome do servidor, por exemplo `licencas.seudominio.com.br`.
- No painel do domínio (DNS), crie um registro **A** com o nome `licencas` apontando para o **IP do servidor do Straxify**. Resultado esperado: em 5 a 30 minutos, `nslookup licencas.seudominio.com.br` (no PowerShell do seu PC) mostra o IP do servidor.
- Se o servidor do Straxify já tem um proxy na porta 443 (Nginx, Caddy, Traefik), não suba o Caddy deste runbook: no passo 5 use o proxy que existe e aponte `licencas.seudominio.com.br` para a porta 8787 da caixa (o resto não muda).

## 1. Gerar o par de chaves (no seu PC)
A chave **privada** assina as licenças e nunca sai do servidor. A chave **pública** vai dentro do ez-ai e confere as licenças.
- Pasta: `D:\WorkSpace\harness-ai`. Terminal: PowerShell.
```powershell
node scripts/gerar-chave-de-licenca.mjs .tmp/license-signing-key.pem k1 --aplicar
npm run format
```
- Resultado esperado: "chave privada gravada em ...license-signing-key.pem" e "chave pública gravada em src/core/licenca/licenca.ts". Guarde uma cópia de `.tmp/license-signing-key.pem` num cofre de senhas (se perdê-la, todas as licenças precisam ser reemitidas; se vazar, qualquer um emite licença).
- Depois faça o commit da chave pública (`src/core/licenca/licenca.ts`) num PR, como qualquer mudança. A privada **não** entra no Git (a pasta `.tmp` já é ignorada).

## 2. Levar o projeto ao servidor
- Terminal: PowerShell no seu PC (substitua `usuario` e `IP-DO-SERVIDOR`).
```powershell
ssh usuario@IP-DO-SERVIDOR
```
- Resultado esperado: o prompt do servidor.
- No servidor:
```bash
git clone https://github.com/EduCarvalhoO/ez-ai.git ~/ez-ai
cd ~/ez-ai/ops/licencas
mkdir -p dados && chmod 700 dados && sudo chown 1000:1000 dados
cp servidor.exemplo.json dados/servidor.json
cp Caddyfile.exemplo Caddyfile
```
- Resultado esperado: a pasta `~/ez-ai/ops/licencas` com `dados/servidor.json` e `Caddyfile`. O `chown 1000:1000` deixa a "caixa" gravar na pasta de dados.

## 3. Copiar a chave privada e configurar
- Em **outro** terminal PowerShell no seu PC (pasta `D:\WorkSpace\harness-ai`):
```powershell
scp .tmp/license-signing-key.pem usuario@IP-DO-SERVIDOR:~/ez-ai/ops/licencas/dados/
```
- No servidor:
```bash
cd ~/ez-ai/ops/licencas
sudo chown 1000:1000 dados/license-signing-key.pem && chmod 600 dados/license-signing-key.pem
openssl rand -hex 32          # copie o resultado: é o segredo do webhook da Efí (o servidor recusa segredo com menos de 32 caracteres ou o texto do exemplo)
nano dados/servidor.json      # troque urlPublica (https://licencas.seudominio.com.br) e segredoDoWebhook
nano Caddyfile                # troque licencas.SEU-DOMINIO.com.br pelo seu domínio
```
- Resultado esperado: `servidor.json` com o seu domínio e o segredo; o `Caddyfile` com o seu domínio. O que cada campo faz está em `servidor.exemplo.json` (planos, quantas máquinas por plano, validade da licença de 30 dias e tolerância de 5).

## 4. Subir
```bash
cd ~/ez-ai/ops/licencas
docker compose up -d --build
docker compose ps
curl -s https://licencas.seudominio.com.br/healthz
```
- Resultado esperado: dois serviços `Up` (licencas e caddy) e a resposta `{"ok":true}`. Se o `curl` falhar por certificado, espere 1 minuto (o Caddy ainda está emitindo) e confira se o DNS do passo 0 já aponta para o servidor. Logs: `docker compose logs -f licencas`.

## 5. Cadastrar o primeiro cliente
```bash
cd ~/ez-ai/ops/licencas
A="docker compose exec licencas node dist/servidor-de-licencas/index.js --config /dados/servidor.json"
$A cliente criar --nome "Acme Ltda" --email contato@acme.com.br
```
- Resultado esperado: `cliente c_xxxxxxxxxxxx criado` e uma linha `código da conta: EZ-XXXXXX-...`. **O código aparece só uma vez**: entregue ao cliente por um canal seguro. O servidor guarda só o hash.
- A conta só ativa depois de um pagamento. Para um teste, marque pago à mão:
```bash
$A cliente pagar c_xxxxxxxxxxxx
$A cliente listar
```
- Resultado esperado: `pagoAte=` com a data de daqui a 30 dias. Comandos úteis: `cliente suspender|reativar <id>`, `cliente liberar-vaga <id> --maquina <início-da-impressão>`, `cliente novo-codigo <id>`.

## 6. Testar do lado do cliente (no PC, outro projeto qualquer)
- Pasta: qualquer. Terminal: PowerShell.
```powershell
$env:EZ_AI_LICENSE_CODE = "EZ-XXXXXX-..."
npx ez-ai license activate --server https://licencas.seudominio.com.br
npx ez-ai license status
```
- Resultado esperado: "licença ativada: plano empresa, válida até ..." e, no `status`, "válida (faltam 30 dia(s))". Teste também: `npx ez-ai hub status` funciona; `npx ez-ai license deactivate` devolve a vaga e o comando pago volta a pedir licença.

## 7. Cobrança com a Efí (Pix)
O fluxo: você cria a cobrança Pix na Efí, avisa o servidor qual é a cobrança, o cliente paga, a Efí avisa o servidor (webhook) e o servidor soma 30 dias. Pix que não chega = o período acaba sozinho (a licença expira no fim do ciclo, com 5 dias de tolerância e aviso).
1. Registre a URL do webhook na Efí para a sua chave Pix (consulte a documentação oficial: <https://dev.efipay.com.br/en/docs/api-pix/webhooks/>). A URL a registrar é `https://licencas.seudominio.com.br/webhook/efi?hmac=SEGREDO&ignorar=` (o `SEGREDO` é o `segredoDoWebhook` do passo 3). Como o servidor fica atrás do Caddy e não valida o certificado da Efí (mTLS), envie na chamada de registro o cabeçalho `x-skip-mtls-checking: true`: a defesa é o segredo na URL mais a lista de IPs (`ipsPermitidos`, hoje o IP que a Efí documenta).
2. Para cada cobrança: crie na Efí (a API de cobrança imediata devolve o `txid`, 26 a 35 letras e números) e registre no servidor:
```bash
$A cliente cobranca c_xxxxxxxxxxxx --txid SEU_TXID_AQUI --valor 49.90
```
3. Quando o cliente pagar, o `cliente listar` mostra o `pagoAte` avançando. Pix de valor menor que o registrado, repetido ou de `txid` desconhecido não soma nada (fica no registro de eventos).
- Ainda não coberto: assinatura recorrente da Efí e criação automática da cobrança. Não foi testado com a conta Efí real: faça o primeiro Pix de valor mínimo e confira.

## 8. Publicar o pacote pago (quando existir)
```bash
# no PC, depois de gerar o tarball (npm pack) do pacote @ez-ai/empresa:
scp ez-ai-empresa-0.1.0.tgz usuario@IP-DO-SERVIDOR:~/ez-ai/ops/licencas/dados/
# no servidor:
$A pacote publicar /dados/ez-ai-empresa-0.1.0.tgz
```
- Resultado esperado: `publicado @ez-ai/empresa@0.1.0`. O cliente instala com a licença como senha: no `.npmrc` do projeto dele, `@ez-ai:registry=https://licencas.seudominio.com.br/npm/` e `//licencas.seudominio.com.br/npm/:_authToken=<conteúdo do license.json, campo token>`; depois `npm install @ez-ai/empresa`.

## 9. Operação
- **Backup**: copie `~/ez-ai/ops/licencas/dados/` (o arquivo `licencas.json` e a chave) todo dia para fora do servidor; ele é o cadastro de clientes e pagamentos.
- **Atualizar**: `cd ~/ez-ai && git pull && cd ops/licencas && docker compose up -d --build`.
- **Rotação da chave**: gere uma chave nova com outro nome (`k2`), inclua a pública na lista da CLI (as duas valem durante a troca), publique uma versão nova do ez-ai, troque `kid` e a chave privada no servidor, e só retire a antiga depois que os clientes atualizarem.
- **Cliente parou de pagar**: nada a fazer; ao fim do ciclo a licença expira. Para bloquear já, `cliente suspender` (as renovações param; a licença em mãos vale até o fim dela, no máximo 30 dias).
- **Servidor fora do ar**: os clientes continuam usando (a licença vale 30 dias offline); só não renovam até o servidor voltar.
- **Eventos**: `licencas.json` guarda os últimos 1000 eventos (ativações, pagamentos, recusas) sem nenhum segredo.
