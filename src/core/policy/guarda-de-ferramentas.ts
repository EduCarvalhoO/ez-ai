// Guarda das ferramentas nativas do ambiente (ADR-0062): Bash, PowerShell, Edit, Write e afins. Mesmo formato e mesmo
// casamento da policy por parâmetro do MCP (ADR-0044, `.harness/mcp-policy.json`): `tool` = nome da ferramenta do
// ambiente (`Bash`), `param` = campo da entrada (`command`, `file_path`). Núcleo puro: texto → decisão. Acrescenta
// regras fixas que protegem os arquivos de governança e gera as entradas `permissions.deny` do Claude Code.
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import {
  CAMINHO_DA_POLICY_DE_MCP,
  decidirChamadaDeMcp,
  type DecisaoDeMcp,
  type EfeitoDeMcp,
  normalizarValor,
  type PolicyDeMcp,
  type RegraDeMcp,
} from './mcp-parametros.js';

/** Ferramentas de arquivo do Claude Code que escrevem (o campo é `file_path`; o notebook usa `notebook_path`). */
export const FERRAMENTAS_QUE_ESCREVEM = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'] as const;
/** Ferramentas que executam comandos: as regras `tool: Bash` valem para todas. */
export const FERRAMENTAS_DE_SHELL = ['Bash', 'PowerShell', 'Monitor'] as const;
/** Ferramentas que o hook confere (o `matcher` do Claude Code). */
export const FERRAMENTAS_DA_GUARDA = [
  'Bash',
  'PowerShell',
  'Monitor',
  'Edit',
  'MultiEdit',
  'Write',
  'NotebookEdit',
  'Read',
  'Grep',
  'Glob',
] as const;

/** Campo que a ferramenta precisa trazer; sem ele a chamada é barrada (falha fechada). */
export function campoPrincipalDe(ferramenta: string): 'command' | 'file_path' | 'notebook_path' | undefined {
  if ((FERRAMENTAS_DE_SHELL as readonly string[]).includes(ferramenta)) return 'command';
  if (ferramenta === 'NotebookEdit') return 'notebook_path';
  if (['Edit', 'MultiEdit', 'Write', 'Read'].includes(ferramenta)) return 'file_path';
  return undefined;
}

/**
 * Arquivos de governança que a IA não edita pelas ferramentas do ambiente (quem muda é a pessoa, na mão ou pela CLI):
 * a configuração, a policy e o lockfile (layout novo e antigo), o log, os pacotes baixados, o `settings.json` do Claude
 * Code e o executável do próprio hook (`node_modules/ezproof`, que o lançador roda primeiro).
 */
export const ARQUIVOS_PROTEGIDOS = [
  '.harness/*.yaml',
  '.harness/*.json',
  '.harness/audit/*',
  '.harness/packages/*',
  '.claude/settings.json',
  '.claude/settings.local.json',
  'node_modules/ezproof/*',
  // Guarda das outras IAs (ADR-0073): o lançador e os arquivos de hook do Copilot, do Cursor e do Gemini CLI.
  '.harness/guard.cjs',
  '.github/hooks/*.json',
  '.cursor/hooks.json',
  '.gemini/settings.json',
  // As pastas-mãe inteiras (apagar ou mover a pasta leva os arquivos junto).
  '.harness',
  '.cursor',
  '.gemini',
  '.github/hooks',
  '.github',
  '.claude',
  // O pacote de empresa faz a conferência dos pacotes aprovados (ADR-0065): apagá-lo desligaria a conferência.
  'node_modules/@ezproof/*',
] as const;

const PASTAS_MAE = new Set<string>(['.harness', '.cursor', '.gemini', '.github/hooks', '.github', '.claude']);

const ID_PROTEGIDO = 'ezproof-arquivo-protegido';
const ID_PROTEGIDO_SHELL = 'ezproof-arquivo-protegido-shell';
const ID_AMBIGUO = 'ezproof-caminho-ambiguo';
const RAZAO_PROTEGIDO =
  'arquivo de governança do EZProof: só a pessoa muda (na mão ou pela CLI); a IA não edita por aqui';
const LIMITE_DO_COMANDO = 64 * 1024;

/**
 * Ferramenta do servidor MCP do Azure DevOps (2.x, ADR-0064) que desvincula itens: a operação vai no parâmetro `action`,
 * então o bloqueio por nome não serve e a guarda confere o parâmetro. Só vale quando o board está conectado (o nome do
 * servidor é o que `ezproof board connect` grava).
 */
export const FERRAMENTA_DE_VINCULO_DO_AZURE_DEVOPS = 'mcp__ezproof-azure-devops__wit_work_item_link_write';

const REGRAS_DE_BOARD: PolicyDeMcp = [
  {
    id: 'ezproof-board-nao-desvincula',
    effect: 'deny',
    tool: FERRAMENTA_DE_VINCULO_DO_AZURE_DEVOPS,
    param: 'action',
    patterns: ['unlink'],
    except: [],
    matchMissing: false,
    reason: 'desvincular itens do board é decisão de pessoa: faça pelo Azure DevOps',
  },
];

const REGRAS_FIXAS: PolicyDeMcp = [
  ...FERRAMENTAS_QUE_ESCREVEM.map((tool) => ({
    id: ID_PROTEGIDO,
    effect: 'deny' as const,
    tool,
    param: tool === 'NotebookEdit' ? 'notebook_path' : 'file_path',
    patterns: ARQUIVOS_PROTEGIDOS.flatMap((p) => [p, `*/${p}`]),
    except: [],
    matchMissing: false,
    reason: RAZAO_PROTEGIDO,
  })),
  ...REGRAS_DE_BOARD,
];

const regraSintetica = (id: string, tool: string, param: string, reason: string): RegraDeMcp => ({
  id,
  effect: 'deny',
  tool,
  param,
  patterns: [],
  except: [],
  matchMissing: false,
  reason,
});

/** Trechos que, num comando, indicam arquivo ou pasta de governança (já em minúsculas, com `/`). */
const TRECHOS_PROTEGIDOS = [
  '.claude',
  '.harness',
  'settings.json',
  'settings.local.json',
  'ezproof.policy.yaml',
  'ezproof.yaml',
  'ezproof.lock.json',
  'mcp-policy.json',
  'node_modules/ezproof',
  'guard.cjs',
  '.github/hooks',
  'node_modules/@ezproof',
] as const;

/** Primeira palavra de um subcomando que só lê (ou é a própria CLI governada). */
const SO_LEITURA = new Set([
  'cat',
  'type',
  'grep',
  'egrep',
  'fgrep',
  'rg',
  'ls',
  'dir',
  'head',
  'tail',
  'more',
  'less',
  'wc',
  'findstr',
  'echo',
  'get-content',
  'gc',
  'select-string',
  'sls',
  'get-childitem',
  'gci',
  'cd',
  'pwd',
  'ezproof',
  'diff',
  'stat',
  'file',
]);
const GIT_QUE_NAO_DESFAZ = new Set(['diff', 'log', 'show', 'status', 'add', 'commit', 'blame', 'ls-files', 'branch']);
/** Redirecionamentos que não escrevem arquivo (`2>&1`, `> /dev/null`, `> nul`). */
const REDIRECIONAMENTO_INOFENSIVO = /\d{0,3}>&\d{1,3}|\d{0,3}>>?\s*(?:\/dev\/null|nul)\b/gu;

/** Formas do comando: cru, com espaço único, sem aspas/crase/barra invertida (`r""m`), com `\` virado `/` e `//`, `/./` colapsados. */
export function formasDoComando(comando: string): string[] {
  const semContinuacao = comando.replace(/\\\r?\n/gu, '');
  const colapsado = semContinuacao.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();
  const limpo = colapsado
    .replace(/["'`\\^]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  const comBarras = colapsado
    .replace(/\\/gu, '/')
    .replace(/["'`^]/gu, '')
    .replace(/\/(?:\.\/)+/gu, '/')
    .replace(/\/{2,}/gu, '/')
    .replace(/\s+/gu, ' ')
    .trim();
  return [...new Set([comando, colapsado, limpo, comBarras])];
}

/** Subcomandos separados por `&&`, `||`, `;`, `|`, `&` e quebra de linha, sem espaço nas pontas. */
function subcomandos(forma: string): string[] {
  return forma
    .replace(REDIRECIONAMENTO_INOFENSIVO, ' ')
    .split(/&&|\|\||[;|&\n\r]/u)
    .map((s) => s.replace(/^[\s(]+/u, '').trim())
    .filter((s) => s !== '');
}

function soLeitura(sub: string): boolean {
  if (/>/u.test(sub.replace(REDIRECIONAMENTO_INOFENSIVO, ' '))) return false;
  const [primeira = '', segunda = ''] = sub.split(' ');
  const nome = primeira.replace(/^.*\//u, '').replace(/\.(?:cmd|exe|ps1)$/u, '');
  if (nome === 'git') return GIT_QUE_NAO_DESFAZ.has(segunda);
  if (nome === 'npx') return segunda === 'ezproof';
  return SO_LEITURA.has(nome);
}

/**
 * `.cursor` e `.gemini` só contam como alvo quando são a pasta inteira (`rm -rf .cursor`) ou os arquivos do hook
 * (`.cursor/hooks.json`, `.gemini/settings.json`), com limite de caminho antes: `conn.cursor()`, `db.cursor.ts` e
 * `mkdir .cursor/rules` seguem livres.
 */
const PASTA_DE_IA =
  /(?:^|[\s'"=/\\(,{>])\.(?:cursor|gemini)(?=$|[\s'")\],;&|>}*?]|[/\\](?:$|[\s'")\],;&|>}*?.]|[^\s'"]*[*?[{]|hooks|settings|[^\s'"]*\.\.))/u;
/** Nome com curinga que alcança `.cursor` ou `.gemini` (`.curs*`, `.gem?ni`). */
const PASTA_DE_IA_COM_CURINGA = /(?:^|[\s'"=/\\(,{>])\.(?:cu|ge)[a-z]*[*?[]/u;
/** `.github` só conta inteira ou na pasta `hooks` (o resto de `.github`, como `workflows`, segue livre). */
const GITHUB_INTEIRA = /(?:^|[\s'"=/\\(,{>])\.github(?=$|[\s'")\],;&|>}*?]|[/\\](?:$|[\s'")\],;&|>}*?]|hooks))/u;
/** `cd` direto para `.cursor`, `.gemini` ou `.harness` (com opções, aspas e espaços no caminho) seguido de outro comando que escreve. */
const CD_PARA_GOVERNANCA =
  /(?:^|[\s;&|(])(?:cd|chdir|pushd|set-location|sl)\s+(?:(?:\/d|--|-path|-literalpath)\s+)*['"]?[^;&|'"]*?\.(?:cursor|gemini|harness)['"]?[/\\]?(?=\s|;|&|\||\)|$)/u;
const SO_CD = /^\s*\(?\s*(?:cd|chdir|pushd|set-location|sl)\s/u;

/** O comando mexe em arquivo ou pasta de governança de forma que não é só ler? */
function escreveNaGovernanca(comando: string): boolean {
  return formasDoComando(comando).some(
    (f) =>
      (CD_PARA_GOVERNANCA.test(f.toLowerCase()) &&
        subcomandos(f.toLowerCase()).some((s) => !SO_CD.test(s) && !soLeitura(s))) ||
      subcomandos(f.toLowerCase()).some(
        (s) =>
          (TRECHOS_PROTEGIDOS.some((t) => s.includes(t)) ||
            PASTA_DE_IA.test(s) ||
            PASTA_DE_IA_COM_CURINGA.test(s) ||
            GITHUB_INTEIRA.test(s)) &&
          !soLeitura(s),
      ),
  );
}

const absoluto = (v: string) => /^(?:[a-zA-Z]:)?[\\/]/u.test(v) || v.startsWith('~');

function relativoA(raiz: string | undefined, valor: string): string | undefined {
  if (raiz === undefined) return undefined;
  const r = normalizarValor(raiz);
  const v = normalizarValor(valor);
  return r !== '' && v.startsWith(`${r}/`) ? v.slice(r.length + 1) : undefined;
}

/** Nome de caminho que o sistema de arquivos iguala a outro sem que o texto diga (fluxo NTFS `::$DATA`, nome curto `~1`). */
function caminhoAmbiguo(v: string): boolean {
  const semUnidade = /^[a-zA-Z]:/u.test(v) ? v.slice(2) : v;
  return semUnidade.includes(':') || /~\d/u.test(semUnidade);
}

const CAMPOS_DE_CAMINHO = ['file_path', 'notebook_path', 'path'] as const;

/** Variantes da entrada, para o casamento: comando em várias formas e por subcomando; caminho canônico (relativo à raiz). */
function variantes(entrada: Record<string, unknown>, raiz: string | undefined, cwd: string | undefined) {
  if (typeof entrada.command === 'string') {
    const saida: Record<string, unknown>[] = [];
    for (const f of formasDoComando(entrada.command)) {
      saida.push({ ...entrada, command: f });
      for (const s of subcomandos(f)) saida.push({ ...entrada, command: s });
    }
    return saida;
  }
  // Com o caminho relativo à raiz do projeto só a forma canônica vale: uma `except` não pode ser vencida pela forma crua.
  const trocado: Record<string, unknown> = { ...entrada };
  for (const campo of CAMPOS_DE_CAMINHO) {
    const valor = entrada[campo];
    if (typeof valor !== 'string') continue;
    const completo = cwd !== undefined && !absoluto(valor) ? `${cwd}/${valor}` : valor;
    trocado[campo] = relativoA(raiz, completo) ?? completo;
  }
  // Notebook e Grep/Glob: a policy do projeto mira `file_path` para todas as ferramentas de arquivo.
  const principal = trocado.notebook_path ?? trocado.path;
  if (typeof principal === 'string' && trocado.file_path === undefined) trocado.file_path = principal;
  return [trocado];
}

const ORDEM: Readonly<Record<EfeitoDeMcp, number>> = { warn: 1, 'require-approval': 2, deny: 3 };

function mesclar(decisoes: readonly DecisaoDeMcp[]): DecisaoDeMcp {
  const regras = new Set<RegraDeMcp>();
  let efeito: EfeitoDeMcp | 'allow' = 'allow';
  for (const d of decisoes) {
    for (const r of d.regras) regras.add(r);
    if (d.efeito !== 'allow' && (efeito === 'allow' || ORDEM[d.efeito] > ORDEM[efeito])) efeito = d.efeito;
  }
  return { efeito, regras: [...regras] };
}

/** Nomes sob os quais as regras do projeto valem para a ferramenta (shell vale como `Bash`; Grep e Glob como `Read`). */
function nomesDe(ferramenta: string): string[] {
  if ((FERRAMENTAS_DE_SHELL as readonly string[]).includes(ferramenta)) return [...new Set([ferramenta, 'Bash'])];
  if (ferramenta === 'Grep' || ferramenta === 'Glob') return [ferramenta, 'Read'];
  return [ferramenta];
}

/**
 * Decide uma chamada de ferramenta nativa: as regras do projeto mais as fixas (arquivos de governança). O efeito mais
 * forte vence. Vale o casamento de qualquer variante da entrada.
 */
export function decidirFerramentaNativa(
  policy: PolicyDeMcp,
  ferramenta: string,
  entrada: Record<string, unknown>,
  raiz?: string,
  cwd?: string,
): DecisaoDeMcp {
  const todas = [...policy, ...REGRAS_FIXAS];
  const decisoes: DecisaoDeMcp[] = [];
  for (const nome of nomesDe(ferramenta)) {
    for (const v of variantes(entrada, raiz, cwd)) {
      decisoes.push(decidirChamadaDeMcp(todas, nome, v, { limiteDoValor: LIMITE_DO_COMANDO }));
    }
  }
  if (typeof entrada.command === 'string' && escreveNaGovernanca(entrada.command)) {
    decisoes.push({
      efeito: 'deny',
      regras: [regraSintetica(ID_PROTEGIDO_SHELL, ferramenta, 'command', RAZAO_PROTEGIDO)],
    });
  }
  for (const campo of CAMPOS_DE_CAMINHO) {
    const v = entrada[campo];
    if (typeof v === 'string' && caminhoAmbiguo(v)) {
      decisoes.push({
        efeito: 'deny',
        regras: [
          regraSintetica(
            ID_AMBIGUO,
            ferramenta,
            campo,
            'caminho com fluxo NTFS ou nome curto 8.3: use o nome completo',
          ),
        ],
      });
    }
  }
  return mesclar(decisoes);
}

const FERRAMENTAS_DE_ARQUIVO = new Set<string>(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Read']);

/**
 * Padrão do `permissions.deny` do Claude Code (gitignore): `/x` é relativo ao projeto, `//x` é absoluto, `~/x` é a
 * casa. Converte o glob do EZProof (em que `*` atravessa pastas); `undefined` se não dá para expressar.
 */
function padraoDeArquivo(padrao: string): string | undefined {
  if (padrao.includes('?') || /[()\\]/u.test(padrao) || /^[a-zA-Z]:/u.test(padrao)) return undefined;
  let segs = padrao.split('/').map((s) => (/^\*+$/u.test(s) ? '**' : s));
  const ultima = segs.length - 1;
  if (segs.length > 1 && segs[ultima]?.includes('*') && segs[ultima] !== '**' && segs[ultima - 1] !== '**') {
    segs = [...segs.slice(0, ultima), '**', segs[ultima] as string];
  }
  const g = segs.join('/');
  if (g.startsWith('~/')) return g;
  if (g.startsWith('/')) return `/${g}`;
  if (g.startsWith('**')) return g === '**' || g.startsWith('**/') ? g : `**/${g.slice(2)}`;
  return g.includes('*') && !g.includes('/') ? `**/${g}` : `/${g}`;
}

/** Entradas `Tool(padrão)` do `permissions.deny` para uma regra `deny`; vazio se não dá para expressar. */
function permissoesDe(regra: RegraDeMcp, padrao: string): string[] {
  if (/[()]/u.test(padrao)) return [];
  if (regra.param === 'command' && (FERRAMENTAS_DE_SHELL as readonly string[]).includes(regra.tool)) {
    // `Monitor` segue as regras de `Bash`; `PowerShell` tem regras próprias.
    return regra.tool === 'Bash' ? [`Bash(${padrao})`, `PowerShell(${padrao})`] : [`${regra.tool}(${padrao})`];
  }
  if (FERRAMENTAS_DE_ARQUIVO.has(regra.tool) && (regra.param === 'file_path' || regra.param === 'notebook_path')) {
    const p = padraoDeArquivo(padrao);
    return p === undefined ? [] : [`${regra.tool === 'Read' ? 'Read' : 'Edit'}(${p})`];
  }
  return [];
}

/**
 * Entradas `permissions.deny` do `.claude/settings.json`: os arquivos protegidos e cada regra `deny` do projeto que o
 * Claude Code sabe expressar (sem `except`, que ele não tem). É a segunda trava, do próprio ambiente, além do hook.
 */
export function permissoesParaNegar(policy: PolicyDeMcp): string[] {
  const saida = new Set<string>();
  for (const p of ARQUIVOS_PROTEGIDOS) {
    // As pastas-mãe valem só para a regra fixa do hook (apagar ou mover a pasta); no `permissions.deny` do Claude Code
    // um padrão de pasta cobriria tudo dentro dela (`.claude/skills`, `.cursor/rules`).
    if (PASTAS_MAE.has(p)) continue;
    const g = padraoDeArquivo(p);
    if (g !== undefined) saida.add(`Edit(${g})`);
  }
  for (const r of policy) {
    if (r.effect !== 'deny' || r.except.length > 0) continue;
    for (const padrao of r.patterns) for (const e of permissoesDe(r, padrao)) saida.add(e);
  }
  return [...saida].sort();
}

/** Regras `deny` do projeto que o `permissions.deny` não consegue expressar (só o hook as aplica). */
export function regrasSoDoHook(policy: PolicyDeMcp): string[] {
  return policy
    .filter(
      (r) => r.effect === 'deny' && (r.except.length > 0 || r.patterns.some((p) => permissoesDe(r, p).length === 0)),
    )
    .map((r) => r.id);
}

export function mensagemDeRecusa(ferramenta: string, d: DecisaoDeMcp): string {
  const quais = d.regras.map((r) => `${r.id} (${escaparInvisiveis(r.reason)})`).join('; ');
  const dica =
    d.efeito === 'require-approval'
      ? ' Aprovação é de pessoa: peça para ela rodar o comando equivalente no terminal, dentro da pasta do projeto.'
      : ' Não tente outro caminho para o mesmo efeito: peça à pessoa.';
  return `ezproof: ${escaparInvisiveis(ferramenta)} barrado (${d.efeito}) pela policy em ${CAMINHO_DA_POLICY_DE_MCP}: ${quais}.${dica}`;
}
