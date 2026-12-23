// Leitor de git contra um repositório de verdade (ADR-0068): data do committer retroativa, tag com nome de branch, config
// do repositório, subpasta de monorepo e renomeação. Cada teste cria o próprio repositório em pasta temporária.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { criarLeitorDeGit } from '../../../src/plataforma/diff-local.js';

const pastas: string[] = [];
afterAll(() => {
  for (const p of pastas) rmSync(p, { recursive: true, force: true });
});

function repo(): {
  dir: string;
  git: (...a: string[]) => string;
  commit: (arq: string, texto: string, quando?: string) => string;
} {
  const dir = mkdtempSync(join(tmpdir(), 'ezproof-git-'));
  pastas.push(dir);
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: join(dir, '.nada'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Carlos Lima',
    GIT_AUTHOR_EMAIL: 'carlos@x.com',
    GIT_COMMITTER_NAME: 'Carlos Lima',
    GIT_COMMITTER_EMAIL: 'carlos@x.com',
  };
  const git = (...a: string[]): string =>
    execFileSync('git', a, { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init', '-q', '-b', 'main');
  const commit = (arq: string, texto: string, quando?: string): string => {
    mkdirSync(join(dir, arq, '..'), { recursive: true });
    writeFileSync(join(dir, arq), texto);
    git('add', '-A');
    const e = quando ? { GIT_COMMITTER_DATE: quando, GIT_AUTHOR_DATE: quando } : {};
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', `muda ${arq} (#7)`], {
      cwd: dir,
      env: { ...env, ...e },
    });
    return git('rev-parse', 'HEAD');
  };
  return { dir, git, commit };
}

describe('leitor de git com repositório real', () => {
  it('data do committer retroativa não esconde commit do período; e-mail vira só a chave', async () => {
    const r = repo();
    r.commit('a.txt', '1', '2026-01-01T10:00:00Z');
    const recente = r.commit('b.txt', '2', '2026-11-10T10:00:00Z');
    // commit mais novo na ordem do grafo, mas com data de committer ANTIGA (rebase/cherry-pick retroativo)
    const retro = r.commit('c.txt', '3', '2026-11-05T10:00:00Z');
    const l = criarLeitorDeGit(r.dir);
    const { commits, refCommit } = await l.commitsDaPrincipal('main', '2026-11-01', '2026-11-30');
    expect(commits.map((c) => c.hash).sort()).toEqual([recente, retro].sort());
    expect(refCommit).toBe(retro);
    expect(commits.every((c) => c.prNumber === 7)).toBe(true);
    const m = await l.mudanca('main').catch((e: Error) => e.message);
    expect(typeof m).toBe('object');
  });

  it('tag com o nome da branch de base não sequestra a base: ref ambígua é recusada; sem tag usa a branch', async () => {
    const r = repo();
    r.commit('a.txt', '1');
    r.git('checkout', '-q', '-b', 'develop');
    const base = r.commit('b.txt', '2');
    r.git('checkout', '-q', '-b', 'feature');
    r.commit('c.txt', '3');
    const l = criarLeitorDeGit(r.dir);
    expect((await l.mudanca()).baseRef).toBe('develop');
    expect((await l.mudanca()).arquivos.map((a) => a.path)).toEqual(['c.txt']);
    r.git('tag', 'develop', 'main');
    const depois = await l.mudanca();
    expect(depois.arquivos.map((a) => a.path)).toEqual(['c.txt']);
    await expect(l.mudanca('develop')).rejects.toThrow(/ambígua/);
    expect(base).toMatch(/^[0-9a-f]{40}$/);
  });

  it('config do repositório (log.showSignature, rename) não muda o que o ezproof lê', async () => {
    const r = repo();
    r.commit('a.txt', 'um\ndois\ntres\nquatro\ncinco\n');
    r.git('checkout', '-q', '-b', 'develop');
    r.git('checkout', '-q', '-b', 'feature');
    r.git('config', 'log.showSignature', 'true');
    r.git('config', 'diff.renames', 'true');
    r.git('mv', 'a.txt', 'b.txt');
    r.git('add', '-A');
    execFileSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'renomeia'], {
      cwd: r.dir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'C',
        GIT_AUTHOR_EMAIL: 'c@x.com',
        GIT_COMMITTER_NAME: 'C',
        GIT_COMMITTER_EMAIL: 'c@x.com',
      },
    });
    const m = await criarLeitorDeGit(r.dir).mudanca();
    expect(m.arquivos.map((a) => `${a.status}:${a.path}`).sort()).toEqual(['A:b.txt', 'D:a.txt']);
    expect(m.commits.items).toHaveLength(1);
    expect(m.dirtyFiles).toBe(0);
  });

  it('renomeação não commitada conta como 2 entradas, não 3 (status sem renames)', async () => {
    const r = repo();
    r.commit('a.txt', 'x');
    r.git('checkout', '-q', '-b', 'develop');
    r.git('checkout', '-q', '-b', 'feature');
    r.commit('f.txt', 'y');
    r.git('mv', 'a.txt', 'z.txt');
    const m = await criarLeitorDeGit(r.dir).mudanca();
    expect(m.dirtyFiles).toBe(2);
  });

  it('projeto numa subpasta de monorepo: só commits e arquivos da subpasta', async () => {
    const r = repo();
    r.commit('lib/a.txt', '1');
    r.git('checkout', '-q', '-b', 'develop');
    r.git('checkout', '-q', '-b', 'feature');
    r.commit('outro/x.txt', '2');
    const meu = r.commit('app/y.txt', '3');
    const l = criarLeitorDeGit(join(r.dir, 'app'));
    const m = await l.mudanca();
    expect(m.arquivos.map((a) => a.path)).toEqual(['y.txt']);
    expect(m.commits.items.map((c) => c.hash)).toEqual([meu]);
    expect(m.commits.total).toBe(1);
  });
});
