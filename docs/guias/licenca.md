# Licença dos recursos de empresa

> Status: Vivo · Atualizado: 2026-12-25 · Relacionados: [ADR-0053](../adr/0053-licenca-e-pacote-de-empresa.md), [ADR-0054](../adr/0054-separar-o-codigo-pago-em-repositorio-privado.md), [recursos para empresas](recursos-para-empresas.md)

O núcleo do EZProof é grátis. Os recursos de empresa precisam de duas coisas, que vêm juntas com a assinatura:
1. **A licença**: um arquivo assinado, preso à sua máquina, conferido sem internet.
2. **O pacote `@ezproof/empresa`**: o código dos recursos de empresa mora num repositório privado e é entregue só a quem paga, pelo registro do servidor de licenças (ADR-0054). Sem ele o EZProof segue inteiro e grátis; os comandos de empresa dizem como obter.

## O que é grátis e o que é pago
| Grátis | Pago (precisa de licença) |
|---|---|
| Instalação (`setup`, `init`), agentes e skills, regras e policy, modos leve, médio e complexo, G1 e G3 locais, log local e relatório de evidência sem assinatura, `audit repair`, `evidence verify` (relatório simples), criar, validar e usar pacote local (`package new|add|check`), pacotes oficiais | **hub**: hub de auditoria central (Git, servidor, S3), painel, `hub init|add|dashboard|serve|token|fetch`, `audit ship|archive`. **envio-automatico**: envio sozinho depois do G3 e nos hooks (sem licença só avisa). **oidc**: `ezproof login`. **chave-externa**: `approver enroll` (aprovar G1/G3 com a chave já cadastrada nunca é trancado). **relatorio-assinado**: `evidence --sign`. **pacotes-da-empresa**: compartilhar pacote na empresa (`package sign` com a chave da empresa e `search` num catálogo próprio). **pacotes-de-conformidade**: instalar (`add`, `setup --with`, `apply`/`update` de pacote novo) `policy-owasp-agentic`, `policy-iso27001` e `policy-soc2`; quem já tem instalado continua usando. Os comandos de **leitura** (`hub status|verify|evidence`, `audit approvals`, `approver list`, `login status|logout`, `evidence verify` de evidência da empresa) não conferem a licença, mas rodam no `@ezproof/empresa`: precisam do pacote instalado |

## Instalar o pacote de empresa
Depois de ativar a licença, instale o pacote no mesmo lugar do EZProof (a licença é a senha do registro; o endereço é o mesmo do servidor de licenças):
```bash
# No ARQUIVO DO USUÁRIO (~/.npmrc), nunca no .npmrc do projeto: o token é senha e não pode ir para o Git.
# Troque o endereço e o token pelo conteúdo do campo "token" de ~/.ezproof/license.json
npm config set @ezproof:registry https://licencas.exemplo.com.br/npm/
npm config set //licencas.exemplo.com.br/npm/:_authToken <token da licença>
npm install --save-dev @ezproof/empresa      # no projeto; para o ezproof global: npm install -g @ezproof/empresa
```
Sempre defina a linha `@ezproof:registry=` (ela impede o npm de buscar um pacote de mesmo nome no registro público, o ataque de "confusão de dependência"). O pacote precisa ficar onde o EZProof o enxerga: no mesmo `node_modules` do EZProof (projeto ou global); instale os dois do mesmo jeito, os dois no projeto ou os dois globais. O EZProof só aceita o pacote que está na pasta `node_modules` dele (não procura em pastas acima). O EZProof confere a versão do contrato e recusa um pacote que não combina com ele (atualize os dois). Sem o pacote, comando de empresa responde "o pacote @ezproof/empresa não está instalado" e o resto do EZProof segue normal.

## Ativar
Quem vende (o administrador do servidor de licenças) entrega o **endereço do servidor** e o **código da conta**. Na pasta de qualquer projeto, no terminal:
```bash
export EZPROOF_LICENSE_CODE="EZ-XXXXXX-XXXXXX-XXXXXX-XXXXXX"      # PowerShell: $env:EZPROOF_LICENSE_CODE = "..."
ezproof license activate --server https://licencas.exemplo.com.br
ezproof license status
```
O código vai pela variável para não ficar no histórico do terminal (`--code` existe, mas deixa rastro). Resultado esperado: "licença ativada: plano ..., válida até ..." e, no `status`, "válida (faltam 30 dia(s))". A licença fica em `~/.ezproof/license.json` (ou em `EZPROOF_HOME`), com acesso só do seu usuário.

## Como funciona
- **Conferência**: a cada comando pago, o EZProof confere a assinatura com a chave pública embutida, a máquina e a data. Não precisa de internet.
- **Presa à máquina**: copiar o `license.json` para outra máquina não funciona. O plano limita quantas máquinas (padrão 10); para trocar de máquina, rode `ezproof license deactivate` na antiga (devolve a vaga).
- **Renovação**: automática em segundo plano quando faltam 10 dias ou menos, enquanto o pagamento estiver em dia (`ezproof license renew` força). A licença vale até 30 dias e nunca além do período pago.
- **Pagamento atrasado**: depois de vencer, há 5 dias de tolerância com um aviso a cada comando; passado isso, os recursos pagos param.
- **Relógio**: voltar o relógio da máquina para ganhar tempo é detectado e a licença deixa de valer até o relógio voltar ao normal.

## Usar em CI
As máquinas temporárias que rodam os testes (CI) usam um código próprio, o **código de CI** (`EZ-CI-...`): cada licença vale 2 horas e **não ocupa as vagas** dos computadores.

1. Em `/conta`, no cartão "Licença para CI", gere o código. Ele aparece uma vez.
2. Guarde-o como segredo do CI, com o nome `EZPROOF_LICENSE_CODE`. Nunca no repositório.
3. Ative no começo do job, antes de instalar o `@ezproof/empresa`. Exemplo no GitHub Actions (troque o endereço pelo do seu servidor de licenças):
```yaml
- name: Ativar a licença de CI
  shell: bash
  env:
    EZPROOF_LICENSE_CODE: ${{ secrets.EZPROOF_LICENSE_CODE }}
  run: |
    npx --yes ezproof license activate --server https://licencas.exemplo.com.br
    TOKEN=$(node -p "JSON.parse(require('fs').readFileSync(require('os').homedir()+'/.ezproof/license.json','utf8')).token")
    echo "::add-mask::$TOKEN"
    npm config set @ezproof:registry https://licencas.exemplo.com.br/npm/
    npm config set //licencas.exemplo.com.br/npm/:_authToken "$TOKEN"
- run: npm ci
```
4. No fim do job, `npx ezproof license deactivate` (num passo com `if: always()` e `continue-on-error: true`, porque uma licença já vencida responde erro) libera a máquina antes das 2 horas. É opcional.

Bom saber: há um teto de máquinas de CI ao mesmo tempo (padrão 50); a licença de CI não inclui login corporativo (`oidc`) nem cadastro de chave de aprovação (`chave-externa`), que são de pessoa; em job longo, repita o passo de ativação antes de usar o EZProof ou baixar pacotes de novo, porque a licença (e o token do npm, que é ela) vence em 2 horas e uma licença vencida não renova; trocar ou cancelar o código em `/conta` faz o antigo parar na hora. Não entregue o segredo a PR vindo de fork.

## Sem licença
Os comandos pagos param **antes** de tocar no projeto e dizem como ativar. O envio automático só avisa. Nada é apagado nem trancado: o log, as aprovações e o trabalho feito continuam onde estão, e o núcleo grátis segue funcionando.

## Problemas comuns
| Mensagem | O que fazer |
|---|---|
| "precisa de licença" | Rode `ezproof license activate` (acima). |
| "o pacote @ezproof/empresa não está instalado" | Instale o pacote (seção acima). Ele só vem para quem tem licença. |
| "fala o contrato N, e este EZProof espera o M" | O EZProof e o `@ezproof/empresa` estão em versões que não combinam; atualize os dois. |
| "esta licença foi emitida para outra máquina" | O arquivo veio de outra máquina ou o sistema foi reinstalado. Ative de novo (peça ao suporte para liberar a vaga antiga, se o limite estourou). |
| "limite de N máquina(s) do plano" | `ezproof license deactivate` numa máquina que não usa mais, ou peça ao suporte. |
| "pagamento pendente" | Pague o próximo período; a licença volta a renovar sozinha. |
| "o relógio da máquina está atrasado" | Acerte a data e a hora do sistema. |
| "sem contato com o servidor" | Sem internet o EZProof usa a licença que já tem (até 30 dias). Para tirar a licença daqui sem internet, `ezproof license deactivate --force` (a vaga só volta quando o suporte liberar). |

## Regras OWASP, ISO 27001, SOC 2, LGPD e Banco Central (espelho do servidor de licenças)

Os repositórios `policy-owasp-agentic`, `policy-iso27001`, `policy-soc2`, `policy-lgpd` (LGPD, Lei 13.709/2018) e `policy-bacen` (Resolução CMN 4.893/2021 e BCB 85/2021, de segurança cibernética) são privados. Eles apoiam controles e não garantem conformidade (ADR-0072). Com a licença ativa (`ezproof license status` mostra `válida`), instale assim, na pasta do projeto:

1. `ezproof setup --with policy-owasp-agentic,policy-iso27001,policy-soc2,policy-lgpd,policy-bacen` (escolha só os que a empresa precisa)
2. Resultado esperado: a saída diz `declarado em trustedHosts: licencas.ezproof.com.br` e `ezproof list` mostra os pacotes com assinatura verificada.

Se aparecer `o servidor de licenças recusou a licença desta máquina`, rode `ezproof license status` e depois `ezproof license renew`. Sem licença, o comando explica como obtê-la. A licença só é enviada ao servidor em que foi ativada, nunca ao GitHub (ADR-0061).

Limites a conhecer: (1) clone novo e CI instalam os pacotes pelo mesmo espelho, então cada máquina (inclusive runner de CI) precisa de licença ativada; para runner efêmero use o [código de CI](#usar-em-ci), que não gasta vagas; (2) pacote do espelho só instala com assinatura verificada, mesmo sem minTrust; (3) git 2.31 ou mais novo (o envio da licença usa GIT_CONFIG_COUNT).
