import { describe, expect, it } from 'vitest';
import { adapterAgentsMd } from '../../src/adapters/agents-md/index.js';
import { adapterClaudeCode } from '../../src/adapters/claude-code/index.js';
import { adapterCopilot } from '../../src/adapters/copilot/index.js';
import { lerArgumentos } from '../../src/cli/args.js';
import { main } from '../../src/cli/main.js';
import { type Contexto, init } from '../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';

const novo = (): Contexto => ({
  arquivos: arquivosEmMemoria(),
  git: gitEmMemoria({}),
  relogio: relogioFixo(),
  identity: identidadeFixa(),
  harness: '0.0.0',
  tipoDeAtor: 'human',
  adapters: [adapterClaudeCode, adapterCopilot, adapterAgentsMd],
});

function executar(args: string[], projetos: Record<string, Contexto>, pastas: Record<string, Contexto> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const codigo = main(
    args,
    { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
    {
      criarContexto: async (p) =>
        projetos[p] ??
        (() => {
          throw new Error(`sem projeto ${p}`);
        })(),
      criarArquivosDe: async (p) =>
        (
          pastas[p] ??
          (() => {
            throw new Error(`sem pasta ${p}`);
          })()
        ).arquivos,
    },
  );
  return codigo.then((c) => ({ c, out: out.join(''), err: err.join('') }));
}

describe('CLI: evidence, workspace e matrix', () => {
  it('lê as opções e recusa o que não é do comando', () => {
    const ok = lerArgumentos(['evidence', '--from', '2026-12-01', '--to', '2026-12-31', '--output', 'ev']);
    expect(ok).toMatchObject({ command: 'evidence', from: '2026-12-01', to: '2026-12-31', output: 'ev' });
    expect(
      lerArgumentos(['workspace', 'add', 'api', '../api', '--role', 'backend', '--description', 'API']),
    ).toMatchObject({
      command: 'workspace',
      role: 'backend',
      description: 'API',
    });
    expect(typeof lerArgumentos(['matrix', 'extra'])).toBe('string');
    expect(typeof lerArgumentos(['matrix', '--dry-run'])).toBe('string');
    expect(typeof lerArgumentos(['scan', '--from', 'x'])).toBe('string');
  });

  it('evidence e evidence verify de ponta a ponta', async () => {
    const p = novo();
    await init(p, { dryRun: false });
    const gerar = await executar(['evidence', '--output', 'ev'], { '.': p });
    expect(gerar.c).toBe(0);
    expect(gerar.out).toContain('Relatório de evidência gravado');
    const mapa = (p.arquivos as unknown as { mapa: Map<string, string> }).mapa;
    const pasta = novo();
    for (const [c, v] of mapa) if (c.startsWith('ev/')) await pasta.arquivos.gravar(c.slice(3), v);
    const ok = await executar(['evidence', 'verify', 'ev'], {}, { ev: pasta });
    expect(ok.c).toBe(0);
    expect(ok.out).toContain('Evidência confere');
    await pasta.arquivos.gravar('evidence-report.md', 'alterado');
    const ruim = await executar(['evidence', 'verify', 'ev'], {}, { ev: pasta });
    expect(ruim.c).toBe(1);
    expect(ruim.err).toContain('NÃO confere');
    const hash = ok.out.match(/sha256:[0-9a-f]{64}/)?.[0] ?? '';
    expect((await executar(['evidence', 'verify', 'ev', '--expect', hash], {}, { ev: pasta })).c).toBe(1);
    expect((await executar(['evidence', 'verify'], {})).c).toBe(2);
    expect((await executar(['evidence', 'outra'], { '.': p })).c).toBe(1);
  });

  it('workspace pelos subcomandos e matrix', async () => {
    const hub = novo();
    const api = novo();
    await init(api, { dryRun: false });
    // Raiz do hub é "."; qualquer outro caminho que a CLI pedir (a pasta do repositório) é o projeto da api.
    const criarContexto = async (p: string) => (p === '.' ? hub : api);
    const rodar = (args: string[]) => main(args, { stdout: () => {}, stderr: () => {} }, { criarContexto });
    expect(await rodar(['workspace'])).toBe(1);
    expect(await rodar(['workspace', 'init', 'loja'])).toBe(0);
    expect(await rodar(['workspace', 'add', 'api', 'api', '--role', 'backend'])).toBe(0);
    for (const sub of ['list', 'status', 'validate', 'context', 'evidence']) {
      expect(await rodar(['workspace', sub]), sub).toBe(0);
    }
    const m = await executar(['matrix'], { '.': hub });
    expect(m.c).toBe(0);
    expect(m.out).toContain('o que cada ambiente bloqueia');
  });
});
