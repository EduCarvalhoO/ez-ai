# ADR-0054: Separar o código pago em repositório privado (@ez-ai/empresa) e carregá-lo por ponto de extensão

> Status: Aceito · Data: 2026-12-21 · Relacionados: [ADR-0012](0012-licenca-fsl-e-modelo-open-core.md), [ADR-0053](0053-licenca-e-pacote-de-empresa.md), [guia da licença](../guias/licenca.md), [mapa de módulos](../arquitetura/mapa-de-modulos.md)

## Contexto
O ADR-0053 colocou um portão de licença no próprio ez-ai e deixou a extração física do código pago como passo da publicação (D1), avisando que quem recompilasse o código aberto poderia tirar o portão. O Eduardo decidiu em 2026-12-21, ao abrir a Sprint 36: "se o cara conseguir o código todo de graça, ele não vai pagar pra ter; pode separar". Esta sprint faz a separação agora, antes de qualquer publicação no npm. O G1 foi aprovado por ele nessa mensagem.

## Alternativas e decisões
Cada decisão traz: recomendação, o que ela muda no projeto, as outras formas e por que foram ou não escolhidas.

### D1. Onde mora o código pago
- **Recomendado: repositório privado novo (`EduCarvalhoO/ezproof-empresa`) que gera o pacote `@ez-ai/empresa`, entregue pelo registro do servidor de licenças (ADR-0053 D5).** Impacto: quem instala só o ez-ai do npm ou do GitHub público não recebe hub, painel, S3, envio automático, OIDC, chave externa, relatório assinado, pacotes de norma nem o servidor de licenças; só quem paga recebe o pacote.
- Outras: (a) manter tudo no público com portão (ADR-0053 D1): barato, mas o portão é removível por recompilação, e foi exatamente o que o Eduardo recusou; (b) monorepo com pasta privada: o GitHub não esconde pasta de repositório público; (c) ofuscar ou minificar o código pago: frágil, hostil a auditor e não impede cópia; (d) fork privado do ez-ai inteiro: duplica o núcleo e as duas linhas divergem.

### D2. Como o núcleo público usa o pacote
- **Recomendado: import dinâmico de `@ez-ai/empresa` por uma interface tipada (`ExtensaoDeEmpresa`, em `src/cli/extensao-de-empresa.ts`) com número de versão do contrato (`VERSAO_DO_CONTRATO_DE_EMPRESA = 1`), só depois de o portão de licença liberar o comando.** O carregador separa três situações: pacote ausente (explica como obter), pacote que falha ao carregar e contrato incompatível (as duas recusam o comando). Impacto: o núcleo grátis nunca depende do pacote nem trava sem ele; trocar a interface exige subir o contrato nos dois repositórios.
- Outras: (a) programa separado (`ezproof-empresa` na linha de comando): isola melhor, mas duplica a leitura de configuração, de contexto e de licença e piora a experiência; (b) pasta de plugin indicada em configuração: abre a porta para o projeto mandar executar código qualquer; o nome fixo do pacote, instalado pela pessoa, mantém a regra do ADR-0018 (o harness nunca executa código vindo de pacote de projeto); (c) carregar sempre no início: executaria código do pacote até em comando grátis.

### D3. O que o pacote privado importa do núcleo
- **Recomendado: o `package.json` do ez-ai passa a ter `exports` com `./interno/*` (e o build gera declarações de tipos); o pacote privado importa módulos por `ez-ai/interno/...`.** Impacto: o pacote reaproveita contexto, auditoria, portas e contratos sem copiar código; essa superfície é interna, versionada junto com o contrato, e não é API pública para terceiros.
- Outras: (a) API pública curada: mais limpa, mas congela cedo uma superfície grande e custaria uma sprint inteira; (b) copiar os módulos para o privado: duplicação que diverge do núcleo.

### D4. O que fica público e o que vai
| Fica no repositório público (grátis) | Vai para o privado (`@ez-ai/empresa`) |
|---|---|
| agentes, regras, policy, modos de workflow, G1/G3 locais, log local encadeado, `audit repair`, relatório de evidência sem assinatura e `evidence verify`, criar, validar e usar pacote local, o portão de licença (verificação Ed25519) e o formato da licença | `hub *`, `audit ship\|archive\|sync\|approvals`, painel, servidor do hub, destino S3 e servidor, envio automático e lembretes, `login` (OIDC), `approver *` e `--with-key` (chave externa), `evidence --sign`, `evidence verify` de evidência da empresa, fonte dos pacotes de norma (`packs/`), servidor de licenças e `ops/licencas` |
- **Recomendado: esta divisão.** Impacto: leituras que o ADR-0053 chamava de livres de licença (`hub status`, `hub verify`, `audit approvals`, `login status`) continuam sem checagem de licença, mas agora precisam que o pacote esteja instalado, porque o código de conferência mora nele. Mitigação: a conferência da corrente de hash do log local e do relatório simples continua pública; quem recebe uma evidência da empresa (auditor) precisa do pacote ou de uma máquina da empresa para conferi-la. Isso é um custo aceito.
- Outras: manter um verificador somente leitura no público (auditor sem pacote): preserva a auditoria independente, mas exige manter duas cópias do formato do hub; fica como melhoria futura se um auditor reclamar.

### D5. Compartilhar pacote na empresa passa a ser pago
- **Recomendado: novo recurso de licença `pacotes-da-empresa` para `package sign` (assinar com a chave da empresa) e para `search` num catálogo próprio (diferente do oficial); hub e relatório assinado já eram pagos. Criar, validar e usar pacote local continua grátis.** Impacto: o que a empresa faz para distribuir pacotes internos exige licença; o dev solo que cria e usa o pacote na própria máquina não paga.
- Outras: (a) tudo grátis (ADR-0053): a empresa compartilha pacote sem pagar; (b) bloquear também `package new/add/check`: ia contra a promessa de núcleo útil e grátis. Limite honesto: `package sign` e o catálogo próprio ficam no núcleo público com portão (a assinatura por chave é um passo curto que qualquer um refaz com `openssl`); o valor pago real está no hub, no servidor, na chave externa, nas normas e no suporte.

### D6. Pacotes de norma (`packs/`)
- **Recomendado: a fonte (`packs/policy-owasp-agentic`, `policy-iso27001`, `policy-soc2`) mudou para o repositório privado; o portão na aquisição (`add`, `setup --with`, `apply`/`update`) continua no núcleo.** Impacto: o conteúdo novo das normas deixa de ser publicado no repositório público. Os repositórios de origem que o `add` usa hoje (`github.com/educarvalhoo/policy-*`) são externos a este repositório: se forem públicos, o conteúdo já publicado neles segue público.
- Outras: entregar os packs dentro do tarball do `@ez-ai/empresa` e fazer o `add` ler dali (fecha o furo, mas muda o fluxo de instalação, a assinatura Sigstore e o lockfile). **Fica para a próxima sprint** (em aberto abaixo).

### D7. O histórico do Git público
- **Recomendado: não reescrever o histórico e tratá-lo como aberto.** O código dos recursos pagos já publicado continua no histórico do repositório público sob a licença FSL (Functional Source License, permite ler e usar, proíbe concorrer; cada versão vira Apache 2.0 após 2 anos). Só as versões novas ficam privadas. O valor que se cobra é licença, servidor, atualizações e suporte, não o sigilo do código antigo. Impacto: quem clonou antes consegue o código antigo; a FSL proíbe uso concorrente, mas não impede tecnicamente.
- Outras: (a) reescrever o histórico com `filter-repo` e forçar o push: quebra clones, PRs e assinaturas, e não apaga cópias já feitas (não recomendado, e não foi feito); (b) **criar um repositório público novo sem histórico e arquivar o atual**: é a única forma de reduzir a exposição futura do código antigo; custa links, estrelas e o histórico de PRs. **Decisão do Eduardo, não tomada aqui.**

## Decisão
Aplicar D1 a D7. Código: `src/cli/extensao-de-empresa.ts` (contrato e carregador), `src/cli/empresa.ts` (quais comandos são do pacote), despacho em `src/cli/main.ts`, `evidence --sign` e `evidence verify` por funções injetadas em `src/core/comandos/evidencia.ts`. No privado: `src/cli/extensao.ts` implementa `ExtensaoDeEmpresa`; o CI compila o núcleo público ao lado e roda `scripts/teste-de-instalacao.mjs` (empacota e instala os dois e roda o ez-ai de verdade, com e sem o pacote).

## Consequências
- Positivas: o repositório público não tem mais o código dos recursos pagos nem do servidor de licenças; o núcleo continua inteiro e testado sem o pacote (testes com extensão falsa: sem licença, sem pacote, contrato incompatível, pacote que falha); o ciclo de licença do ADR-0053 não muda.
- Custos: dois repositórios para manter e publicar juntos; a interface `ExtensaoDeEmpresa` e `ez-ai/interno/*` precisam de disciplina de versão (mudou, sobe o contrato nos dois); o Docker do servidor de licenças agora é construído a partir de uma pasta com os dois clones.
- Riscos aceitos: histórico público (D7); `package sign` e catálogo próprio ainda têm só o portão no código aberto (D5); packs de norma já publicados em repositórios externos (D6); leitura de evidência da empresa depende do pacote (D4); o portão da licença mora no núcleo público, que quem tem o código pode editar (a barreira real é o código pago não estar no público; o servidor de licenças continua sendo a fonte da validade); `--with-key` não exige licença, por desenho do ADR-0053; o pacote opcional é procurado só no `node_modules` do ez-ai, e o escopo `@ez-ai` precisa estar reservado no npmjs e apontado ao registro privado (confusão de dependência); instalação global do ez-ai com o pacote em outro lugar não é aceita (instale os dois do mesmo jeito).

## Em aberto
Entrega dos packs pelo registro privado; verificador somente leitura no público para o auditor, se pedido; decisão do Eduardo sobre recriar o repositório público sem histórico; publicação do `@ez-ai/empresa` no registro de licenças (depende do servidor no ar).

## Gatilhos de revisão
Um cliente reclamar que não consegue auditar sem o pacote; o contrato mudar mais de uma vez por trimestre; o Eduardo decidir recriar o repositório público.
