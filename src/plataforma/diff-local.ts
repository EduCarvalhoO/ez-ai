// Arquivos alterados do projeto em relação a uma base do git (ADR-0055), para `workflow analyze`. Só lê o repositório
// local: argumentos em array (sem shell), base validada e antes de `--`, nenhum hook roda. Inclui commits da base até o
// HEAD, mudanças ainda não commitadas e arquivos novos não rastreados. A raiz do projeto é o diretório de trabalho do
// git, então os caminhos já saem relativos a ela.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chaveDoAutor, type LeitorDeGit, RefInexistente } from '../core/auditoria/ficha.js';
import { ambienteDoGit } from './git.js';

const executar = promisify(execFile);
const BASE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/;
const BASES_PADRAO = ['origin/develop', 'develop', 'origin/main', 'main'] as const;

export type ExecutorLocal = (argumentos: readonly string[], cwd: string) => Promise<string>;

const executorDoSistema: ExecutorLocal = async (argumentos, cwd) => {
  // Config do repositório não muda o que lemos: sem objetos substituídos (refs/replace), sem lock opcional, sem monitor
  // de arquivos e sem hook (ADR-0068, revisão de segurança).
  const { stdout } = await executar(
    'git',
    [
      '--no-replace-objects',
      '--no-optional-locks',
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'core.fsmonitor=false',
      ...argumentos,
    ],
    {
      cwd,
      timeout: 30_000,
      maxBuffer: 16 * 1024 * 1024,
      env: ambienteDoGit(process.env),
    },
  );
  return stdout;
};

const caminhos = (saida: string): string[] => saida.split('\0').filter((c) => c !== '');

/** Cria a função usada pelo contexto. `executor` só muda em teste. */
export function criarArquivosAlterados(
  raiz: string,
  executor: ExecutorLocal = executorDoSistema,
): (base?: string) => Promise<readonly string[]> {
  return async (base) => {
    if (base !== undefined && (!BASE.test(base) || base.includes('..'))) {
      throw new Error(
        `base "${base}" recusada: use um nome de branch, tag ou commit (letras, números, ponto, barra, hífen).`,
      );
    }
    let escolhida: string | undefined;
    for (const candidata of base === undefined ? BASES_PADRAO : [base]) {
      try {
        await executor(['rev-parse', '--verify', '--quiet', `${candidata}^{commit}`], raiz);
        escolhida = candidata;
        break;
      } catch {
        // tenta a próxima
      }
    }
    if (escolhida === undefined) {
      throw new Error(
        base === undefined
          ? 'não achei uma base no git (origin/develop, develop, origin/main ou main). Informe --base <ref> ou --changed <arquivos>.'
          : `a base "${base}" não existe neste repositório.`,
      );
    }
    let commitados: string;
    let locais: string;
    let novos: string;
    try {
      // --no-renames: um arquivo renomeado aparece com o caminho antigo (apagado) e o novo, nunca só o novo.
      [commitados, locais, novos] = await Promise.all([
        executor(['diff', '--name-only', '--no-renames', '--relative', '-z', `${escolhida}...HEAD`, '--'], raiz),
        executor(['diff', '--name-only', '--no-renames', '--relative', '-z', 'HEAD', '--'], raiz),
        executor(['ls-files', '--others', '--exclude-standard', '-z', '--'], raiz),
      ]);
    } catch (erro) {
      const msg = erro instanceof Error ? erro.message : String(erro);
      throw new Error(
        /no merge base/i.test(msg)
          ? `sem ancestral comum com "${escolhida}" (clone raso?). Rode "git fetch --unshallow" ou informe --changed <arquivos>.`
          : 'o git não conseguiu listar as mudanças (veja se esta pasta é um repositório git). Informe --changed <arquivos> como alternativa.',
      );
    }
    return [...new Set([...caminhos(commitados), ...caminhos(locais), ...caminhos(novos)])].sort();
  };
}

// Leitura do Git para a ficha de mudança (ADR-0068): commits (hash, nome do autor, data), arquivos com status, linhas e
// identificador do conteúdo (blob). Nunca lê mensagem de commit nem conteúdo de arquivo; mesmas travas acima.
const MAXIMO_DE_COMMITS_DA_FICHA = 200;
const MAXIMO_DE_COMMITS_DA_PRINCIPAL = 20_000;
const COMMIT_COMPLETO = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const SO_ZEROS = /^0+$/;

function instante(texto: string): string {
  const d = new Date(texto);
  return Number.isNaN(d.getTime()) ? '1970-01-01T00:00:00.000Z' : d.toISOString();
}

/** Saída de `git diff --raw -z --full-index`: `:modos modos antes depois STATUS\0caminho\0`. */
export function lerDiffRaw(saida: string): Map<string, { status: 'A' | 'M' | 'D'; blob?: string }> {
  const itens = saida.split('\0');
  const mapa = new Map<string, { status: 'A' | 'M' | 'D'; blob?: string }>();
  for (let i = 0; i < itens.length; i++) {
    const meta = itens[i] ?? '';
    if (!meta.startsWith(':')) continue;
    const campos = meta.slice(1).split(' ');
    const caminho = itens[++i] ?? '';
    const letra = (campos[4] ?? 'M').charAt(0);
    const status = letra === 'A' ? 'A' : letra === 'D' ? 'D' : 'M';
    const depois = campos[3] ?? '';
    mapa.set(caminho, {
      status,
      ...(status !== 'D' && COMMIT_COMPLETO.test(depois) && !SO_ZEROS.test(depois) ? { blob: depois } : {}),
    });
  }
  return mapa;
}

/** Saída de `git diff --numstat -z`: `somadas\tapagadas\tcaminho\0`; binário vem como `-\t-`. */
export function lerNumstat(saida: string): Map<string, { added: number; deleted: number; binary: boolean }> {
  const mapa = new Map<string, { added: number; deleted: number; binary: boolean }>();
  for (const item of saida.split('\0')) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(item);
    if (m === null) continue;
    const binario = m[1] === '-' || m[2] === '-';
    mapa.set(m[3] as string, {
      added: binario ? 0 : Number(m[1]),
      deleted: binario ? 0 : Number(m[2]),
      binary: binario,
    });
  }
  return mapa;
}

function prDoAssunto(assunto: string): number | undefined {
  const m = /\(#(\d{1,9})\)\s*$/.exec(assunto) ?? /^Merge pull request #(\d{1,9})\b/.exec(assunto);
  return m ? Number(m[1]) : undefined;
}

const HEX_CURTO_OU_LONGO = /^[0-9a-f]{7,64}$/;

/** Registro de commit fora do formato esperado: erro claro em vez de commit silenciosamente fora da ficha. */
function registros(saida: string, campos: number): string[][] {
  const lista: string[][] = [];
  for (const r of saida.split('\0')) {
    if (r === '') continue;
    const c = r.split('\x1f');
    if (c.length < campos || !COMMIT_COMPLETO.test(c[0] ?? '')) {
      throw new Error('o git devolveu um registro de commit que o ezproof não reconhece; nada foi gravado.');
    }
    lista.push(c);
  }
  return lista;
}

// Opções que tiram do git o que a config do repositório poderia mudar na leitura (assinatura, codificação).
const OPCOES_DO_LOG = ['--no-show-signature', '--encoding=UTF-8'] as const;

export function criarLeitorDeGit(raiz: string, executor: ExecutorLocal = executorDoSistema): LeitorDeGit {
  const rev = async (...args: string[]): Promise<string> => (await executor(args, raiz)).trim();
  const baseValida = (base: string): void => {
    if (!BASE.test(base) || base.includes('..')) {
      throw new Error(
        `base "${base}" recusada: use um nome de branch, tag ou commit (letras, números, ponto, barra, hífen).`,
      );
    }
  };
  /** Commit completo de uma ref qualificada, ou undefined se ela não existe. Falha do git (stderr) não é "não existe". */
  async function commitDe(ref: string): Promise<string | undefined> {
    try {
      const saida = (await executor(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], raiz)).trim();
      return COMMIT_COMPLETO.test(saida) ? saida : undefined;
    } catch (erro) {
      const stderr = (erro as { stderr?: unknown }).stderr;
      if (typeof stderr === 'string' && stderr.trim() !== '') throw new Error('o git não conseguiu resolver a ref.');
      return undefined;
    }
  }
  /**
   * Resolve uma ref para o commit, pelo nome COMPLETO (refs/heads, refs/remotes, refs/tags): uma tag com o nome de uma
   * branch não sequestra a base. Sem nome, usa as candidatas padrão (só branches). Nome informado que existe como branch
   * e como tag em commits diferentes é ambíguo: recusa. A partir daqui o ezproof usa só o hash.
   */
  async function resolver(
    nome: string | undefined,
    padroes: readonly string[],
  ): Promise<{ ref: string; commit: string }> {
    if (nome === undefined) {
      for (const p of padroes) {
        const c = await commitDe(p.startsWith('origin/') ? `refs/remotes/${p}` : `refs/heads/${p}`);
        if (c !== undefined) return { ref: p, commit: c };
      }
      throw new RefInexistente(`não achei uma base no git (${padroes.join(', ')}). Informe --base <ref>.`);
    }
    baseValida(nome);
    const branches = new Set<string>();
    for (const q of [`refs/heads/${nome}`, `refs/remotes/${nome}`]) {
      const c = await commitDe(q);
      if (c !== undefined) branches.add(c);
    }
    const tag = await commitDe(`refs/tags/${nome}`);
    const todos = new Set([...branches, ...(tag !== undefined ? [tag] : [])]);
    if (todos.size > 1) {
      throw new Error(
        `a ref "${nome}" é ambígua (branch e tag apontam para commits diferentes); informe o hash do commit ou o nome completo.`,
      );
    }
    const unico = [...todos][0];
    if (unico !== undefined) return { ref: nome, commit: unico };
    if (HEX_CURTO_OU_LONGO.test(nome)) {
      const c = await commitDe(nome);
      if (c !== undefined) return { ref: nome, commit: c };
    }
    throw new RefInexistente(`a ref "${nome}" não existe neste repositório.`);
  }
  return {
    cabeca: async () => {
      try {
        const commit = await commitDe('HEAD');
        const tree = commit === undefined ? undefined : await rev('rev-parse', `${commit}^{tree}`);
        return commit !== undefined && tree !== undefined && COMMIT_COMPLETO.test(tree) ? { commit, tree } : undefined;
      } catch {
        return undefined;
      }
    },
    mudanca: async (base) => {
      const b = await resolver(base, BASES_PADRAO);
      const head = await commitDe('HEAD');
      if (head === undefined)
        throw new Error('o git não conseguiu ler a mudança (veja se esta pasta é um repositório git).');
      try {
        // Tudo daqui em diante usa os hashes resolvidos: nada muda se a branch andar durante a leitura. "-- ." limita ao
        // diretório do projeto (projeto numa subpasta de um monorepo).
        const baseCommit = await rev('merge-base', b.commit, head);
        const [tree, raw, numstat, log, total, sujo] = await Promise.all([
          rev('rev-parse', `${head}^{tree}`),
          executor(
            [
              'diff',
              '--raw',
              '-z',
              '--no-renames',
              '--no-ext-diff',
              '--no-textconv',
              '--full-index',
              '--relative',
              baseCommit,
              head,
              '--',
            ],
            raiz,
          ),
          executor(
            [
              'diff',
              '--numstat',
              '-z',
              '--no-renames',
              '--no-ext-diff',
              '--no-textconv',
              '--relative',
              baseCommit,
              head,
              '--',
            ],
            raiz,
          ),
          executor(
            [
              'log',
              '-z',
              `-n${MAXIMO_DE_COMMITS_DA_FICHA}`,
              ...OPCOES_DO_LOG,
              '--format=%H%x1f%an%x1f%ae%x1f%aI',
              `${b.commit}..${head}`,
              '--',
              '.',
            ],
            raiz,
          ),
          rev('rev-list', '--count', `${b.commit}..${head}`, '--', '.'),
          executor(['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=normal', '--', '.'], raiz),
        ]);
        const estados = lerDiffRaw(raw);
        const linhas = lerNumstat(numstat);
        const arquivos = [...estados.entries()].map(([path, e]) => ({
          path,
          status: e.status,
          added: linhas.get(path)?.added ?? 0,
          deleted: linhas.get(path)?.deleted ?? 0,
          binary: linhas.get(path)?.binary ?? false,
          ...(e.blob !== undefined ? { blob: e.blob } : {}),
        }));
        const commits = registros(log, 4).map((c) => ({
          hash: c[0] as string,
          author: c[1] as string,
          authorKey: chaveDoAutor(c[2] as string),
          at: instante(c[3] as string),
        }));
        const entradasSujas = sujo.split('\0').filter((x) => x.length > 3).length;
        return {
          baseRef: b.ref,
          baseCommit,
          headCommit: head,
          headTree: tree,
          dirtyFiles: entradasSujas,
          commits: { total: Number(total) || commits.length, items: commits },
          arquivos,
        };
      } catch (erro) {
        const msg = erro instanceof Error ? erro.message : String(erro);
        if (/não reconhece/.test(msg)) throw erro;
        throw new Error(
          /no merge base|merge-base/i.test(msg)
            ? `sem ancestral comum com "${b.ref}" (clone raso?). Rode "git fetch --unshallow" ou informe --base <ref>.`
            : 'o git não conseguiu ler a mudança (veja se esta pasta é um repositório git).',
        );
      }
    },
    commitsDaPrincipal: async (ref, de, ate) => {
      const r = await resolver(ref, []);
      const raso = (await rev('rev-parse', '--is-shallow-repository').catch(() => 'false')) === 'true';
      // Sem --since/--until: o git para de andar na primeira data fora do período, e a data do committer pode ser
      // retroativa. Lê o histórico (até o teto) e filtra aqui pela data do committer.
      const saida = await executor(
        [
          'log',
          '-z',
          `-n${MAXIMO_DE_COMMITS_DA_PRINCIPAL + 1}`,
          ...OPCOES_DO_LOG,
          '--format=%H%x1f%P%x1f%T%x1f%an%x1f%aI%x1f%cI%x1f%s',
          r.commit,
          '--',
          '.',
        ],
        raiz,
      );
      const lidos = registros(saida, 7).map((c) => {
        const pr = prDoAssunto(c.slice(6).join('\x1f'));
        return {
          hash: c[0] as string,
          parents: (c[1] ?? '').split(' ').filter((p) => COMMIT_COMPLETO.test(p)),
          tree: c[2] as string,
          author: c[3] as string,
          at: instante(c[4] as string),
          committedAt: instante(c[5] as string),
          ...(pr !== undefined ? { prNumber: pr } : {}),
        };
      });
      const inicio = de ? Date.parse(`${de}T00:00:00Z`) : Number.NEGATIVE_INFINITY;
      const fim = ate ? Date.parse(`${ate}T23:59:59.999Z`) : Number.POSITIVE_INFINITY;
      const dentro = lidos.slice(0, MAXIMO_DE_COMMITS_DA_PRINCIPAL).filter((c) => {
        const quando = Date.parse(c.committedAt);
        return quando >= inicio && quando <= fim;
      });
      // Passou do teto e o mais antigo lido ainda é do período (ou depois): pode ter ficado commit do período de fora.
      const maisAntigo = lidos.at(MAXIMO_DE_COMMITS_DA_PRINCIPAL - 1);
      const truncado =
        lidos.length > MAXIMO_DE_COMMITS_DA_PRINCIPAL &&
        (maisAntigo === undefined || Date.parse(maisAntigo.committedAt) >= inicio);
      return { commits: dentro, raso, truncado, refCommit: r.commit };
    },
  };
}
