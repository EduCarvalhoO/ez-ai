# ADR-0058: Pacotes fora do Git do cliente e configuração em YAML

> Status: Aceito · Data: 2026-12-22 · Relacionados: [ADR-0005](0005-distribuicao-git-lockfile.md), [ADR-0016](0016-governanca-por-nivel-de-enforcement.md), [ADR-0018](0018-invariantes-de-seguranca-da-instalacao.md), [ADR-0024](0024-nucleo-da-cli-parte-2-comandos-que-alteram-arquivos.md), [ADR-0025](0025-adapters-puros-que-projetam-o-pacote-nos-ambientes.md), [ADR-0027](0027-hooks-e-mcp-de-pacote-mesclados-em-arquivos-compartilhados.md), [ADR-0052](0052-automatizar-os-passos-do-dev.md), [ADR-0057](0057-login-do-git-do-sistema-para-repositorio-privado.md)

## Contexto
Até aqui o conteúdo do pacote instalado (`.harness/packages/`) e os arquivos projetados nos ambientes (`.claude/agents`, regras, skills) iam para o Git do projeto do cliente. Quem tem acesso ao projeto lia o conteúdo do pacote mesmo sem acesso ao repositório de origem, e cada mudança de pacote aparecia duas vezes (no repositório de pacotes e no projeto). Pedido do Eduardo (2026-12-22): ignorar os pacotes no Git; a empresa audita as mudanças dos pacotes dela no repositório próprio de pacotes; os pacotes oficiais informam o que mudou por notas de versão, com volta à versão anterior; o mínimo de arquivos no repositório do cliente, com configuração em YAML para o cliente entender.

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| A. Config em 2 YAMLs + lockfile JSON; pacotes e projetados fora do Git, baixados pelo lockfile (adotada) | Repositório limpo; governança em arquivo separado (CODEOWNERS); lockfile estável para o hash | Quem clona precisa baixar; repositório de pacotes fora do ar impede a instalação |
| B. Um YAML só | Menos arquivos | Mudar pacote e mudar governança passam pelo mesmo arquivo; o dono obrigatório do review não separa |
| C. Manter JSON e só ignorar os pacotes | Sem migração de formato | Não atende o pedido de configuração legível |
| D. Lockfile também em YAML | Uniformidade | Reformatar o arquivo poderia mudar o que o hash e a aprovação prendem |
| Não fazer agora | Nenhum custo | Conteúdo de pacote visível a quem só tem o projeto |

## Decisão
1. **No Git do cliente ficam:** `.harness/ez-ai.yaml` (pacotes, origens, catálogo, autoUpdate, `workflow`, `knowledge`, `profile`, `hub`), `.harness/ez-ai.policy.yaml` (`policy`, `mcp`, `roles`, `approvers`; o CODEOWNERS protege só a governança), `.harness/ez-ai.lock.json` (máquina escreve; JSON), os arquivos compartilhados que o ambiente exige (`.claude/settings.json` com o hook de arranque, `.mcp.json`, `AGENTS.md`) e `.harness/local/` do cliente. **Fora do Git:** `.harness/packages/`, os agentes, regras e skills projetados (lista por caminho no bloco gerenciado do `.gitignore`, nunca a pasta inteira) e `.harness/cache/`.
2. **YAML é só a forma em disco.** O núcleo continua pedindo os nomes canônicos de antes (`.harness/config.json`, `policy.json`...) e recebe o JSON equivalente de uma camada na porta de arquivos (`comArquivosYaml`, também usada para ler a base do PR no job de servidor). Projeto só com JSON antigo segue funcionando; o YAML, quando existe e traz a seção, vence. Os mesmos JSON Schemas validam o objeto.
3. **Parser seguro:** esquema YAML 1.2 "core" (`no` continua texto), sem alias/âncora expandida, chave duplicada é erro, `__proto__`/`constructor`/`prototype` recusados, tag explícita (`!!set`, `!foo`) e aviso do parser recusados, raiz precisa ser mapa, 128 KB e 64 níveis no máximo; chave de topo desconhecida em `ez-ai.policy.yaml` é erro (não desliga a governança em silêncio). YAML inválido falha e não cai calado no JSON antigo.
4. **Baixar pelo lockfile:** `ez-ai install` restaura o que o lockfile trava (commit, hash e assinatura conferidos como no `apply`), nunca resolve versão nova e nunca muda o lockfile; versão travada fora do intervalo ou hash diferente é erro. `ez-ai ensure` só confere (sem rede): pacote ausente, diferente do lockfile, arquivo projetado faltando ou pacote na configuração fora do lockfile (manda rodar `apply`). Cópia velha depois de `git pull` com lockfile novo não é "edição à mão": o ez-ai guarda em `.harness/cache/installed.json` o que instalou por último. `ez-ai setup` num projeto que já tem configuração com pacotes só baixa; sem configuração cria o padrão.
5. **Conferência a cada pedido (Claude Code):** o `apply` registra dois hooks de arranque em `.claude/settings.json`, com um lançador em JavaScript puro (`node -e`, sem shell e sem depender do PATH do ambiente: acha o `ez-ai` em `node_modules` do projeto ou numa entrada absoluta do PATH, como o hook de sessão do `workflow-feature`; hook enfraquecido é refeito): `UserPromptSubmit` roda `ez-ai hook ensure --project <pasta>` (baixa o que falta; se não consegue, sai com 2 e o pedido não roda) e `SessionStart` roda `hook ensure --session` (tenta baixar, nunca impede abrir). Nos demais ambientes (Copilot, Gemini CLI, Cursor, Codex) não há bloqueio por hook: vale a instrução e o CI (`install` antes de `validate`). Isto é dito na documentação (ADR-0016).
6. **Notas de versão e volta:** `update` mostra as seções do `CHANGELOG.md` do pacote entre a versão instalada e a nova (ou avisa que não há). `ez-ai rollback <pacote> [--to <versão>]` lista as versões e volta (fixando a versão exata na configuração, com as mesmas conferências do `update`). `autoUpdate` ganha `notify` (padrão do `setup`): só confere e mostra as notas; quem atualiza é a pessoa com `ez-ai update`. `official` continua como opção explícita.
7. **Migração:** `ez-ai migrate` passa JSON para YAML (conflito não apaga nada), cria o bloco do `.gitignore`, o hook de arranque e imprime o passo a passo do `git rm --cached` (o ez-ai não mexe no índice do Git).

## Consequências
- Repositório do cliente limpo; mudanças de pacote da empresa são auditadas no repositório de pacotes e, no projeto, aparecem como diff do lockfile.
- Sem o repositório de pacotes (fora do ar ou acesso perdido) quem clona não instala; o erro orienta (`gh auth setup-git`, ADR-0057). Cache local fica como evolução.
- O hook de arranque exige o `ez-ai` instalado (devDependency ou global) e Claude Code 2.1.295+ para `onFailure: block`; sem isso falha fechado com instrução ou, em versão anterior, pode falhar aberto (aviso já existente no `plan`).
- Hooks de pacote que rodam em paralelo ao `ensure` no mesmo `UserPromptSubmit` podem falhar uma vez antes do download; o `SessionStart` é quem normalmente baixa primeiro.
- Os nomes novos não herdam regras de CODEOWNERS escritas por nome (`config.json`, `policy.json`, `lock.json`); o `migrate` avisa e recomenda proteger `/.harness/` inteiro. Segue o risco T4 do modelo de ameaças para o lockfile.
- Arquivo projetado antigo diferente do que o lockfile projeta (clone em estado misto) é recusado como "arquivo seu": apague-o ou use `--force`.
- `install` passa pelo portão de licença de pacotes de norma como o `apply` (quem tem o pacote no lockfile não é barrado, ADR-0053): clonar o projeto baixa os pacotes já travados. Aceito; o portão segue na aquisição.
- Comentários do YAML sobrevivem às edições do ez-ai nas chaves que ele não troca; chaves trocadas perdem o comentário próprio.

## Gatilhos de revisão
- Pedido de uso offline ou espelho: cache local de pacotes.
- Ambiente que passe a oferecer hook com bloqueio: estender o `ensure` a ele.
- Queixa de lock em JSON: reavaliar YAML com formato canônico.
