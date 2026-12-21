# Licença dos recursos de empresa

> Status: Vivo · Atualizado: 2026-12-21 · Relacionados: [ADR-0053](../adr/0053-licenca-e-pacote-de-empresa.md), [ADR-0054](../adr/0054-separar-o-codigo-pago-em-repositorio-privado.md), [recursos para empresas](recursos-para-empresas.md)

O núcleo do ez-ai é grátis. Os recursos de empresa precisam de duas coisas, que vêm juntas com a assinatura:
1. **A licença**: um arquivo assinado, preso à sua máquina, conferido sem internet.
2. **O pacote `@ez-ai/empresa`**: o código dos recursos de empresa mora num repositório privado e é entregue só a quem paga, pelo registro do servidor de licenças (ADR-0054). Sem ele o ez-ai segue inteiro e grátis; os comandos de empresa dizem como obter.

## O que é grátis e o que é pago
| Grátis | Pago (precisa de licença) |
|---|---|
| Instalação (`setup`, `init`), agentes e skills, regras e policy, modos leve, médio e complexo, G1 e G3 locais, log local e relatório de evidência sem assinatura, `audit repair`, `evidence verify` (relatório simples), criar, validar e usar pacote local (`package new|add|check`), pacotes oficiais | **hub**: hub de auditoria central (Git, servidor, S3), painel, `hub init|add|dashboard|serve|token|fetch`, `audit ship|archive`. **envio-automatico**: envio sozinho depois do G3 e nos hooks (sem licença só avisa). **oidc**: `ez-ai login`. **chave-externa**: `approver enroll` (aprovar G1/G3 com a chave já cadastrada nunca é trancado). **relatorio-assinado**: `evidence --sign`. **pacotes-da-empresa**: compartilhar pacote na empresa (`package sign` com a chave da empresa e `search` num catálogo próprio). **pacotes-de-conformidade**: instalar (`add`, `setup --with`, `apply`/`update` de pacote novo) `policy-owasp-agentic`, `policy-iso27001` e `policy-soc2`; quem já tem instalado continua usando. Os comandos de **leitura** (`hub status|verify|evidence`, `audit approvals`, `approver list`, `login status|logout`, `evidence verify` de evidência da empresa) não conferem a licença, mas rodam no `@ez-ai/empresa`: precisam do pacote instalado |

## Instalar o pacote de empresa
Depois de ativar a licença, instale o pacote no mesmo lugar do ez-ai (a licença é a senha do registro; o endereço é o mesmo do servidor de licenças):
```bash
# No ARQUIVO DO USUÁRIO (~/.npmrc), nunca no .npmrc do projeto: o token é senha e não pode ir para o Git.
# Troque o endereço e o token pelo conteúdo do campo "token" de ~/.ez-ai/license.json
npm config set @ez-ai:registry https://licencas.exemplo.com.br/npm/
npm config set //licencas.exemplo.com.br/npm/:_authToken <token da licença>
npm install --save-dev @ez-ai/empresa      # no projeto; para o ez-ai global: npm install -g @ez-ai/empresa
```
Sempre defina a linha `@ez-ai:registry=` (ela impede o npm de buscar um pacote de mesmo nome no registro público, o ataque de "confusão de dependência"). O pacote precisa ficar onde o ez-ai o enxerga: no mesmo `node_modules` do ez-ai (projeto ou global); instale os dois do mesmo jeito, os dois no projeto ou os dois globais. O ez-ai só aceita o pacote que está na pasta `node_modules` dele (não procura em pastas acima). O ez-ai confere a versão do contrato e recusa um pacote que não combina com ele (atualize os dois). Sem o pacote, comando de empresa responde "o pacote @ez-ai/empresa não está instalado" e o resto do ez-ai segue normal.

## Ativar
Quem vende (o administrador do servidor de licenças) entrega o **endereço do servidor** e o **código da conta**. Na pasta de qualquer projeto, no terminal:
```bash
export EZ_AI_LICENSE_CODE="EZ-XXXXXX-XXXXXX-XXXXXX-XXXXXX"      # PowerShell: $env:EZ_AI_LICENSE_CODE = "..."
ez-ai license activate --server https://licencas.exemplo.com.br
ez-ai license status
```
O código vai pela variável para não ficar no histórico do terminal (`--code` existe, mas deixa rastro). Resultado esperado: "licença ativada: plano ..., válida até ..." e, no `status`, "válida (faltam 30 dia(s))". A licença fica em `~/.ez-ai/license.json` (ou em `EZ_AI_HOME`), com acesso só do seu usuário.

## Como funciona
- **Conferência**: a cada comando pago, o ez-ai confere a assinatura com a chave pública embutida, a máquina e a data. Não precisa de internet.
- **Presa à máquina**: copiar o `license.json` para outra máquina não funciona. O plano limita quantas máquinas (padrão 10); para trocar de máquina, rode `ez-ai license deactivate` na antiga (devolve a vaga).
- **Renovação**: automática em segundo plano quando faltam 10 dias ou menos, enquanto o pagamento estiver em dia (`ez-ai license renew` força). A licença vale até 30 dias e nunca além do período pago.
- **Pagamento atrasado**: depois de vencer, há 5 dias de tolerância com um aviso a cada comando; passado isso, os recursos pagos param.
- **Relógio**: voltar o relógio da máquina para ganhar tempo é detectado e a licença deixa de valer até o relógio voltar ao normal.

## Sem licença
Os comandos pagos param **antes** de tocar no projeto e dizem como ativar. O envio automático só avisa. Nada é apagado nem trancado: o log, as aprovações e o trabalho feito continuam onde estão, e o núcleo grátis segue funcionando.

## Problemas comuns
| Mensagem | O que fazer |
|---|---|
| "precisa de licença" | Rode `ez-ai license activate` (acima). |
| "o pacote @ez-ai/empresa não está instalado" | Instale o pacote (seção acima). Ele só vem para quem tem licença. |
| "fala o contrato N, e este ez-ai espera o M" | O ez-ai e o `@ez-ai/empresa` estão em versões que não combinam; atualize os dois. |
| "esta licença foi emitida para outra máquina" | O arquivo veio de outra máquina ou o sistema foi reinstalado. Ative de novo (peça ao suporte para liberar a vaga antiga, se o limite estourou). |
| "limite de N máquina(s) do plano" | `ez-ai license deactivate` numa máquina que não usa mais, ou peça ao suporte. |
| "pagamento pendente" | Pague o próximo período; a licença volta a renovar sozinha. |
| "o relógio da máquina está atrasado" | Acerte a data e a hora do sistema. |
| "sem contato com o servidor" | Sem internet o ez-ai usa a licença que já tem (até 30 dias). Para tirar a licença daqui sem internet, `ez-ai license deactivate --force` (a vaga só volta quando o suporte liberar). |
