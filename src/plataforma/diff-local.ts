// Arquivos alterados do projeto em relação a uma base do git (ADR-0055), para `workflow analyze`. Só lê o repositório
// local: argumentos em array (sem shell), base validada e antes de `--`, nenhum hook roda. Inclui commits da base até o
// HEAD, mudanças ainda não commitadas e arquivos novos não rastreados. A raiz do projeto é o diretório de trabalho do
// git, então os caminhos já saem relativos a ela.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { LeitorDeGit } from '../core/auditoria/ficha.js';
import { ambienteDoGit } from './git.js';

const executar = promisify(execFile);
const BASE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/;
const BASES_PADRAO = ['origin/develop', 'develop', 'origin/main', 'main'] as const;

export type ExecutorLocal = (argumentos: readonly string[], cwd: string) => Promise<string>;

const executorDoSistema: ExecutorLocal = async (argumentos, cwd) => {
  const { stdout } = await executar('git', ['-c', 'core.hooksPath=/dev/null', ...argumentos], {
    cwd,
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
    env: ambienteDoGit(process.env),
  });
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

export function criarLeitorDeGit(raiz: string, executor: ExecutorLocal = executorDoSistema): LeitorDeGit {
  const rev = async (...args: string[]): Promise<string> => (await executor(args, raiz)).trim();
  const baseValida = (base: string): void => {
    if (!BASE.test(base) || base.includes('..')) {
      throw new Error(
        `base "${base}" recusada: use um nome de branch, tag ou commit (letras, números, ponto, barra, hífen).`,
      );
    }
  };
  async function escolherBase(base: string | undefined): Promise<string> {
    if (base !== undefined) baseValida(base);
    for (const candidata of base === undefined ? BASES_PADRAO : [base]) {
      try {
        await executor(['rev-parse', '--verify', '--quiet', `${candidata}^{commit}`], raiz);
        return candidata;
      } catch {
        // tenta a próxima
      }
    }
    throw new Error(
      base === undefined
        ? 'não achei uma base no git (origin/develop, develop, origin/main ou main). Informe --base <ref>.'
        : `a base "${base}" não existe neste repositório.`,
    );
  }
  return {
    cabeca: async () => {
      try {
        const [commit, tree] = await Promise.all([rev('rev-parse', 'HEAD'), rev('rev-parse', 'HEAD^{tree}')]);
        return COMMIT_COMPLETO.test(commit) && COMMIT_COMPLETO.test(tree) ? { commit, tree } : undefined;
      } catch {
        return undefined;
      }
    },
    mudanca: async (base) => {
      const b = await escolherBase(base);
      try {
        const [head, tree, baseCommit, raw, numstat, log, total, sujo] = await Promise.all([
          rev('rev-parse', 'HEAD'),
          rev('rev-parse', 'HEAD^{tree}'),
          rev('merge-base', b, 'HEAD'),
          executor(['diff', '--raw', '-z', '--no-renames', '--full-index', '--relative', `${b}...HEAD`, '--'], raiz),
          executor(['diff', '--numstat', '-z', '--no-renames', '--relative', `${b}...HEAD`, '--'], raiz),
          executor(
            ['log', '-z', `-n${MAXIMO_DE_COMMITS_DA_FICHA}`, '--format=%H%x1f%an%x1f%aI', `${b}..HEAD`, '--'],
            raiz,
          ),
          rev('rev-list', '--count', `${b}..HEAD`),
          executor(['status', '--porcelain=v1', '-z', '--untracked-files=normal'], raiz),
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
        const commits = log
          .split('\0')
          .map((r) => r.split('\x1f'))
          .filter((c) => c.length === 3 && COMMIT_COMPLETO.test(c[0] ?? ''))
          .map((c) => ({ hash: c[0] as string, author: c[1] as string, at: instante(c[2] as string) }));
        const entradasSujas = sujo.split('\0').filter((x) => x.length > 3).length;
        return {
          baseRef: b,
          baseCommit,
          headCommit: head,
          headTree: tree,
          dirtyFiles: entradasSujas,
          commits: { total: Number(total) || commits.length, items: commits },
          arquivos,
        };
      } catch (erro) {
        const msg = erro instanceof Error ? erro.message : String(erro);
        throw new Error(
          /no merge base|merge-base/i.test(msg)
            ? `sem ancestral comum com "${b}" (clone raso?). Rode "git fetch --unshallow" ou informe --base <ref>.`
            : 'o git não conseguiu ler a mudança (veja se esta pasta é um repositório git).',
        );
      }
    },
    commitsDaPrincipal: async (ref, de, ate) => {
      baseValida(ref);
      await executor(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], raiz).catch(() => {
        throw new Error(`a ref "${ref}" não existe neste repositório.`);
      });
      const raso = (await rev('rev-parse', '--is-shallow-repository').catch(() => 'false')) === 'true';
      const args = [
        'log',
        '-z',
        `-n${MAXIMO_DE_COMMITS_DA_PRINCIPAL + 1}`,
        '--format=%H%x1f%P%x1f%T%x1f%an%x1f%aI%x1f%s',
        ...(de ? [`--since=${de}T00:00:00Z`] : []),
        ...(ate ? [`--until=${ate}T23:59:59Z`] : []),
        ref,
        '--',
      ];
      const saida = await executor(args, raiz);
      const todos = saida
        .split('\0')
        .map((r) => r.split('\x1f'))
        .filter((c) => c.length >= 6 && COMMIT_COMPLETO.test(c[0] ?? '') && COMMIT_COMPLETO.test(c[2] ?? ''))
        .map((c) => {
          const pr = prDoAssunto(c.slice(5).join('\x1f'));
          return {
            hash: c[0] as string,
            parents: (c[1] ?? '').split(' ').filter((p) => COMMIT_COMPLETO.test(p)),
            tree: c[2] as string,
            author: c[3] as string,
            at: instante(c[4] as string),
            ...(pr !== undefined ? { prNumber: pr } : {}),
          };
        });
      return {
        commits: todos.slice(0, MAXIMO_DE_COMMITS_DA_PRINCIPAL),
        raso,
        truncado: todos.length > MAXIMO_DE_COMMITS_DA_PRINCIPAL,
      };
    },
  };
}
