// Leitura dos argumentos da linha de comando (sem I/O): comandos, uso e validação das opções.
import { APELIDOS_DE_AMBIENTE } from '../core/manifesto/schema.js';
import { type ModoDeBloqueio, SEVERIDADES } from '../core/seguranca/scan.js';

export const COMANDOS = [
  'init',
  'list',
  'validate',
  'plan',
  'doctor',
  'explain',
  'add',
  'remove',
  'update',
  'apply',
  'export',
  'cost',
  'workflow',
  'knowledge',
  'benchmark',
  'hash-package',
  'scan',
  'import',
  'quality',
  'search',
  'audit',
  'mcp',
  'profile',
  'verify',
  'usage',
  'state',
  'curate',
  'learn',
  'evidence',
  'workspace',
  'matrix',
  'hub',
  'package',
  'board',
  'login',
  'approver',
  'setup',
  'hook',
  'license',
  'install',
  'ensure',
  'rollback',
  'migrate',
  'uninstall',
] as const;
export type Comando = (typeof COMANDOS)[number];

export const USO = [
  'Uso: ezproof --version (ou -v) para ver a versão instalada.',
  '     ezproof <comando> [--project <pasta>] [--dry-run]',
  'Comandos: init [--environments claude-code,copilot], list, validate, plan, doctor, explain gates,',
  '  setup [--with policy-owasp-agentic,policy-iso27001,policy-soc2,policy-lgpd,policy-bacen] [--environments ...] [--accept-permissions]',
  '                                        instala tudo de uma vez: init, catálogo oficial, workflow-feature e pacotes de norma na versão mais nova assinada, e apply; os pacotes oficiais já vêm liberados e se atualizam sozinhos no início da sessão ("autoUpdate": "official")',
  '  install [--force] [--accept-permissions]',
  '                                        baixa os pacotes que faltam, exatamente como o lockfile trava (commit e hash conferidos); pacote e arquivos projetados ficam fora do Git',
  '  ensure                                confere se os pacotes do lockfile estão baixados (sem rede); sai com erro e o passo a passo se faltar',
  '  rollback <login/pacote> [--to <versão>]',
  '                                        sem --to lista as versões publicadas; com --to volta o pacote àquela versão (fixa na configuração) mostrando as notas de versão',
  '  migrate                               passa o projeto para os arquivos novos (.harness/ezproof.yaml, ezproof.policy.yaml, ezproof.lock.json), cria o bloco do .gitignore e diz o que tirar do Git',
  '  hook session-start | session-end | ensure [--session] | guard      (guard [claude-code|copilot|cursor|gemini] = hook PreToolUse: confere a policy antes de Bash, Edit, Write... e barra o proibido) chamado pelos hooks do ambiente (ensure = confere e baixa os pacotes antes do pedido, e bloqueia se não conseguir): envia o log ao hub, grava o consumo da sessão, atualiza os oficiais e lembra do login; nunca trava a sessão',
  '  uninstall [--dry-run]                tira o ezproof do projeto antes do npm rm: remove pacotes e arquivos projetados, os hooks do .claude/settings.json, o bloco do .gitignore e a pasta .harness/ (guarda cópia em .ezproof-backup/; o log de auditoria e .harness/local/ ficam); só pessoa em terminal real, com confirmação',
  '  add <origem> [--range <intervalo>]   registra um pacote (https://github.com/<owner>/<repo> ou local:<pasta>)',
  '  remove <login/pacote>                 tira o pacote e apaga os arquivos instalados',
  '  apply [pacote...]                     instala o que a configuração pede (reproduz o lockfile)',
  '  update [pacote...]                    resolve de novo dentro do intervalo pedido',
  '  export                                envia ao coletor OTLP (Langfuse) os eventos de auditoria novos; só com telemetria na configuração; --dry-run mostra sem enviar',
  '  cost                                  mostra tokens e custo por agente, lidos da auditoria local (sem rede)',
  '  workflow analyze <item> --record [--base <ref>] [--pr <link>] [--board-items <arquivo.json>]   grava a ficha de mudança no log (ADR-0068)',
  '  workflow status <item> | step <item> <step> <result> --agent <id> [--usage <arquivo.json>] [--document <arq>] [--evidence <arq>] [--mode <light|medium|complex>] [--suggested-mode <modo>]',
  '  workflow suggest "<pedido>"      sugere o modo (light, medium, complex) e explica o porquê; a decisão é sua',
  '  workflow docs <arquivo> | workflow resume | workflow pending (o que espera por você: G1/G3) | workflow clarify <item> [--round <n>] | workflow trace <item>',
  '                                        registra etapas e gates, confere a completude de um documento e lista itens abertos ou parados',
  '  knowledge index | search <query> [--limit <n>] | map [folder] | catalog [--kind <tipo>] | evaluate [--export] | questions [--dry-run] | serve',
  '                                        serve = servidor MCP (stdio) com search/open/map; fontes extras em .harness/knowledge.json; mapa C0, índice C1 (node:sqlite) e métricas',
  '  package new <pasta> --name <login/pacote> --repository <url> [--trust-root <raiz>] [--description <texto>]',
  '  package add <pasta> <arquivo-ou-pasta-da-skill> [--type <tipo>] [--id <id>] | check <pasta> | sign <pasta> | guide [tópico]',
  '                                        cria, completa, confere (manifesto, scan, qualidade, assinatura), assina (EZPROOF_SIGNING_KEY) e explica a publicação de um pacote da empresa',
  '  package submit <pasta | login/pacote[@versão]> [--description <texto>] [--dry-run]',
  '                                        plano Empresa: envia a versão já publicada (tag v<versão>) para a fila de aprovação do painel; a empresa que liga a exigência só instala pacote aprovado',
  '  board connect <azure-devops|jira> --org <organização ou site> [--area <projeto>] [--token-env <VARIÁVEL>]   conecta o board da empresa (só pessoa)',
  '  board status | pattern questions | pattern save --from <padrao.json>   estado da conexão, perguntas do padrão e rascunho de pacote do padrão',
  '  hash-package <pasta>                   imprime o hash do conteúdo de uma pasta de pacote (o texto que o workflow de release assina com Sigstore)',
  '  scan [<login/pacote>|<pasta>] [--block low|medium|high]',
  '                                        varre o conteúdo dos pacotes atrás de Unicode oculto, comando remoto, URL de exfiltração, frontmatter perigoso e injeção de instrução; só avisa, salvo com --block ou "scan.blockFrom" na configuração (offline)',
  '  import [--package <login/nome>] [--output <pasta>]',
  '                                        lê CLAUDE.md, .cursorrules, .github/copilot-instructions.md, AGENTS.md e GEMINI.md e grava uma proposta de pacote local (nunca sobrescreve; --dry-run só mostra)',
  '  quality [<login/pacote>|<pasta>] [--strict] [--json]',
  '                                        confere agentes, skills e scripts contra o checklist de qualidade (descrição com gatilho, tamanho, tools, model, Gotchas, --help nos scripts); erro tranca, --strict tranca também por aviso (offline)',
  '  search <termo...> [--limit <n>]',
  '                                        pesquisa no catálogo assinado de pacotes fixado em "catalog" na configuração; só lista (o add continua conferindo tudo); sem rede além do Git do catálogo',
  '  mcp serve                        servidor MCP (stdio) do ezproof para usar em linguagem natural na IDE: ferramentas ez_* que chamam os mesmos comandos (status, etapa, plano, custo...) e a base de conhecimento; G1/G3, a decisão humana depois de uma escala e os comandos que instalam ou alteram pacotes (add, apply etc.) ficam só na CLI; ez_perfil só grava a ficha',
  '  profile [check | ask] [--scale <txt>] [--performance <txt>] [--availability <txt>] [--architecture <txt>]                  gera .harness/project-profile.json (stacks e comandos de teste/lint/build, módulos) e diz o que uma pessoa precisa preencher; check confere a ficha (G0); --dry-run só mostra',
  '  verify [<arquivo>]               sem argumento, lista os comandos de verificação da ficha do projeto (não executa nada); com o arquivo de saída de uma falha, mostra um resumo curto com segredos redigidos para o agente corrigir',
  '  usage <transcript.jsonl> [--output <arquivo>]',
  '                                   soma os tokens medidos de um transcript do Claude Code e grava o JSON de consumo para workflow step --usage (padrão: .harness/usage/<nome>.json)',
  '  state                            regenera .harness/state/STATE.md e state.json (visão legível do log: itens, etapa atual, próximas etapas, disjuntor); também é regenerado a cada workflow step; --dry-run só mostra',
  '  curate                           transforma os gates do log de auditoria em casos de avaliação rotulados (aprovado/recusado) em .harness/evals/dataset-traces.json; só metadados; --dry-run só mostra',
  '  learn [accept|reject <id>]       propõe gotchas a partir dos gates recusados no log (nada entra sem pessoa); accept grava em docs/gotchas.md depois do scan de conteúdo; só a pessoa, nunca um agente; --dry-run só mostra',
  '  audit repair                     sela a corrente quebrada do log de auditoria (guarda os originais em .harness/audit/sealed/) e recomeça do último evento íntegro; só a pessoa, nunca um agente; --dry-run só mostra',
  '  evidence [--from AAAA-MM-DD] [--to AAAA-MM-DD] [--output <pasta>] [--redact-paths] [--reconcile [--main <ref>]]',
  '                                   gera a pasta de evidencia para auditor (relatorio JSON e Markdown, trecho do log, manifesto com SHA-256) a partir do log, do lockfile, da policy e do apm.lock.yaml; offline; mapa de controles ISO 27001, SOC 2 e OWASP e RASCUNHO que so apoia, nao garante conformidade',
  '  evidence verify <pasta> [--expect sha256:<hex>] [--key <chave-publica.pem>]   confere offline uma pasta de evidencia: hashes, corrente do log, coerencia do relatorio e, com --key, quem emitiu',
  '  evidence --sign                  assina o manifesto da evidencia com a chave da empresa (variavel EZPROOF_SIGNING_KEY, EC P-256 ou RSA)',
  '  workspace init <nome> | add <repo> <caminho> [--role <papel>] [--description <texto>] | list | status | validate | context | evidence [--from ..] [--to ..]',
  '                                   trabalho que cruza repositorios (ex.: api e mobile): ezproof-workspace.json lista os repos; cada um mantem o proprio .harness/',
  '  audit ship --hub <clone-do-hub> --repo <nome>',
  '                                   envia ao hub de auditoria da empresa os eventos locais ainda não enviados (pacote novo, nunca por cima); depois faça git push do hub',
  '  audit archive --hub <clone-do-hub> --repo <nome>',
  '                                   tira da máquina os meses fechados que o hub já guarda com o mesmo hash e deixa a âncora; só a pessoa; --dry-run só mostra',
  '  hub init <nome> | add <repo> [--description <texto>] | status | verify | evidence [--from ..] [--to ..] [--output <pasta>]',
  '                                   roda dentro do clone do hub de auditoria da empresa: cadastra repositórios, confere todos os pacotes e gera a evidência da empresa inteira',
  '  audit ship                       sem --hub, usa .harness/audit-hub.json (destino git, server ou s3); "auto": "after-gate" envia sozinho depois do G3, "always" também a cada etapa e sessão; no git, "push": true (ou --push) faz commit da pasta da corrente e push',
  '  audit sync                       envia o que falta quando "auto" é "always" (o mesmo que os hooks fazem); falha só avisa',
  '  audit approvals [--keys <approver-keys.json do hub>]   lista cada G1/G3 do log com o canal e reconfere offline as assinaturas de chave externa',
  '  hub dashboard [--output <arquivo.html>]   grava o painel da empresa (HTML único, sem JavaScript): pessoas, aprovações, bloqueios, custo, integridade',
  '  hub serve --config <servidor.json> [--port 8443] [--bind 127.0.0.1] [--tls-cert <pem> --tls-key <pem>]',
  '                                   servidor do hub: recebe pacotes por HTTPS (token ou login OIDC), confere a corrente antes de aceitar e serve o painel em /dashboard',
  '  hub setup <empresa> [--project <pasta>] [--port 8443]   instala e liga o painel da empresa num comando (hub, configuração, primeiro administrador, modelos de implantação)',
  '  hub report <relatorio.html> --key <chave-publica.pem>   confere, sem rede, o relatório do auditor baixado do painel (assinado pelo servidor do hub)',
  '  hub token <nome> [--role ship,view,audit,admin]   gera um token do servidor do hub (mostrado uma vez) e a linha da configuração',
  '  login [status|logout] [--issuer <url> --client-id <id>]',
  '                                   login corporativo OIDC por dispositivo (link + código no navegador ou celular); sem flags usa "oidc" de .harness/audit-hub.json',
  '  approver enroll --id <id> --owner <e-mail> | approver list',
  '                                   cadastra a chave física ou passkey do celular de um aprovador em .harness/approver-keys.json (WebAuthn); só a pessoa',
  '  workflow step <item> G1|G3 <resultado> --agent human --with-key   assina o gate com a chave externa (obrigatório com approval.requireKey no workflow.json)',
  '  license activate [--server <https://...>] [--code <código>] | status | renew | deactivate [--force]',
  '                                   licença dos recursos de empresa (hub, envio automático, login OIDC, chave externa, relatório assinado, pacotes de norma): presa a esta máquina, conferida offline, renovada sozinha; o núcleo segue grátis e os logs nunca são apagados (código em EZPROOF_LICENSE_CODE)',
  '  matrix                           imprime a matriz publica do que cada ambiente bloqueia (gerada dos adapters; fica em docs/matriz-publica.md)',
  '  benchmark [--export]                pontua as tarefas de referência pelo log de auditoria (--export grava o dataset)',
  '  --project <pasta>      raiz do projeto (padrão: pasta atual)',
  '  validate --ci          recalcula policy e aprovações a partir do commit travado',
  '  validate --server    (job de CI) compara com a base: --base <ref> [--pr <n>] [--sha <sha>] [--repo <owner/repo>] [--checks a,b] [--require-evidence]; token em GITHUB_TOKEN',
  '  --dry-run              mostra o que seria feito sem gravar',
  '  --approve <id>         (apply/update) aprova um item de aprovação própria pelo id; repita a flag por item',
  '  --details             (plan/apply/update) mostra o texto completo do diff das instruções; o padrão é um resumo por componente',
  '  --force               (apply/update/remove) sobrescreve ou apaga arquivo instalado editado à mão, guardando cópia em .harness/local/',
  '  --accept-permissions   (apply/update) aceita permissões novas da versão resolvida',
  '',
].join('\n');

/** Flags de `profile` e o campo da ficha que cada uma preenche. */
export const CAMPOS_DA_FICHA: Readonly<Record<string, string>> = {
  '--scale': 'nonFunctional.scale',
  '--performance': 'nonFunctional.performance',
  '--availability': 'nonFunctional.availability',
  '--architecture': 'architecture.summary',
};

export interface Argumentos {
  readonly command: Comando;
  readonly project: string;
  readonly dryRun: boolean;
  readonly environments?: readonly string[];
  readonly posicionais: readonly string[];
  readonly version?: string;
  readonly approve: readonly string[];
  readonly force: boolean;
  readonly acceptPermissions: boolean;
  readonly ci: boolean;
  readonly requireEvidence: boolean;
  readonly server: boolean;
  readonly base?: string;
  readonly pr?: number;
  readonly sha?: string;
  readonly repo?: string;
  readonly checks: readonly string[];
  readonly agent?: string;
  readonly usage?: string;
  readonly document?: string;
  readonly evidence?: string;
  readonly mode?: string;
  readonly suggestedMode?: string;
  readonly round?: number;
  /** `workflow clarify --domain`: acrescenta perguntas de negócio, fora da nota (ADR-0055). */
  readonly domain: boolean;
  /** `workflow analyze --changed a,b`: arquivos alterados informados, no lugar do git. */
  readonly changed?: readonly string[];
  /** `workflow analyze --record`: grava a ficha de mudança no log (ADR-0068); `--pr <link>` e `--board-items <arquivo>` a completam. */
  readonly record: boolean;
  readonly prUrl?: string;
  readonly boardItems?: string;
  /** `evidence --redact-paths`: caminhos viram hash no relatório; `--reconcile [--main <ref>]`: concilia commits com as fichas. */
  readonly redactPaths: boolean;
  readonly reconcile: boolean;
  readonly main?: string;
  readonly export: boolean;
  readonly limit?: number;
  readonly kind?: string;
  readonly details: boolean;
  /** `profile --scale/--performance/--availability/--architecture`: respostas da ficha sem perguntar. */
  readonly respostasDaFicha: Readonly<Record<string, string>>;
  readonly strict: boolean;
  readonly json: boolean;
  readonly block?: ModoDeBloqueio;
  readonly package?: string;
  readonly output?: string;
  readonly from?: string;
  readonly expect?: string;
  readonly to?: string;
  readonly role?: string;
  readonly description?: string;
  /** Clone do hub de auditoria da empresa (`audit ship|archive`, ADR-0049). */
  readonly hub?: string;
  /** `package new` (ADR-0050): nome, repositório e raiz de chave do pacote; `package add`: tipo e id. */
  readonly name?: string;
  /** `evidence --sign`: assina o manifesto com EZPROOF_SIGNING_KEY; `evidence verify --key <pem>`: confere o emissor. */
  readonly sign: boolean;
  readonly key?: string;
  readonly repository?: string;
  /** `board connect` (ADR-0064): organização ou site, projeto e NOME da variável do token. */
  readonly org?: string;
  readonly area?: string;
  readonly tokenEnv?: string;
  readonly trustRoot?: string;
  readonly type?: string;
  readonly id?: string;
  /** Workflow: G1/G3 assinado com chave externa (ADR-0051). */
  readonly withKey: boolean;
  /** `audit ship --push`: commit da pasta da corrente e push do clone do hub (ADR-0052). */
  readonly push?: boolean;
  /** `hook ensure --session`: chamado ao abrir a sessão (baixa, nunca bloqueia). */
  readonly session?: boolean;
  /** `setup --with policy-iso27001,...`: pacotes de norma oficiais a instalar junto (ADR-0052). */
  readonly with?: readonly string[];
  /** `audit approvals --keys <arquivo>`: chaves confiáveis (as do hub). */
  readonly keys?: string;
  /** `approver enroll`: e-mail da pessoa dona da chave. */
  readonly owner?: string;
  /** `hub serve`: configuração, porta, endereço e TLS. */
  readonly config?: string;
  readonly port?: number;
  readonly bind?: string;
  readonly tlsCert?: string;
  readonly tlsKey?: string;
  /** `login`: provedor OIDC e app. */
  readonly issuer?: string;
  readonly clientId?: string;
  /** `license activate`: servidor de licenças e código da conta (ADR-0053). */
  readonly licenseServer?: string;
  readonly code?: string;
}

/** Quantos argumentos soltos (sem `--`) cada comando aceita; `undefined` = qualquer quantidade. */
const POSICIONAIS: Record<Comando, number | undefined> = {
  init: 0,
  list: 0,
  validate: 0,
  plan: 0,
  doctor: 0,
  explain: 1,
  add: 1,
  remove: 1,
  update: undefined,
  apply: undefined,
  export: 0,
  cost: 0,
  workflow: 4,
  knowledge: 2,
  benchmark: 0,
  'hash-package': 1,
  scan: 1,
  import: 0,
  quality: 1,
  search: undefined,
  audit: 1,
  mcp: 1,
  profile: 1,
  verify: 1,
  usage: 1,
  state: 0,
  curate: 0,
  learn: 2,
  evidence: 2,
  workspace: 3,
  matrix: 0,
  hub: 2,
  package: 3,
  board: 2,
  login: 1,
  approver: 1,
  setup: 0,
  hook: 2,
  license: 1,
  install: 0,
  ensure: 0,
  rollback: 1,
  migrate: 0,
  uninstall: 0,
};

export function lerArgumentos(args: readonly string[]): Argumentos | string {
  const [comando, ...resto] = args;
  if (!(COMANDOS as readonly string[]).includes(comando ?? '')) {
    return args.length === 0 ? 'nenhum argumento' : `argumento(s) não reconhecido(s): ${args.join(' ')}`;
  }
  const cmd = comando as Comando;
  const instala = cmd === 'apply' || cmd === 'update' || cmd === 'setup' || cmd === 'install';
  let projeto = '.';
  let dryRun = false;
  let forcar = false;
  let acceptPermissions = false;
  let ci = false;
  let requireEvidence = false;
  let servidor = false;
  let base: string | undefined;
  let pr: number | undefined;
  let sha: string | undefined;
  let repo: string | undefined;
  let checks: string[] = [];
  let ambientes: string[] | undefined;
  let versao: string | undefined;
  let agente: string | undefined;
  let consumo: string | undefined;
  let documento: string | undefined;
  let evidencia: string | undefined;
  let modoDoItem: string | undefined;
  let modoSugerido: string | undefined;
  let dominio = false;
  let alterados: string[] | undefined;
  let gravarFicha = false;
  let linkDoPr: string | undefined;
  let itensDoBoard: string | undefined;
  let ocultarCaminhos = false;
  let conciliar = false;
  let principal: string | undefined;
  let exportar = false;
  let limite: number | undefined;
  let rodada: number | undefined;
  let tipo: string | undefined;
  let detalhes = false;
  let bloquear: ModoDeBloqueio | undefined;
  let pacote: string | undefined;
  let saida: string | undefined;
  let de: string | undefined;
  let esperado: string | undefined;
  let ate: string | undefined;
  let papel: string | undefined;
  let descricao: string | undefined;
  let hub: string | undefined;
  let nomeDoPacote: string | undefined;
  let assinar = false;
  let naSessao = false;
  let chave: string | undefined;
  let repositorio: string | undefined;
  let organizacao: string | undefined;
  let area: string | undefined;
  let variavelDoToken: string | undefined;
  let raiz: string | undefined;
  let tipoDoComponente: string | undefined;
  let idDoComponente: string | undefined;
  let estrito = false;
  let comChave = false;
  let empurrar = false;
  let com: string[] = [];
  let chaves: string | undefined;
  let dono: string | undefined;
  let configuracao: string | undefined;
  let porta: number | undefined;
  let endereco: string | undefined;
  let certificado: string | undefined;
  let chaveTls: string | undefined;
  let emissor: string | undefined;
  let cliente: string | undefined;
  let servidorDeLicencas: string | undefined;
  let codigoDaConta: string | undefined;
  let json = false;
  const aprovar: string[] = [];
  const respostasDaFicha: Record<string, string> = {};
  const posicionais: string[] = [];
  for (let i = 0; i < resto.length; i++) {
    const a = resto[i] ?? '';
    const proximo = resto[i + 1];
    const valor = proximo === undefined || proximo.startsWith('--') ? undefined : proximo;
    if (a === '--dry-run') dryRun = true;
    else if (a === '--project' && valor !== undefined) projeto = resto[++i] ?? '.';
    else if (a === '--with' && valor !== undefined && cmd === 'setup')
      com = (resto[++i] ?? '').split(',').filter(Boolean);
    else if (a === '--environments' && valor !== undefined && (cmd === 'init' || cmd === 'setup'))
      ambientes = [
        ...new Set(
          (resto[++i] ?? '')
            .split(',')
            .map((n) => n.trim())
            .flatMap((n): string[] =>
              Object.hasOwn(APELIDOS_DE_AMBIENTE, n) ? [...(APELIDOS_DE_AMBIENTE[n] ?? [n])] : [n],
            ),
        ),
      ];
    else if (a === '--range' && valor !== undefined && cmd === 'add') versao = resto[++i];
    else if (a === '--approve' && valor !== undefined && instala) aprovar.push(resto[++i] ?? '');
    else if (a === '--details' && (cmd === 'plan' || instala)) detalhes = true;
    else if (a === '--force' && (instala || cmd === 'remove' || cmd === 'license')) forcar = true;
    else if (a === '--server' && valor !== undefined && cmd === 'license') servidorDeLicencas = resto[++i];
    else if (a === '--code' && valor !== undefined && cmd === 'license') codigoDaConta = resto[++i];
    else if (a === '--ci' && cmd === 'validate') ci = true;
    else if (a === '--require-evidence' && cmd === 'validate') requireEvidence = true;
    else if (a === '--server' && cmd === 'validate') servidor = true;
    else if (a === '--base' && valor !== undefined && (cmd === 'validate' || cmd === 'workflow')) base = resto[++i];
    else if (a === '--domain' && cmd === 'workflow') dominio = true;
    else if (a === '--changed' && valor !== undefined && cmd === 'workflow')
      alterados = (resto[++i] ?? '').split(',').filter(Boolean);
    else if (a === '--pr' && valor !== undefined && cmd === 'validate') pr = Number(resto[++i]);
    else if (a === '--record' && cmd === 'workflow') gravarFicha = true;
    else if (a === '--pr' && valor !== undefined && cmd === 'workflow') linkDoPr = resto[++i];
    else if (a === '--board-items' && valor !== undefined && cmd === 'workflow') itensDoBoard = resto[++i];
    else if (a === '--redact-paths' && cmd === 'evidence') ocultarCaminhos = true;
    else if (a === '--reconcile' && cmd === 'evidence') conciliar = true;
    else if (a === '--main' && valor !== undefined && cmd === 'evidence') principal = resto[++i];
    else if (a === '--sha' && valor !== undefined && cmd === 'validate') sha = resto[++i];
    else if (a === '--repo' && valor !== undefined && (cmd === 'validate' || cmd === 'audit')) repo = resto[++i];
    else if (a === '--hub' && valor !== undefined && cmd === 'audit') hub = resto[++i];
    else if (a === '--checks' && valor !== undefined && cmd === 'validate')
      checks = (resto[++i] ?? '').split(',').filter(Boolean);
    else if (a === '--agent' && valor !== undefined && cmd === 'workflow') agente = resto[++i];
    else if (a === '--usage' && valor !== undefined && cmd === 'workflow') consumo = resto[++i];
    else if (a === '--document' && valor !== undefined && cmd === 'workflow') documento = resto[++i];
    else if (a === '--evidence' && valor !== undefined && cmd === 'workflow') evidencia = resto[++i];
    else if (a === '--mode' && valor !== undefined && cmd === 'workflow') modoDoItem = resto[++i];
    else if (a === '--round' && valor !== undefined && cmd === 'workflow') rodada = Number(resto[++i]);
    else if (a === '--suggested-mode' && valor !== undefined && cmd === 'workflow') modoSugerido = resto[++i];
    else if (a === '--export' && (cmd === 'knowledge' || cmd === 'benchmark')) exportar = true;
    else if (a === '--limit' && valor !== undefined && (cmd === 'knowledge' || cmd === 'search'))
      limite = Number(resto[++i]);
    else if (a === '--kind' && valor !== undefined && cmd === 'knowledge') tipo = resto[++i];
    else if (a === '--block' && valor !== undefined && cmd === 'scan') {
      const modo = resto[++i] ?? '';
      if (!(SEVERIDADES as readonly string[]).includes(modo)) return '--block aceita baixa, media ou alta';
      bloquear = modo as ModoDeBloqueio;
    } else if (cmd === 'profile' && Object.hasOwn(CAMPOS_DA_FICHA, a)) {
      if (valor === undefined) return `${a} precisa de um texto (ex.: ${a} "até 1.000 usuários por dia")`;
      respostasDaFicha[CAMPOS_DA_FICHA[a] ?? a] = resto[++i] ?? '';
    } else if (a === '--package' && valor !== undefined && cmd === 'import') pacote = resto[++i];
    else if (
      a === '--output' &&
      valor !== undefined &&
      (cmd === 'import' || cmd === 'usage' || cmd === 'evidence' || cmd === 'hub')
    )
      saida = resto[++i];
    else if (
      a === '--from' &&
      valor !== undefined &&
      (cmd === 'evidence' || cmd === 'workspace' || cmd === 'hub' || cmd === 'board')
    )
      de = resto[++i];
    else if (a === '--expect' && valor !== undefined && cmd === 'evidence') esperado = resto[++i];
    else if (
      a === '--to' &&
      valor !== undefined &&
      (cmd === 'evidence' || cmd === 'workspace' || cmd === 'hub' || cmd === 'rollback')
    )
      ate = resto[++i];
    else if (a === '--role' && valor !== undefined && (cmd === 'workspace' || cmd === 'hub')) papel = resto[++i];
    else if (
      a === '--description' &&
      valor !== undefined &&
      (cmd === 'workspace' || cmd === 'hub' || cmd === 'package')
    )
      descricao = resto[++i];
    else if (a === '--session' && cmd === 'hook') naSessao = true;
    else if (a === '--sign' && cmd === 'evidence') assinar = true;
    // `hub report <relatorio.html> --key <chave-publica.pem>`: conferência do relatório do auditor (pacote de empresa).
    else if (a === '--key' && valor !== undefined && (cmd === 'evidence' || cmd === 'hub')) chave = resto[++i];
    else if (a === '--name' && valor !== undefined && cmd === 'package') nomeDoPacote = resto[++i];
    else if (a === '--org' && valor !== undefined && cmd === 'board') organizacao = resto[++i];
    else if (a === '--area' && valor !== undefined && cmd === 'board') area = resto[++i];
    else if (a === '--token-env' && valor !== undefined && cmd === 'board') variavelDoToken = resto[++i];
    else if (a === '--repository' && valor !== undefined && cmd === 'package') repositorio = resto[++i];
    else if (a === '--trust-root' && valor !== undefined && cmd === 'package') raiz = resto[++i];
    else if (a === '--type' && valor !== undefined && cmd === 'package') tipoDoComponente = resto[++i];
    else if (a === '--id' && valor !== undefined && (cmd === 'package' || cmd === 'approver'))
      idDoComponente = resto[++i];
    else if (a === '--with-key' && cmd === 'workflow') comChave = true;
    else if (a === '--push' && cmd === 'audit') empurrar = true;
    else if (a === '--keys' && valor !== undefined && (cmd === 'audit' || cmd === 'hub')) chaves = resto[++i];
    else if (a === '--owner' && valor !== undefined && cmd === 'approver') dono = resto[++i];
    else if (a === '--config' && valor !== undefined && cmd === 'hub') configuracao = resto[++i];
    else if (a === '--port' && valor !== undefined && cmd === 'hub') porta = Number(resto[++i]);
    else if (a === '--bind' && valor !== undefined && cmd === 'hub') endereco = resto[++i];
    else if (a === '--tls-cert' && valor !== undefined && cmd === 'hub') certificado = resto[++i];
    else if (a === '--tls-key' && valor !== undefined && cmd === 'hub') chaveTls = resto[++i];
    else if (a === '--issuer' && valor !== undefined && cmd === 'login') emissor = resto[++i];
    else if (a === '--client-id' && valor !== undefined && cmd === 'login') cliente = resto[++i];
    else if (a === '--strict' && cmd === 'quality') estrito = true;
    else if (a === '--json' && cmd === 'quality') json = true;
    else if (a === '--accept-permissions' && instala) acceptPermissions = true;
    else if (!a.startsWith('--')) posicionais.push(a);
    else return `argumento(s) não reconhecido(s): ${resto.slice(i).join(' ')}`;
  }
  const maximo = POSICIONAIS[cmd];
  if (maximo !== undefined && posicionais.length > maximo) {
    return `argumento(s) não reconhecido(s): ${posicionais.slice(maximo).join(' ')}`;
  }
  // Em `hub`, `--key` é só do `report`. Nos outros (verify, evidence, serve) a opção de chaves é `--keys`: aceitar
  // `--key` ali e ignorar faria um erro de digitação conferir contra as chaves do próprio hub sem avisar.
  if (cmd === 'hub' && chave !== undefined && posicionais[0] !== 'report') {
    return 'argumento(s) não reconhecido(s): --key (em "hub" só o "report" usa --key; para chaves de aprovador use --keys)';
  }
  if ((cmd === 'add' || cmd === 'remove') && posicionais.length !== 1) {
    return cmd === 'add' ? '"add" precisa de uma origem' : '"remove" precisa do nome do pacote (login/pacote)';
  }
  if (servidor && (!base || !repo)) return '--server precisa de --base <ref> e --repo <owner/repo>';
  if (pr !== undefined && !Number.isInteger(pr)) return '--pr precisa de um número';
  if (rodada !== undefined && (!Number.isInteger(rodada) || rodada < 1))
    return '--round precisa de um inteiro positivo';
  if (porta !== undefined && (!Number.isInteger(porta) || porta < 1 || porta > 65535))
    return '--port precisa de um inteiro de 1 a 65535';
  if (limite !== undefined && (!Number.isInteger(limite) || limite < 1))
    return '--limit precisa de um inteiro positivo';
  const gravaArquivos =
    cmd !== 'list' &&
    cmd !== 'validate' &&
    cmd !== 'doctor' &&
    cmd !== 'explain' &&
    cmd !== 'cost' &&
    cmd !== 'workflow' &&
    cmd !== 'knowledge' &&
    cmd !== 'benchmark' &&
    cmd !== 'hash-package' &&
    cmd !== 'scan' &&
    cmd !== 'quality' &&
    cmd !== 'search' &&
    cmd !== 'mcp' &&
    cmd !== 'matrix' &&
    cmd !== 'login' &&
    cmd !== 'license' &&
    cmd !== 'hook' &&
    cmd !== 'ensure' &&
    cmd !== 'verify';
  // export --dry-run não grava nada: mostra o que enviaria.
  const geraPerguntas = cmd === 'knowledge' && posicionais[0] === 'questions';
  if (dryRun && !gravaArquivos && !geraPerguntas) return `--dry-run não se aplica a "${cmd}" (ele não altera arquivos)`;
  return {
    command: cmd,
    project: projeto,
    dryRun,
    posicionais,
    approve: aprovar,
    force: forcar,
    acceptPermissions,
    ci,
    requireEvidence,
    server: servidor,
    checks,
    export: exportar,
    domain: dominio,
    ...(alterados ? { changed: alterados } : {}),
    record: gravarFicha,
    ...(linkDoPr ? { prUrl: linkDoPr } : {}),
    ...(itensDoBoard ? { boardItems: itensDoBoard } : {}),
    redactPaths: ocultarCaminhos,
    reconcile: conciliar,
    ...(principal ? { main: principal } : {}),
    details: detalhes,
    strict: estrito,
    json,
    sign: assinar,
    ...(naSessao ? { session: true } : {}),
    withKey: comChave,
    ...(empurrar ? { push: true } : {}),
    ...(com.length > 0 ? { with: com } : {}),
    ...(chaves ? { keys: chaves } : {}),
    ...(dono ? { owner: dono } : {}),
    ...(configuracao ? { config: configuracao } : {}),
    ...(porta !== undefined ? { port: porta } : {}),
    ...(endereco ? { bind: endereco } : {}),
    ...(certificado ? { tlsCert: certificado } : {}),
    ...(chaveTls ? { tlsKey: chaveTls } : {}),
    ...(emissor ? { issuer: emissor } : {}),
    ...(cliente ? { clientId: cliente } : {}),
    ...(servidorDeLicencas ? { licenseServer: servidorDeLicencas } : {}),
    ...(codigoDaConta ? { code: codigoDaConta } : {}),
    ...(chave ? { key: chave } : {}),
    ...(limite !== undefined ? { limit: limite } : {}),
    ...(tipo ? { kind: tipo } : {}),
    ...(bloquear ? { block: bloquear } : {}),
    respostasDaFicha,
    ...(pacote ? { package: pacote } : {}),
    ...(saida ? { output: saida } : {}),
    ...(de ? { from: de } : {}),
    ...(esperado ? { expect: esperado } : {}),
    ...(nomeDoPacote ? { name: nomeDoPacote } : {}),
    ...(repositorio ? { repository: repositorio } : {}),
    ...(organizacao ? { org: organizacao } : {}),
    ...(area ? { area } : {}),
    ...(variavelDoToken ? { tokenEnv: variavelDoToken } : {}),
    ...(raiz ? { trustRoot: raiz } : {}),
    ...(tipoDoComponente ? { type: tipoDoComponente } : {}),
    ...(idDoComponente ? { id: idDoComponente } : {}),
    ...(ate ? { to: ate } : {}),
    ...(papel ? { role: papel } : {}),
    ...(descricao ? { description: descricao } : {}),
    ...(hub ? { hub } : {}),
    ...(base ? { base } : {}),
    ...(pr !== undefined ? { pr } : {}),
    ...(sha ? { sha } : {}),
    ...(repo ? { repo } : {}),
    ...(ambientes ? { environments: ambientes } : {}),
    ...(versao ? { version: versao } : {}),
    ...(agente ? { agent: agente } : {}),
    ...(consumo ? { usage: consumo } : {}),
    ...(documento ? { document: documento } : {}),
    ...(evidencia ? { evidence: evidencia } : {}),
    ...(modoDoItem ? { mode: modoDoItem } : {}),
    ...(modoSugerido ? { suggestedMode: modoSugerido } : {}),
    ...(rodada !== undefined ? { round: rodada } : {}),
  };
}
