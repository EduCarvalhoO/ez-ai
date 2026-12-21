// Arquivos alterados do projeto em relação a uma base do git (ADR-0055), para `workflow analyze`. Só lê o repositório
// local: argumentos em array (sem shell), base validada e antes de `--`, nenhum hook roda. Inclui commits da base até o
// HEAD, mudanças ainda não commitadas e arquivos novos não rastreados. A raiz do projeto é o diretório de trabalho do
// git, então os caminhos já saem relativos a ela.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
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
