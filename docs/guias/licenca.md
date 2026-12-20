# Licença dos recursos de empresa

> Status: Vivo · Atualizado: 2026-12-20 · Relacionados: [ADR-0053](../adr/0053-licenca-e-pacote-de-empresa.md), [runbook do servidor](runbook-servidor-de-licencas.md), [recursos para empresas](recursos-para-empresas.md)

O núcleo do ez-ai é grátis. Os recursos de empresa precisam de uma licença (um arquivo assinado, preso à sua máquina, conferido sem internet).

## O que é grátis e o que é pago
| Grátis | Pago (precisa de licença) |
|---|---|
| Instalação (`setup`, `init`), agentes e skills, modos leve, médio e complexo, G1 e G3 locais, log local e relatório de evidência sem assinatura, `audit repair`, `evidence verify`, `approver list`, `login status`, `hub status|verify|evidence` (conferir o hub e gerar a evidência, também no CI) | **hub**: hub de auditoria central (Git, servidor, S3), painel, `hub init|add|dashboard|serve|token|fetch`, `audit ship|archive`. **envio-automatico**: envio sozinho depois do G3 e nos hooks (sem licença só avisa). **oidc**: `ez-ai login`. **chave-externa**: `approver enroll` (aprovar G1/G3 com a chave já cadastrada nunca é trancado). **relatorio-assinado**: `evidence --sign`. **pacotes-de-conformidade**: instalar (`add`, `setup --with`, `apply`/`update` de pacote novo) `policy-owasp-agentic`, `policy-iso27001` e `policy-soc2`; quem já tem instalado continua usando |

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
| "esta licença foi emitida para outra máquina" | O arquivo veio de outra máquina ou o sistema foi reinstalado. Ative de novo (peça ao suporte para liberar a vaga antiga, se o limite estourou). |
| "limite de N máquina(s) do plano" | `ez-ai license deactivate` numa máquina que não usa mais, ou peça ao suporte. |
| "pagamento pendente" | Pague o próximo período; a licença volta a renovar sozinha. |
| "o relógio da máquina está atrasado" | Acerte a data e a hora do sistema. |
| "sem contato com o servidor" | Sem internet o ez-ai usa a licença que já tem (até 30 dias). Para tirar a licença daqui sem internet, `ez-ai license deactivate --force` (a vaga só volta quando o suporte liberar). |
