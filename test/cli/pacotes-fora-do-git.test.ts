import { describe, expect, it } from 'vitest';
import { lerArgumentos } from '../../src/cli/args.js';
import { type Dependencias, main } from '../../src/cli/main.js';
import { configurarProjeto, type Contexto } from '../../src/core/index.js';
import { comArquivosYaml } from '../../src/core/configuracao/yaml-virtual.js';
import { LICENCA_LIBERADA } from '../helpers/licenca.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';

const WF = 'https://github.com/educarvalhoo/workflow-feature';
const SHA = 'a'.repeat(40);
const manifesto = JSON.stringify({
  manifestVersion: 0,
  name: 'educarvalhoo/workflow-feature',
  version: '0.11.0',
  description: 'Workflow de teste',
  license: 'MIT',
  repository: WF,
  components: [{ id: 'wf', type: 'instruction', file: 'instrucoes/w.md' }],
});
const repos = {
  [WF]: {
    tags: { 'v0.11.0': SHA },
    commits: { [SHA]: { 'harness-package.json': manifesto, 'instrucoes/w.md': 'w' } },
  },
};

function projeto(inicial: Record<string, string> = {}) {
  const arquivos = arquivosEmMemoria(inicial);
  const ctx: Contexto = {
    arquivos: comArquivosYaml(arquivos),
    git: gitEmMemoria(repos),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  };
  return { ctx, mapa: arquivos.mapa };
}

async function rodar(args: string[], ctx: Contexto, extra: Partial<Dependencias> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const c = await main(
    args,
    { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
    {
      criarContexto: async () => ctx,
      relogio: relogioFixo(),
      perguntarNoTerminal: null,
      pastaDoEstado: null,
      ultimaAtualizacao: null,
      licenca: LICENCA_LIBERADA,
      ...extra,
    },
  );
  return { c, out: out.join(''), err: err.join('') };
}

describe('comandos novos da Sprint 39', () => {
  it('lê os argumentos de install, ensure, rollback, migrate e hook ensure --session', () => {
    expect(lerArgumentos(['install', '--force'])).toMatchObject({ command: 'install', force: true });
    expect(lerArgumentos(['ensure'])).toMatchObject({ command: 'ensure' });
    expect(lerArgumentos(['rollback', 'a/b', '--to', '1.0.0'])).toMatchObject({
      command: 'rollback',
      posicionais: ['a/b'],
      to: '1.0.0',
    });
    expect(lerArgumentos(['migrate', '--dry-run'])).toMatchObject({ command: 'migrate', dryRun: true });
    expect(lerArgumentos(['hook', 'ensure', '--session'])).toMatchObject({ command: 'hook', session: true });
    expect(typeof lerArgumentos(['ensure', '--dry-run'])).toBe('string');
    expect(typeof lerArgumentos(['migrate', '--session'])).toBe('string');
  });

  it('setup num clone (config e lockfile no Git, sem pacote) só baixa; hook ensure barra o pedido sem rede e libera depois', async () => {
    const { ctx, mapa } = projeto();
    const feito = await configurarProjeto(ctx, { with: [], acceptPermissions: false, dryRun: false });
    expect(feito.code, feito.erros.join('\n')).toBe(0);
    // O clone de outro dev: só o que está no Git.
    const clone = projeto(
      Object.fromEntries(
        [...mapa].filter(([c]) => !c.startsWith('.harness/packages/') && !c.startsWith('.harness/audit/')),
      ),
    );
    const barrado = await rodar(['hook', 'ensure'], { ...clone.ctx, git: gitEmMemoria({}) });
    expect(barrado.c).toBe(2);
    expect(barrado.err).toContain('não estão baixados');
    const sessao = await rodar(['hook', 'ensure', '--session'], { ...clone.ctx, git: gitEmMemoria({}) });
    expect(sessao.c).toBe(0);
    const ok = await rodar(['hook', 'ensure'], clone.ctx);
    expect(ok.c, ok.err).toBe(0);
    expect(ok.out).toContain('baixados');
    expect([...clone.mapa.keys()].some((c) => c.startsWith('.harness/packages/'))).toBe(true);
    const de_novo = await rodar(['hook', 'ensure'], clone.ctx);
    expect(de_novo.c).toBe(0);
    expect(de_novo.out).toBe('');
    const setupNoClone = projeto(Object.fromEntries([...mapa].filter(([c]) => !c.startsWith('.harness/packages/'))));
    const s = await rodar(['setup'], setupNoClone.ctx);
    expect(s.out).toContain('só baixou o que o lockfile trava');
  });

  it('hook ensure fora de um projeto do ezproof não faz nada', async () => {
    const r = await rodar(['hook', 'ensure'], projeto().ctx);
    expect(r.c).toBe(0);
    expect(r.out + r.err).toBe('');
  });
});
