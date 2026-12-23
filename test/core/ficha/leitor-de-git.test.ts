// Leitura do Git para a ficha (ADR-0068): status, linhas e blob por arquivo; commits sem mensagem; entrada hostil.
import { describe, expect, it } from 'vitest';
import { lerArgumentos } from '../../../src/cli/args.js';
import { chaveDoAutor } from '../../../src/core/auditoria/ficha.js';
import { criarLeitorDeGit, type ExecutorLocal, lerDiffRaw, lerNumstat } from '../../../src/plataforma/diff-local.js';
import { carregarConfiguracao } from '../../../src/core/comandos/base.js';
import { fichaAutomaticaAtiva } from '../../../src/core/comandos/ficha.js';
import { init } from '../../../src/core/comandos/init.js';
import { type Contexto, registrarEtapa } from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa } from '../../helpers/memoria.js';

const H = (c: string) => c.repeat(40);

describe('leitor de git: saída do diff', () => {
  it('lê status e blob do --raw e linhas do --numstat, inclusive binário e arquivo apagado', () => {
    const raw = [
      `:000000 100644 ${'0'.repeat(40)} ${H('a')} A`,
      'src/novo.ts',
      `:100644 100644 ${H('b')} ${H('c')} M`,
      'src/velho.ts',
      `:100644 000000 ${H('d')} ${'0'.repeat(40)} D`,
      'src/morto.ts',
      '',
    ].join('\0');
    const r = lerDiffRaw(raw);
    expect(r.get('src/novo.ts')).toEqual({ status: 'A', blob: H('a') });
    expect(r.get('src/velho.ts')?.status).toBe('M');
    expect(r.get('src/morto.ts')).toEqual({ status: 'D' });
    const n = lerNumstat('12\t3\tsrc/velho.ts\0-\t-\timg/logo.png\0');
    expect(n.get('src/velho.ts')).toEqual({ added: 12, deleted: 3, binary: false });
    expect(n.get('img/logo.png')?.binary).toBe(true);
  });

  it('caminho com quebra de linha, tabulação ou texto estranho passa inteiro pelo -z', () => {
    const n = lerNumstat('1\t2\tsrc/a\nb\tc.ts\0');
    expect(n.get('src/a\nb\tc.ts')).toEqual({ added: 1, deleted: 2, binary: false });
  });

  it('linha gigante e lixo não quebram nem travam (tempo linear)', () => {
    const inicio = Date.now();
    lerNumstat(`${'9\t'.repeat(200_000)}x\0`);
    lerDiffRaw(`:${' '.repeat(500_000)}\0${'p'.repeat(500_000)}\0`);
    expect(Date.now() - inicio).toBeLessThan(2000);
  });
});

describe('leitor de git: comandos', () => {
  function executor(saidas: Record<string, string>) {
    const chamadas: string[][] = [];
    const exec: ExecutorLocal = async (args) => {
      chamadas.push([...args]);
      const chave = args
        .filter((a) => !a.startsWith('--') && !a.startsWith('-n'))
        .slice(0, 2)
        .join(' ');
      if (args[0] === 'rev-parse' && args[1] === '--verify') {
        if (args[3] === 'refs/remotes/origin/develop^{commit}') return `${H('1')}\n`;
        if (args[3] === 'HEAD^{commit}') return `${H('3')}\n`;
        throw new Error('sem');
      }
      for (const [k, v] of Object.entries(saidas)) if (chave.startsWith(k)) return v;
      return '';
    };
    return { exec, chamadas };
  }

  it('monta a mudança sem ler mensagem de commit nem conteúdo, com argumentos em array e base validada', async () => {
    const { exec, chamadas } = executor({
      'rev-parse HEAD^{tree}': `${H('2')}\n`,
      'rev-parse HEAD': `${H('3')}\n`,
      'merge-base': `${H('1')}\n`,
      diff: `:000000 100644 ${'0'.repeat(40)} ${H('a')} A\0src/novo.ts\0`,
      log: `${H('3')}\x1fCarlos Lima\x1fcarlos@exemplo.com\x1f2026-11-10T10:00:00-03:00\0`,
      'rev-list': '7\n',
      status: ' M src/x.ts\0?? novo.txt\0',
    });
    const leitor = criarLeitorDeGit('/p', exec);
    const m = await leitor.mudanca();
    expect(m.baseRef).toBe('origin/develop');
    expect(m.commits.total).toBe(7);
    expect(m.commits.items[0]).toEqual({
      hash: H('3'),
      author: 'Carlos Lima',
      authorKey: chaveDoAutor('carlos@exemplo.com'),
      at: '2026-11-10T13:00:00.000Z',
    });
    expect(JSON.stringify(m)).not.toContain('carlos@exemplo.com');
    expect(m.dirtyFiles).toBe(2);
    expect(m.arquivos[0]?.path).toBe('src/novo.ts');
    const formatos = chamadas
      .filter((c) => c[0] === 'log')
      .flat()
      .filter((a) => a.startsWith('--format'));
    expect(formatos[0]).toBe('--format=%H%x1f%an%x1f%ae%x1f%aI');
    // hashes resolvidos: nenhuma chamada de diff/log usa o nome da branch nem HEAD solto
    expect(chamadas.filter((c) => c[0] === 'diff').every((c) => c.includes(H('1')) && c.includes(H('3')))).toBe(true);
    expect(
      chamadas.filter((c) => c[0] === 'log').every((c) => c.includes('--no-show-signature') && c.includes('.')),
    ).toBe(true);
    expect(chamadas.every((c) => !c.some((a) => /^-c$|--exec|--output/.test(a)))).toBe(true);
    await expect(leitor.mudanca('--output=/tmp/x')).rejects.toThrow(/recusada/);
  });

  it('commits da principal: guarda só número do PR do assunto, nunca o assunto', async () => {
    const exec: ExecutorLocal = async (args) => {
      if (args[0] === 'rev-parse' && args[1] === '--is-shallow-repository') return 'true\n';
      if (args[0] === 'rev-parse' && args[1] === '--verify') return `${H('9')}\n`;
      if (args[0] === 'log')
        return `${H('a')}\x1f${H('b')} ${H('c')}\x1f${H('d')}\x1fAna\x1f2026-11-10T10:00:00Z\x1f2026-11-10T10:00:00Z\x1fAdiciona CSV (#142)\0`;
      return 'ok\n';
    };
    const r = await criarLeitorDeGit('/p', exec).commitsDaPrincipal('origin/main', '2026-11-01', '2026-11-30');
    expect(r.commits[0]).toEqual({
      hash: H('a'),
      parents: [H('b'), H('c')],
      tree: H('d'),
      author: 'Ana',
      at: '2026-11-10T10:00:00.000Z',
      committedAt: '2026-11-10T10:00:00.000Z',
      prNumber: 142,
    });
    expect(JSON.stringify(r)).not.toContain('Adiciona');
    expect(r.raso).toBe(true);
  });
});

describe('CLI e G3', () => {
  it('flags novas só valem nos comandos certos', () => {
    const a = lerArgumentos([
      'workflow',
      'analyze',
      'csv',
      '--record',
      '--pr',
      'https://x.com/o/r/pull/3',
      '--board-items',
      'b.json',
    ]);
    expect(typeof a).toBe('object');
    if (typeof a === 'string') return;
    expect(a.record).toBe(true);
    expect(a.prUrl).toBe('https://x.com/o/r/pull/3');
    expect(a.boardItems).toBe('b.json');
    const e = lerArgumentos(['evidence', '--redact-paths', '--reconcile', '--main', 'origin/main']);
    if (typeof e === 'string') throw new Error(e);
    expect([e.redactPaths, e.reconcile, e.main]).toEqual([true, true, 'origin/main']);
  });

  it('G3 de pessoa em projeto com hub grava headCommit no gate e a ficha logo depois; sem hub, nada novo no log', async () => {
    const montar = (hub: boolean, extras: Record<string, string> = {}) => {
      const arquivos = arquivosEmMemoria({
        'specs/csv/spec.md': '# Spec\n## Critérios de aceitação\n- AC-1: x\n',
        'specs/csv/plan.md': '- AC-1 `src/a.ts`\n',
        'specs/csv/tasks.md': '- [x] AC-1 `src/a.ts`\n',
        ...(hub ? { '.harness/audit-hub.json': '{}' } : {}),
        ...extras,
      });
      const ctx: Contexto = {
        arquivos,
        git: gitEmMemoria({}),
        relogio: { agora: () => new Date('2026-11-12T10:00:00.000Z') },
        identity: identidadeFixa('Marina'),
        harness: '0.0.0',
        tipoDeAtor: 'human',
        leitorDeGit: {
          mudanca: async () => ({
            baseRef: 'main',
            baseCommit: H('1'),
            headCommit: H('3'),
            headTree: H('2'),
            dirtyFiles: 0,
            commits: { total: 1, items: [{ hash: H('3'), author: 'Dev', at: '2026-11-10T10:00:00.000Z' }] },
            arquivos: [{ path: 'src/a.ts', status: 'M', added: 1, deleted: 0, binary: false }],
          }),
          cabeca: async () => ({ commit: H('3'), tree: H('2') }),
          commitsDaPrincipal: async () => ({ commits: [], raso: false, truncado: false, refCommit: 'a'.repeat(40) }),
        },
      };
      return { ctx, arquivos };
    };
    const percorrer = async (hub: boolean, extras: Record<string, string> = {}) => {
      const { ctx, arquivos } = montar(hub, extras);
      const antesDaSpec = {
        'specs/csv/spec.md': arquivos.mapa.get('specs/csv/spec.md') as string,
        'specs/csv/plan.md': arquivos.mapa.get('specs/csv/plan.md') as string,
        'specs/csv/tasks.md': arquivos.mapa.get('specs/csv/tasks.md') as string,
      };
      for (const k of Object.keys(antesDaSpec)) arquivos.mapa.delete(k); // G1 não confere spec que ainda não existe
      const sequencia = [
        ['E0', 'executed'],
        ['E1', 'executed'],
        ['E2', 'skipped'],
        ['G0', 'verified'],
        ['G1', 'verified'],
        ['E3', 'executed'],
        ['G2', 'verified'],
        ['E4', 'verified'],
        ['E5', 'executed'],
        ['G3', 'verified'],
      ] as const;
      for (const [etapa, res] of sequencia) {
        if (etapa === 'E3') for (const [k, v] of Object.entries(antesDaSpec)) arquivos.mapa.set(k, v);
        const r = await registrarEtapa(ctx, {
          item: 'csv',
          step: etapa,
          result: res,
          agent: 'human',
          canal: 'cli-tty',
        });
        if (r.code !== 0) throw new Error(`${etapa}: ${r.erros.join(' ')}`);
      }
      return [...arquivos.mapa.entries()]
        .filter(([k]) => k.startsWith('.harness/audit/') && k.endsWith('.jsonl'))
        .map(([, v]) => v)
        .join('');
    };
    const comHub = await percorrer(true);
    const semHub = await percorrer(false);
    // sem hub nunca há `change` nem `headCommit` no log
    expect(semHub).not.toContain('"type":"change"');
    expect(semHub).not.toContain('headCommit');
    expect(comHub).toContain('"step":"G3"');
    expect(comHub).toContain(`"headCommit":"${H('3')}"`);
    expect(comHub).toContain('"type":"change"');
    // Sem hub, com `changeRecord: auto` na configuração (o `init` liga em projeto novo): grava como com hub.
    const config = (changeRecord?: string) => ({
      '.harness/config.json': JSON.stringify({
        configVersion: 0,
        environments: ['claude-code'],
        allowedSources: [],
        packages: {},
        ...(changeRecord ? { changeRecord } : {}),
      }),
    });
    const ligada = await percorrer(false, config('auto'));
    expect(ligada).toContain(`"headCommit":"${H('3')}"`);
    expect(ligada).toContain('"type":"change"');
    // Projeto que já existia (sem a chave), `manual` ou configuração que não valida: nada muda.
    for (const extras of [config(), config('manual'), { '.harness/config.json': '{"changeRecord":"auto"' }]) {
      const desligada = await percorrer(false, extras);
      expect(desligada).not.toContain('"type":"change"');
      expect(desligada).not.toContain('headCommit');
    }
  });

  it('init liga a ficha automática em projeto novo', async () => {
    const arquivos = arquivosEmMemoria({});
    const ctx: Contexto = {
      arquivos,
      git: gitEmMemoria({}),
      relogio: { agora: () => new Date('2026-11-12T10:00:00.000Z') },
      identity: identidadeFixa('Marina'),
      harness: '0.0.0',
      tipoDeAtor: 'human',
    };
    expect((await init(ctx, { dryRun: false })).code).toBe(0);
    const config = await carregarConfiguracao(arquivos);
    expect(config.ok && config.valor.changeRecord).toBe('auto');
    // `add` e `remove` regravam a configuração: a chave não pode sumir.
    expect(await fichaAutomaticaAtiva({ ...ctx, leitorDeGit: {} as never })).toBe(true);
    expect(await fichaAutomaticaAtiva(ctx)).toBe(false);
  });
});
