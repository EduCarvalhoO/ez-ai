# Segurança do EZProof para quem usa

> Status: Estável · Atualizado: 2026-12-20 · Relacionados: [modelo de ameaças](../arquitetura/modelo-de-ameacas.md), [ADR-0018](../adr/0018-invariantes-de-seguranca-da-instalacao.md), [ADR-0035](../adr/0035-assinatura-sigstore-papeis-sbom-e-confianca-verificada.md), [SECURITY.md](../../SECURITY.md)

## Quando usar
Para saber o que o EZProof garante, o que não garante e como reduzir risco ao instalar pacotes de terceiros.

## O que ele garante
- **Pacote fixo:** o lockfile guarda a origem e o hash do conteúdo; conteúdo diferente do hash é recusado.
- **Permissões explícitas:** o pacote declara o que precisa; você vê e aprova no `plan`/`apply`. Mudança de permissões pede nova aprovação.
- **Sem scripts de terceiros por padrão** e sem executar programas que o pacote não declarou.
- **Dono não troca em silêncio:** mudança de identidade do dono do pacote é bloqueada até você aprovar.
- **Assinatura:** pacotes `verified`/`official` têm assinatura Sigstore conferida offline.
- **Auditoria local** encadeada; segredos são recusados no registro.
- **G1 e G3 são decisão de pessoa:** pela CLI só em terminal interativo, com o nome do item digitado; agente, script e CI são recusados ([ADR-0048](../adr/0048-endurecimento-pos-code-review.md)). Opcionalmente, com chave física ou celular ([recursos para empresas](recursos-para-empresas.md)).
- **Hub da empresa que confere a si mesmo:** cada pacote de log precisa continuar a corrente do anterior; truncar ou reescrever o log depois de enviado é barrado ([auditoria central](auditoria-central.md)).
- **Ferramentas do Claude Code sob a policy:** o `setup` instala um hook `PreToolUse` (`ezproof hook guard`) que confere Bash, Edit, Write, Read e afins contra a policy do projeto e barra o proibido, e acrescenta ao `permissions.deny` do `.claude/settings.json` o que o Claude Code sabe dizer. Falha fechada (erro, policy inválida ou demora barram). Os arquivos de governança (`ezproof.policy.yaml`, `ezproof.yaml`, `ezproof.lock.json`, `audit/`, `.claude/settings*.json`) a IA não edita. Toda recusa por policy, aqui e no MCP, vai para o log encadeado, sem o valor do parâmetro ([ADR-0062](../adr/0062-guarda-das-ferramentas-nativas-do-ambiente.md)).
- **Evidência conferível offline** pelo auditor, com hash do manifesto guardado fora da pasta ([relatório de evidência](relatorio-de-evidencia.md)).

## O que ele não garante
- Não prova que o conteúdo de um pacote assinado é bom, só quem o publicou.
- Não impede o modelo de IA de errar; os gates e validadores reduzem, não eliminam.
- Não há sandbox (isolamento de execução) para scripts de pacotes nesta versão.
- **A guarda de comandos é por texto:** barra o que a policy descreve (inclusive com espaços, aspas e caixa trocados), mas um comando montado por `$(...)`, variável, base64 ou script escrito antes pode escapar. Para adversário determinado use o sandbox do ambiente. O Claude Code tem esse hook testado; o Copilot, o Cursor e o Gemini CLI têm o mesmo hook (`ezproof hook guard <ia>`, instalado pelo `setup` nas IAs ligadas em `environments`) **ainda sem teste real**, então valem como "só orienta" até o spike ([ADR-0073](../adr/0073-guarda-de-ferramentas-no-copilot-cursor-e-gemini.md)). Limites: a pessoa pode apagar o hook local; ferramentas internas do Cursor que não passam pelos hooks ficam sem evento; o Gemini CLI deixa passar se o processo do hook falha por motivo diferente da saída 2. `AGENTS.md` segue por instrução e CI.
- Não garante conformidade com ISO 27001, SOC 2 ou OWASP: o mapa de controles é rascunho não revisado por auditor e só "apoia".
- O log local só vira prova depois de enviado ao hub; quem controla a máquina antes disso pode alterá-lo (limite T-aud1 do [modelo de ameaças](../arquitetura/modelo-de-ameacas.md)).
- A atualização automática dos pacotes oficiais só instala release assinado e sem permissão nova, mas quem controla o repositório oficial controla o que chega: use `autoUpdate: "off"` se não aceitar esse risco.

## Boas práticas
1. Use `minTrust: "verificado"` em projetos sérios.
2. Leia a lista de permissões antes de `--accept-permissions`.
3. Mantenha `approvers` com mais de uma pessoa e o ruleset de `docs/modelos/ruleset.json`.
4. Rode `ezproof validate --ci` no CI.
5. Relate vulnerabilidades pelo canal privado do [SECURITY.md](../../SECURITY.md); não abra issue pública.

## Varredura de conteúdo (`ezproof scan`)

O manifesto e a policy dizem o que um pacote *declara*; o `scan` olha o que os arquivos *dizem*. Ele procura, sem rede e sem executar nada, Unicode invisível, comando remoto (`curl | bash`), seção de pré-requisitos que manda rodar comando, imagem remota que vaza dados, hosts de captura, frontmatter que tenta se autoaprovar e frases de injeção de instrução ([ADR-0038](../adr/0038-scan-de-conteudo-agents-md-e-import.md)).

- `ezproof scan` varre todos os pacotes instalados; `ezproof scan <login/pacote>` ou `ezproof scan <pasta>` varre um só.
- `plan`, `apply` e `update` mostram um resumo dos achados. Por padrão só avisam.
- Para bloquear: `"scan": { "blockFrom": "alta" }` em `.harness/config.json` (vale também no `validate --ci`) ou `ezproof scan --block alta` no CI. Níveis: `low`, `medium`, `high`.
- **Não é prova de segurança.** Ajuda a revisão humana; texto malicioso novo ou ofuscado de outro jeito passa. Proteja `.harness/config.json` com CODEOWNERS para ninguém afrouxar o bloqueio sem revisão.

## Trazer regras que você já tem (`ezproof import`) e AGENTS.md

`ezproof import` lê `CLAUDE.md`, `.cursorrules`, `.github/copilot-instructions.md`, `AGENTS.md` e `GEMINI.md` e grava uma proposta de pacote local em `local-packages/<nome>` (nunca sobrescreve e não mexe nos originais). Revise, rode `ezproof add local:local-packages/<nome>` e `ezproof plan`. Para projetar as instruções num `AGENTS.md`, acrescente `agents-md` em `environments` da configuração: cada instrução vira um bloco `<!-- ezproof:inicio ... -->` e o resto do arquivo continua seu. O Codex e o Cursor leem esse `AGENTS.md` (`--environments codex` e `--environments cursor` ligam `agents-md`); para o Gemini CLI use `gemini-cli`, que faz o mesmo no `GEMINI.md` ([ADR-0055](../adr/0055-sdd-com-principios-analise-e-mais-ambientes.md)).
