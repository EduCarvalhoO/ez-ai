import { describe, expect, it } from 'vitest';
import { lerArgumentos } from '../../src/cli/args.js';
import { main } from '../../src/cli/main.js';
import { type Contexto, init, registrarEvento, type SistemaDeArquivos } from '../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';
import { LICENCA_LIBERADA } from '../helpers/licenca.js';

async function executar(args: string[], projeto: Contexto, pastas: Record<string, SistemaDeArquivos>) {
  const out: string[] = [];
  const err: string[] = [];
  const c = await main(
    args,
    { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
    {
      criarContexto: async () => projeto,
      criarArquivosDe: async (p) => {
        const a = pastas[p];
        if (!a) throw new Error(`sem pasta ${p}`);
        return a;
      },
      relogio: relogioFixo('2026-11-03T00:00:00.000Z'),
      licenca: LICENCA_LIBERADA,
    },
  );
  return { c, out: out.join(''), err: err.join('') };
}

describe('CLI: hub e audit ship/archive', () => {
  it('lê as opções novas e recusa onde não se aplicam', () => {
    expect(lerArgumentos(['hub', 'add', 'api', '--description', 'API'])).toMatchObject({
      command: 'hub',
      posicionais: ['add', 'api'],
      description: 'API',
    });
    expect(lerArgumentos(['audit', 'ship', '--hub', '../hub', '--repo', 'api'])).toMatchObject({
      hub: '../hub',
      repo: 'api',
    });
    expect(lerArgumentos(['hub', 'evidence', '--from', '2026-11-01', '--output', 'ev'])).toMatchObject({
      from: '2026-11-01',
      output: 'ev',
    });
    expect(typeof lerArgumentos(['list', '--hub', 'x'])).toBe('string');
    expect(typeof lerArgumentos(['hub', 'add', 'a', 'b'])).toBe('string');
  });

  it('de ponta a ponta: hub init, add, ship, verify, evidence e evidence verify', async () => {
    const projeto: Contexto = {
      arquivos: arquivosEmMemoria(),
      git: gitEmMemoria({}),
      relogio: relogioFixo(),
      identity: identidadeFixa(),
      harness: '0.0.0',
      tipoDeAtor: 'human',
    };
    await init(projeto, { dryRun: false });
    await registrarEvento(projeto, {
      type: 'operation',
      result: 'executed',
      data: { command: 'validate', dryRun: false, packages: [] },
    });
    const hub = arquivosEmMemoria();
    const pastas: Record<string, SistemaDeArquivos> = { '.': hub, '../hub': hub };
    expect((await executar(['hub', 'init', 'acme'], projeto, pastas)).c).toBe(0);
    expect((await executar(['hub', 'add', 'api'], projeto, pastas)).c).toBe(0);
    const ship = await executar(['audit', 'ship', '--hub', '../hub', '--repo', 'api'], projeto, pastas);
    expect(ship.c, ship.err).toBe(0);
    expect((await executar(['hub', 'verify'], projeto, pastas)).out).toContain('Hub confere');
    expect((await executar(['hub', 'status'], projeto, pastas)).c).toBe(0);
    const ev = await executar(['hub', 'evidence', '--output', 'ev'], projeto, pastas);
    expect(hub.mapa.get('ev/company-report.json')).toContain('2026-11-03T00:00:00.000Z');
    expect(ev.c).toBe(0);
    pastas.ev = arquivosEmMemoria(
      Object.fromEntries([...hub.mapa].filter(([k]) => k.startsWith('ev/')).map(([k, v]) => [k.slice(3), v])),
    );
    expect((await executar(['evidence', 'verify', 'ev'], projeto, pastas)).out).toContain(
      'Evidência da empresa confere',
    );
    const arq = await executar(['audit', 'archive', '--hub', '../hub', '--repo', 'api'], projeto, pastas);
    expect(arq.out).toContain('Nada a arquivar');
    expect((await executar(['hub'], projeto, pastas)).err).toContain('ez-ai hub init');
    expect((await executar(['audit', 'ship'], projeto, pastas)).err).toContain('audit ship --hub');
    expect((await executar(['audit', 'repair', '--repo', 'x'], projeto, pastas)).c).toBe(1);
  });
});
