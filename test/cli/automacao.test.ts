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
    expect(ORIGENS_OFICIAIS).not.toContain('https://github.com/educarvalhoo/ezproof-catalogo');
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
      catalog: { repository: 'https://github.com/educarvalhoo/ezproof-catalogo' },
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

  describe('setup --with policy-soc2 pelo espelho do servidor de licenças (ADR-0061)', () => {
    const espelho = 'https://licencas.ezproof.com.br/educarvalhoo/policy-soc2';
    const original = 'https://github.com/educarvalhoo/policy-soc2';
    const assinatura = {
      identity: `${original}/.github/workflows/release-assinada.yml@refs/tags/v0.1.0`,
      issuer: 'https://token.actions.githubusercontent.com',
    };
    const manifestoDoEspelho = (extra: Record<string, unknown> = {}) =>
      JSON.stringify({
        manifestVersion: 0,
        name: 'educarvalhoo/policy-soc2',
        version: '0.1.0',
        description: 'Regras SOC 2',
        license: 'MIT',
        repository: original,
        components: [{ id: 'soc2', type: 'instruction', file: 'instrucoes/s.md' }],
        ...extra,
      });
    const projeto = (
      arquivos: Record<string, string>,
      verificador: { verificar: () => Promise<{ ok: true } | { ok: false; reason: string }> } | null,
    ): Contexto => ({
      ...contexto(),
      git: gitEmMemoria({
        ...repos,
        [espelho]: { tags: { 'v0.1.0': SHA }, commits: { [SHA]: { 'instrucoes/s.md': 's', ...arquivos } } },
      }),
      ...(verificador ? { verificador } : {}),
    });
    const aprovado = { verificar: async () => ({ ok: true as const }) };

    it('com assinatura conferida contra o repositório original: instala, declara o host e conta como oficial', async () => {
      const c = projeto(
        {
          'harness-package.json': manifestoDoEspelho({ signature: assinatura }),
          'harness-package.sigstore.json': '{}',
        },
        aprovado,
      );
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
      expect(cfg.ok && nomesOficiais(cfg.valor)).toContain('educarvalhoo/policy-soc2');
    });

    it('espelho que serve o pacote SEM assinatura é recusado, mesmo sem minTrust', async () => {
      const c = projeto({ 'harness-package.json': manifestoDoEspelho() }, aprovado);
      const r = await configurarProjeto(c, { with: ['policy-soc2'], acceptPermissions: false, dryRun: false });
      expect(r.code).toBe(1);
      expect(r.erros.join('\n')).toContain('precisa de assinatura conferida contra o repositório original');
    });

    it('assinatura declarada mas sem o arquivo do bundle, ou recusada pelo verificador, é recusada', async () => {
      const semBundle = projeto({ 'harness-package.json': manifestoDoEspelho({ signature: assinatura }) }, aprovado);
      expect(
        (await configurarProjeto(semBundle, { with: ['policy-soc2'], acceptPermissions: false, dryRun: false })).code,
      ).toBe(1);
      const recusada = projeto(
        {
          'harness-package.json': manifestoDoEspelho({ signature: assinatura }),
          'harness-package.sigstore.json': '{}',
        },
        { verificar: async () => ({ ok: false as const, reason: 'identidade diferente' }) },
      );
      const r = await configurarProjeto(recusada, { with: ['policy-soc2'], acceptPermissions: false, dryRun: false });
      expect(r.code).toBe(1);
      expect(r.erros.join('\n')).toContain('assinatura recusada');
    });

    it('assinatura de OUTRO repositório é recusada (o espelho não vira assinante)', async () => {
      const outra = {
        ...assinatura,
        identity: 'https://github.com/invasor/policy-soc2/.github/workflows/release-assinada.yml@refs/tags/v0.1.0',
      };
      const c = projeto(
        { 'harness-package.json': manifestoDoEspelho({ signature: outra }), 'harness-package.sigstore.json': '{}' },
        aprovado,
      );
      expect(
        (await configurarProjeto(c, { with: ['policy-soc2'], acceptPermissions: false, dryRun: false })).code,
      ).toBe(1);
    });

    it('quem instalou pela URL antiga do GitHub recebe o passo de migração e nada é gravado', async () => {
      const c = projeto(
        {
          'harness-package.json': manifestoDoEspelho({ signature: assinatura }),
          'harness-package.sigstore.json': '{}',
        },
        aprovado,
      );
      await init(c, { dryRun: false });
      const cfg = validarConfiguracao(await c.arquivos.read('.harness/config.json'));
      expect(cfg.ok).toBe(true);
      if (!cfg.ok) return;
      await c.arquivos.gravar(
        '.harness/config.json',
        serializarConfiguracao({
          ...cfg.valor,
          packages: [
            ...cfg.valor.packages,
            {
              name: 'educarvalhoo/policy-soc2',
              login: 'educarvalhoo',
              package: 'policy-soc2',
              source: { type: 'github', url: original, login: 'educarvalhoo' },
              version: '>=0.1.0 <1.0.0',
            },
          ],
        }),
      );
      const antes = await c.arquivos.read('.harness/config.json');
      const r = await configurarProjeto(c, { with: ['policy-soc2'], acceptPermissions: false, dryRun: false });
      expect(r.code).toBe(1);
      expect(r.erros.join('\n')).toContain('ezproof remove educarvalhoo/policy-soc2');
      expect(await c.arquivos.read('.harness/config.json')).toBe(antes);
    });

    it('host do espelho já declarado de outro jeito (GHES) é recusado', async () => {
      const c = projeto(
        {
          'harness-package.json': manifestoDoEspelho({ signature: assinatura }),
          'harness-package.sigstore.json': '{}',
        },
        aprovado,
      );
      await init(c, { dryRun: false });
      const cfg = validarConfiguracao(await c.arquivos.read('.harness/config.json'));
      if (!cfg.ok) throw new Error('config inválida');
      await c.arquivos.gravar(
        '.harness/config.json',
        serializarConfiguracao({ ...cfg.valor, trustedHosts: [{ host: 'licencas.ezproof.com.br', kind: 'ghes' }] }),
      );
      const r = await configurarProjeto(c, { with: ['policy-soc2'], acceptPermissions: false, dryRun: false });
      expect(r.code).toBe(1);
      expect(r.erros.join('\n')).toContain('de outro jeito');
    });
  });
  describe.each(['policy-lgpd', 'policy-bacen'])('setup --with %s: só existe no espelho (ADR-0072)', (nome) => {
    const espelho = `https://licencas.ezproof.com.br/educarvalhoo/${nome}`;
    const identidade = (dono: string) =>
      `https://github.com/${dono}/${nome}/.github/workflows/release-assinada.yml@refs/tags/v0.1.0`;
    const projeto = (dono: string | undefined): Contexto => ({
      ...contexto(),
      git: gitEmMemoria({
        ...repos,
        [espelho]: {
          tags: { 'v0.1.0': SHA },
          commits: {
            [SHA]: {
              'instrucoes/s.md': 's',
              'harness-package.sigstore.json': '{}',
              'harness-package.json': JSON.stringify({
                manifestVersion: 0,
                name: `educarvalhoo/${nome}`,
                version: '0.1.0',
                description: 'Regras de norma',
                license: 'MIT',
                repository: `https://github.com/educarvalhoo/${nome}`,
                components: [{ id: 'norma', type: 'instruction', file: 'instrucoes/s.md' }],
                ...(dono === undefined
                  ? {}
                  : {
                      signature: { identity: identidade(dono), issuer: 'https://token.actions.githubusercontent.com' },
                    }),
              }),
            },
          },
        },
      }),
      verificador: { verificar: async () => ({ ok: true as const }) },
    });
    const instalar = (c: Contexto) => configurarProjeto(c, { with: [nome], acceptPermissions: false, dryRun: false });

    it('assinado pelo repositório original: instala e conta como oficial', async () => {
      const c = projeto('educarvalhoo');
      const r = await instalar(c);
      expect(r.code, r.erros.join('\n')).toBe(0);
      const cfg = validarConfiguracao(await c.arquivos.read('.harness/config.json'));
      expect(cfg.ok && nomesOficiais(cfg.valor)).toContain(`educarvalhoo/${nome}`);
    });

    it('sem assinatura é recusado', async () => {
      const r = await instalar(projeto(undefined));
      expect(r.code).toBe(1);
      expect(r.erros.join('\n')).toContain('precisa de assinatura conferida contra o repositório original');
    });

    it('assinado por outro repositório é recusado', async () => {
      expect((await instalar(projeto('invasor'))).code).toBe(1);
    });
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
