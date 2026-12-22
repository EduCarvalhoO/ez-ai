import { rmSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { lerArgumentos } from '../../src/cli/args.js';
import { type Dependencias, main } from '../../src/cli/main.js';
import { fragmentoDeHook } from '../../src/core/adaptadores/configuracao.js';
import {
  atualizarOficiais,
  type Contexto,
  configurarProjeto,
  init,
  nomesOficiais,
  ORIGENS_OFICIAIS,
  serializarConfiguracao,
  validarConfiguracao,
} from '../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';
import { LICENCA_LIBERADA } from '../helpers/licenca.js';

const WF = 'https://github.com/educarvalhoo/workflow-feature';
const SHA = 'a'.repeat(40);
const manifesto = (versao: string) =>
  JSON.stringify({
    manifestVersion: 0,
    name: 'educarvalhoo/workflow-feature',
    version: versao,
    description: 'Workflow de teste',
    license: 'MIT',
    repository: WF,
    components: [{ id: 'wf', type: 'instruction', file: 'instrucoes/w.md' }],
  });
const repos = {
  [WF]: {
    tags: { 'v0.12.0': SHA, 'v0.13.0': 'b'.repeat(40) },
    commits: {
      [SHA]: { 'harness-package.json': manifesto('0.12.0'), 'instrucoes/w.md': 'w' },
      ['b'.repeat(40)]: { 'harness-package.json': manifesto('0.13.0'), 'instrucoes/w.md': 'w2' },
    },
  },
};

function contexto(ator: Contexto['tipoDeAtor'] = 'human'): Contexto {
  return {
    arquivos: arquivosEmMemoria(),
    git: gitEmMemoria(repos),
    relogio: relogioFixo(),
    identity: identidadeFixa('ana@empresa.com'),
    harness: '0.0.0',
    tipoDeAtor: ator,
  };
}

async function executar(args: string[], projeto: Contexto, extra: Partial<Dependencias> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const c = await main(
    args,
    { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
    {
      criarContexto: async () => projeto,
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

const temporarias: string[] = [];
afterEach(() => {
  for (const t of temporarias.splice(0)) rmSync(t, { recursive: true, force: true });
});

describe('setup e pacotes oficiais (ADR-0052)', () => {
  it('as origens oficiais estão liberadas sem allowedSources', () => {
    expect(ORIGENS_OFICIAIS).toContain(WF);
    expect(ORIGENS_OFICIAIS).not.toContain('https://github.com/educarvalhoo/ez-ai-catalogo');
  });

  it('setup faz init, catálogo, autoUpdate, add na versão mais nova e apply', async () => {
    const c = contexto();
    const seco = await configurarProjeto(c, { with: [], acceptPermissions: false, dryRun: true });
    expect(seco.output.join('\n')).toContain('dry-run');
    expect(await c.arquivos.existe('.harness/config.json')).toBe(false);
    const r = await configurarProjeto(c, { with: [], acceptPermissions: false, dryRun: false });
    expect(r.code, r.erros.join('\n')).toBe(0);
    const cfg = validarConfiguracao(await c.arquivos.read('.harness/config.json'));
    expect(cfg.ok && cfg.valor).toMatchObject({
      autoUpdate: 'notify',
      catalog: { repository: 'https://github.com/educarvalhoo/ez-ai-catalogo' },
      packages: [{ name: 'educarvalhoo/workflow-feature', version: '>=0.1.0 <1.0.0' }],
    });
    expect(await c.arquivos.read('.harness/lock.json')).toContain('"version": "0.13.0"');
    expect(cfg.ok && nomesOficiais(cfg.valor)).toEqual(['educarvalhoo/workflow-feature']);
    const de_novo = await configurarProjeto(c, { with: [], acceptPermissions: false, dryRun: false });
    expect(de_novo.output.join('\n')).toContain('Pacotes em dia (1)');
    expect(
      (await configurarProjeto(c, { with: ['policy-xyz'], acceptPermissions: false, dryRun: false })).erros[0],
    ).toContain('desconhecido');
  });

  it('setup --with policy-soc2 usa o espelho do servidor de licenças e declara o host (ADR-0061)', async () => {
    const espelho = 'https://licencas.ezproof.com.br/educarvalhoo/policy-soc2';
    const original = 'https://github.com/educarvalhoo/policy-soc2';
    const regra = JSON.stringify({
      manifestVersion: 0,
      name: 'educarvalhoo/policy-soc2',
      version: '0.1.0',
      description: 'Regras SOC 2',
      license: 'MIT',
      repository: original,
      components: [{ id: 'soc2', type: 'instruction', file: 'instrucoes/s.md' }],
    });
    const c: Contexto = {
      ...contexto(),
      git: gitEmMemoria({
        ...repos,
        [espelho]: {
          tags: { 'v0.1.0': SHA },
          commits: { [SHA]: { 'harness-package.json': regra, 'instrucoes/s.md': 's' } },
        },
      }),
    };
    const r = await configurarProjeto(c, { with: ['policy-soc2'], acceptPermissions: false, dryRun: false });
    expect(r.code, r.erros.join('\n')).toBe(0);
    expect(r.output.join('\n')).toContain('licencas.ezproof.com.br');
    const cfg = validarConfiguracao(await c.arquivos.read('.harness/config.json'));
    expect(cfg.ok && cfg.valor.trustedHosts).toEqual([
      { host: 'licencas.ezproof.com.br', kind: 'mirror', mirrorOf: 'github.com' },
    ]);
    expect(cfg.ok && cfg.valor.packages.map((p) => p.name).sort()).toEqual([
      'educarvalhoo/policy-soc2',
      'educarvalhoo/workflow-feature',
    ]);
    // O pacote vindo do espelho oficial conta como oficial (a atualização automática o acompanha).
    expect(cfg.ok && nomesOficiais(cfg.valor)).toContain('educarvalhoo/policy-soc2');
  });

  it('atualização automática recusa pacote sem assinatura e só avisa', async () => {
    const c = contexto();
    await configurarProjeto(c, { with: [], acceptPermissions: false, dryRun: false });
    const r = await atualizarOficiais(c);
    expect(r.code).toBe(0);
    expect(r.erros.join('\n')).toContain('sem assinatura conferida');
    const desligado = contexto();
    await init(desligado, { dryRun: false });
    expect(await atualizarOficiais(desligado)).toEqual({ code: 0, output: [], erros: [] });
  });

  it('setup pela CLI e opções novas', async () => {
    const c = contexto();
    const r = await executar(['setup'], c);
    expect(r.c, r.err).toBe(0);
    expect(r.out).toContain('Pronto.');
    expect(lerArgumentos(['setup', '--with', 'policy-soc2,policy-iso27001'])).toMatchObject({
      with: ['policy-soc2', 'policy-iso27001'],
    });
    expect(lerArgumentos(['audit', 'ship', '--push'])).toMatchObject({ push: true });
    expect(typeof lerArgumentos(['list', '--push'])).toBe('string');
    expect(typeof lerArgumentos(['hook', 'session-end', '--dry-run'])).toBe('string');
  });

  it('add e remove não apagam trustedHosts', () => {
    const texto = JSON.stringify({
      configVersion: 0,
      environments: ['claude-code'],
      allowedSources: [],
      packages: {},
      trustedHosts: [{ host: 'git.empresa.com', kind: 'ghes' }],
    });
    const lido = validarConfiguracao(texto);
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const de_novo = validarConfiguracao(serializarConfiguracao(lido.valor));
    expect(de_novo.ok && de_novo.valor).toMatchObject({ trustedHosts: [{ host: 'git.empresa.com' }] });
  });
});

describe('hooks de sessão', () => {
  it('hook de sessão sai sem onFailure block e com prazo maior', () => {
    const modelo = {
      arquivoDeHooks: '.claude/settings.json',
      arquivoDeMcp: '.mcp.json',
      eventos: {
        'before-tool': 'PreToolUse',
        'after-tool': 'PostToolUse',
        'prompt-submit': 'UserPromptSubmit',
        'session-start': 'SessionStart',
        'session-end': 'SessionEnd',
      },
      raizDosPacotes: '.harness/packages',
      extrasDoHook: { onFailure: 'block' },
    } as const;
    const componente = (event: 'session-end' | 'before-tool') => ({
      id: 'h',
      type: 'hook' as const,
      file: 'hooks/s.mjs',
      event,
      command: { program: 'node', arguments: ['hooks/s.mjs'] },
      permissions: {
        configureEnvironment: ['.claude/settings.json'],
        read: [],
        write: [],
        execute: [],
        network: [],
        secrets: [],
      },
    });
    const entrada = {
      manifesto: { name: 'educarvalhoo/workflow-feature' },
      arquivos: new Map([['hooks/s.mjs', '']]),
    } as never;
    const sessao = fragmentoDeHook(modelo, entrada, componente('session-end') as never);
    expect('fragmento' in sessao && sessao.fragmento.valor).toMatchObject({ hooks: [{ timeout: 120 }] });
    expect(JSON.stringify(sessao)).not.toContain('onFailure');
    expect(JSON.stringify(fragmentoDeHook(modelo, entrada, componente('before-tool') as never))).toContain('onFailure');
  });
});
