// Guarda das ferramentas nativas do ambiente (ADR-0062): Bash, Edit, Write e afins. Mesmo formato e mesmo casamento
// da policy por parâmetro do MCP (ADR-0044, `.harness/mcp-policy.json`): `tool` = nome da ferramenta do ambiente
// (`Bash`), `param` = campo da entrada (`command`, `file_path`). Núcleo puro: texto → decisão. Acrescenta regras fixas
// que protegem os arquivos de governança e gera as entradas `permissions.deny` do Claude Code.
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
/** Ferramentas que o hook confere (o `matcher` do Claude Code). */
export const FERRAMENTAS_DA_GUARDA = [
  'Bash',
  'Edit',
  'MultiEdit',
  'Write',
  'NotebookEdit',
  'Read',
  'Grep',
  'Glob',
] as const;

/** Arquivos de governança que a IA não edita pelas ferramentas do ambiente (quem muda é a pessoa, na mão ou pela CLI). */
export const ARQUIVOS_PROTEGIDOS = [
  '.harness/ezproof.policy.yaml',
  '.harness/ezproof.yaml',
  '.harness/ezproof.lock.json',
  '.harness/audit/*',
  '.claude/settings.json',
  '.claude/settings.local.json',
] as const;

const ID_PROTEGIDO = 'ezproof-arquivo-protegido';
const ID_PROTEGIDO_BASH = 'ezproof-arquivo-protegido-bash';
const RAZAO_PROTEGIDO =
  'arquivo de governança do EZProof: só a pessoa muda (na mão ou pela CLI); a IA não edita por aqui';

const REGRAS_FIXAS: PolicyDeMcp = FERRAMENTAS_QUE_ESCREVEM.map((tool) => ({
  id: ID_PROTEGIDO,
  effect: 'deny' as const,
  tool,
  param: tool === 'NotebookEdit' ? 'notebook_path' : 'file_path',
  patterns: ARQUIVOS_PROTEGIDOS.flatMap((p) => [p, `*/${p}`]),
  except: [],
  matchMissing: false,
  reason: RAZAO_PROTEGIDO,
}));

/** Comando de shell que escreve, apaga, move ou restaura (heurística; o shell não tem como ser fechado por texto). */
const ESCRITA_NO_SHELL =
  /(?:>|\btee\b|\bsed\s+-[a-z]*i|\brm\b|\bdel\b|\berase\b|\brmdir\b|\bmv\b|\bmove\b|\bcp\b|\bcopy\b|\bren\b|\brename\b|\btruncate\b|\bdd\b|\bperl\s+-[a-z]*i|set-content|add-content|out-file|clear-content|remove-item|move-item|copy-item|rename-item|new-item|git\s+(?:checkout|restore|stash|reset|clean|rm|mv))/u;
/** Redirecionamentos que não escrevem arquivo (`2>&1`, `> /dev/null`, `> nul`). */
const REDIRECIONAMENTO_INOFENSIVO = /\d*>&\d+|\d*>>?\s*(?:\/dev\/null|nul)\b/gu;

/** Formas do comando: cru, com espaço único e minúsculo, e sem aspas, crase e barra invertida (`r""m`, `.cla\ude`). */
export function formasDoComando(comando: string): string[] {
  const colapsado = comando.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ');
  const limpo = colapsado.replace(/["'`\\^]/gu, '');
  return [...new Set([comando, colapsado, limpo])];
}

function relativoA(raiz: string | undefined, valor: string): string | undefined {
  if (raiz === undefined) return undefined;
  const r = normalizarValor(raiz);
  const v = normalizarValor(valor);
  return r !== '' && v.startsWith(`${r}/`) ? v.slice(r.length + 1) : undefined;
}

/** Variantes da entrada, para o casamento: caminho cru e relativo à raiz do projeto; comando em várias formas. */
function variantes(ferramenta: string, entrada: Record<string, unknown>, raiz: string | undefined) {
  const saida: Record<string, unknown>[] = [entrada];
  if (typeof entrada.command === 'string') {
    for (const f of formasDoComando(entrada.command)) saida.push({ ...entrada, command: f });
  }
  for (const campo of ['file_path', 'notebook_path', 'path']) {
    const valor = entrada[campo];
    const rel = typeof valor === 'string' ? relativoA(raiz, valor) : undefined;
    if (rel !== undefined) saida.push({ ...entrada, [campo]: rel });
  }
  // Notebook: a policy do projeto pode mirar `file_path` para qualquer ferramenta de escrita.
  if (ferramenta === 'NotebookEdit' && typeof entrada.notebook_path === 'string') {
    saida.push({ ...entrada, file_path: entrada.notebook_path });
  }
  return saida;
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

/**
 * Decide uma chamada de ferramenta nativa: as regras do projeto mais as fixas (arquivos de governança). O efeito mais
 * forte vence. Vale o casamento de qualquer variante da entrada.
 */
export function decidirFerramentaNativa(
  policy: PolicyDeMcp,
  ferramenta: string,
  entrada: Record<string, unknown>,
  raiz?: string,
): DecisaoDeMcp {
  const todas = [...policy, ...REGRAS_FIXAS];
  const decisoes = variantes(ferramenta, entrada, raiz).map((v) => decidirChamadaDeMcp(todas, ferramenta, v));
  if (ferramenta === 'Bash' && typeof entrada.command === 'string') {
    const formas = formasDoComando(entrada.command);
    const mexe = ARQUIVOS_PROTEGIDOS.some((p) => {
      const trecho = p.replace(/\*$/u, '');
      return formas.some((f) => f.includes(trecho));
    });
    const escreve = formas.some((f) => ESCRITA_NO_SHELL.test(f.replace(REDIRECIONAMENTO_INOFENSIVO, ' ')));
    if (mexe && escreve) {
      decisoes.push({
        efeito: 'deny',
        regras: [
          {
            id: ID_PROTEGIDO_BASH,
            effect: 'deny',
            tool: 'Bash',
            param: 'command',
            patterns: [],
            except: [],
            matchMissing: false,
            reason: RAZAO_PROTEGIDO,
          },
        ],
      });
    }
  }
  return mesclar(decisoes);
}

const FERRAMENTAS_DE_ARQUIVO = new Set<string>(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Read']);

/** Entrada `Tool(padrão)` do `permissions.deny` do Claude Code para uma regra `deny`; `undefined` se não dá para expressar. */
function permissaoDe(regra: RegraDeMcp, padrao: string): string | undefined {
  if (padrao.includes('?') || /[()]/u.test(padrao)) return undefined;
  if (regra.tool === 'Bash' && regra.param === 'command') return `Bash(${padrao})`;
  if (FERRAMENTAS_DE_ARQUIVO.has(regra.tool) && (regra.param === 'file_path' || regra.param === 'notebook_path')) {
    const g = padrao.replace(/\*+/gu, '**');
    // Claude Code: `/x` é relativo à raiz do projeto; `**/x` casa em qualquer pasta.
    const caminho = g.startsWith('**') || g.startsWith('/') ? g : `/${g}`;
    return `${regra.tool === 'Read' ? 'Read' : 'Edit'}(${caminho})`;
  }
  return undefined;
}

/**
 * Entradas `permissions.deny` do `.claude/settings.json`: os arquivos protegidos e cada regra `deny` do projeto que o
 * Claude Code sabe expressar (sem `except`, que ele não tem). É a segunda trava, do próprio ambiente, além do hook.
 */
export function permissoesParaNegar(policy: PolicyDeMcp): string[] {
  const saida = new Set<string>();
  for (const p of ARQUIVOS_PROTEGIDOS) saida.add(`Edit(/${p.replace(/\*$/u, '**')})`);
  for (const r of policy) {
    if (r.effect !== 'deny' || r.except.length > 0) continue;
    for (const padrao of r.patterns) {
      const e = permissaoDe(r, padrao);
      if (e !== undefined) saida.add(e);
    }
  }
  return [...saida].sort();
}

export function mensagemDeRecusa(ferramenta: string, d: DecisaoDeMcp): string {
  const quais = d.regras.map((r) => `${r.id} (${escaparInvisiveis(r.reason)})`).join('; ');
  const dica =
    d.efeito === 'require-approval'
      ? ' Aprovação é de pessoa: peça para ela rodar o comando equivalente no terminal, dentro da pasta do projeto.'
      : ' Não tente outro caminho para o mesmo efeito: peça à pessoa.';
  return `ezproof: ${escaparInvisiveis(ferramenta)} barrado (${d.efeito}) pela policy em ${CAMINHO_DA_POLICY_DE_MCP}: ${quais}.${dica}`;
}
