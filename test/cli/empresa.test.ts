import { describe, expect, it } from 'vitest';
import { lerArgumentos } from '../../src/cli/args.js';
import { tokenParaOServidor } from '../../src/cli/empresa.js';
import { type Dependencias, main } from '../../src/cli/main.js';
import {
  type Contexto,
  incluirNoHub,
  iniciarHub,
  init,
  registrarEtapa,
  type SistemaDeArquivos,
  verificarHub,
} from '../../src/core/index.js';
import { autenticadorFalso } from '../helpers/autenticador.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';
import { LICENCA_LIBERADA } from '../helpers/licenca.js';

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
      licenca: LICENCA_LIBERADA,
      ...extra,
    },
  );
  return { c, out: out.join(''), err: err.join('') };
}

async function projeto(ator: Contexto['tipoDeAtor'] = 'human'): Promise<Contexto> {
  const c: Contexto = {
    arquivos: arquivosEmMemoria(),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa('ana@empresa.com'),
    harness: '0.0.0',
    tipoDeAtor: ator,
  };
  await init(c, { dryRun: false });
  return c;
}

async function ateG3(c: Contexto) {
  for (const [step, result] of [
    ['E1', 'executed'],
    ['E2', 'executed'],
    ['G0', 'verified'],
    ['G1', 'verified'],
    ['E3', 'executed'],
    ['G2', 'verified'],
    ['E4', 'verified'],
    ['E5', 'executed'],
  ] as const) {
    const r = await registrarEtapa(c, { item: 'x', step, result, agent: 'a' });
    if (r.code !== 0) throw new Error(`${step}: ${r.erros.join('\n')}`);
  }
}

describe('CLI: recursos para empresas', () => {
  it('lê as opções novas e recusa onde não se aplicam', () => {
    expect(lerArgumentos(['workflow', 'step', 'x', 'G1', 'verified', '--agent', 'human', '--with-key'])).toMatchObject({
      withKey: true,
    });
    expect(lerArgumentos(['approver', 'enroll', '--id', 'k', '--owner', 'a@b.com'])).toMatchObject({
      id: 'k',
      owner: 'a@b.com',
    });
    expect(
      lerArgumentos([
        'hub',
        'serve',
        '--config',
        's.json',
        '--port',
        '9000',
        '--bind',
        '0.0.0.0',
        '--tls-cert',
        'c',
        '--tls-key',
        'k',
      ]),
    ).toMatchObject({ config: 's.json', port: 9000, bind: '0.0.0.0', tlsCert: 'c', tlsKey: 'k' });
    expect(lerArgumentos(['login', '--issuer', 'https://x', '--client-id', 'c'])).toMatchObject({
      issuer: 'https://x',
      clientId: 'c',
    });
    expect(lerArgumentos(['hub', 'token', 'ana', '--role', 'ship,view'])).toMatchObject({ role: 'ship,view' });
    expect(typeof lerArgumentos(['hub', 'serve', '--port', '70000'])).toBe('string');
    expect(typeof lerArgumentos(['list', '--with-key'])).toBe('string');
    expect(typeof lerArgumentos(['login', '--dry-run'])).toBe('string');
  });

  it('approver enroll, list, workflow step --with-key e audit approvals', async () => {
    const c = await projeto();
    const aut = autenticadorFalso();
    const comChave: Partial<Dependencias> = {
      pedirChave: async (p) => (p.tipo === 'cadastrar' ? aut.cadastrar(p.challenge) : aut.assinar(p.challenge)),
    };
    const cad = await executar(['approver', 'enroll', '--id', 'ana-key', '--owner', 'ana@empresa.com'], c, comChave);
    expect(cad.c, cad.err).toBe(0);
    expect((await executar(['approver', 'list'], c)).out).toContain('ana-key: ana@empresa.com (ES256');
    expect((await executar(['approver', 'x'], c)).err).toContain('uso: ez-ai approver');
    for (const [step, result] of [
      ['E1', 'executed'],
      ['E2', 'executed'],
      ['G0', 'verified'],
    ] as const)
      await registrarEtapa(c, { item: 'x', step, result, agent: 'a' });
    const g1 = await executar(
      ['workflow', 'step', 'x', 'G1', 'verified', '--agent', 'human', '--with-key'],
      c,
      comChave,
    );
    expect(g1.c, g1.err).toBe(0);
    expect(g1.out).toContain('assinado com a chave "ana-key"');
    const ap = await executar(['audit', 'approvals'], c);
    expect(ap.c).toBe(0);
    expect(ap.out).toContain('via webauthn: assinatura confere');
    expect(
      (await executar(['workflow', 'step', 'x', 'E3', 'executed', '--agent', 'a', '--with-key'], c, comChave)).err,
    ).toContain('só para G1 e G3');
    const semNavegador = await executar(['approver', 'enroll', '--id', 'k2', '--owner', 'b@b.com'], c, {
      pedirChave: null,
    });
    expect(semNavegador.err).toContain('navegador');
  });

  it('audit ship pelo .harness/audit-hub.json e envio automático depois do G3', async () => {
    const c = await projeto();
    const hub: SistemaDeArquivos = arquivosEmMemoria();
    const h = { arquivos: hub, relogio: relogioFixo(), harness: '0.0.0' };
    await iniciarHub(h, 'empresa', false);
    await incluirNoHub(h, 'api', undefined, false);
    await c.arquivos.gravar(
      '.harness/audit-hub.json',
      JSON.stringify({
        auditHubVersion: 0,
        repo: 'api',
        auto: 'after-gate',
        destination: { kind: 'server', url: 'https://hub.empresa.com' },
      }),
    );
    const destinos: string[] = [];
    const deps: Partial<Dependencias> = {
      abrirHubRemoto: async (d) => {
        destinos.push(d.destination.kind);
        return hub;
      },
    };
    await ateG3(c);
    const g3 = await executar(['workflow', 'step', 'x', 'G3', 'verified', '--agent', 'human'], c, {
      ...deps,
      perguntarNoTerminal: async () => 'x',
    });
    expect(g3.c, g3.err).toBe(0);
    expect(g3.out).toContain('envio automático ao hub');
    expect(destinos).toEqual(['server']);
    expect((await verificarHub(h)).code).toBe(0);
    const ship = await executar(['audit', 'ship'], c, deps);
    expect(ship.c, ship.err).toBe(0);
    expect(ship.out).toContain('Nada novo');
    // Destino quebrado: o G3 já gravado não é desfeito; só avisa.
    const falho: Partial<Dependencias> = {
      abrirHubRemoto: async () => {
        throw new Error('rede fora');
      },
    };
    const c2 = await projeto();
    await c2.arquivos.gravar('.harness/audit-hub.json', await c.arquivos.read('.harness/audit-hub.json'));
    await ateG3(c2);
    const r2 = await executar(['workflow', 'step', 'x', 'G3', 'verified', '--agent', 'human'], c2, {
      ...falho,
      perguntarNoTerminal: async () => 'x',
    });
    expect(r2.c).toBe(0);
    expect(r2.err).toContain('o envio automático ao hub falhou (rede fora)');
    await c2.arquivos.gravar('.harness/audit-hub.json', '{"auditHubVersion":0}');
    expect((await executar(['audit', 'ship'], c2)).err).toContain('.harness/audit-hub.json');
    const c3 = await projeto();
    expect((await executar(['audit', 'ship'], c3)).err).toContain('--hub <clone-do-hub> --repo <nome>');
    expect((await executar(['audit', 'ship', '--hub', 'x'], c3)).err).toContain('--hub precisa de --repo');
  });

  it('hub token e hub dashboard pela CLI; login sem provedor explica o que falta', async () => {
    const hub = arquivosEmMemoria();
    const h = { arquivos: hub, relogio: relogioFixo(), harness: '0.0.0' };
    await iniciarHub(h, 'empresa', false);
    const deps: Partial<Dependencias> = { criarArquivosDe: async () => hub };
    const c = await projeto();
    const tok = await executar(['hub', 'token', 'ana', '--role', 'ship'], c, deps);
    expect(tok.c).toBe(0);
    expect(tok.out).toContain('"roles":["ship"]');
    const painel = await executar(['hub', 'dashboard', '--output', 'p.html'], c, deps);
    expect(painel.c, painel.err).toBe(0);
    expect(await hub.read('p.html')).toContain('Painel de governança de IA');
    expect((await executar(['hub', 'serve'], c, deps)).err).toContain('--config');
    expect((await executar(['login'], c)).err).toContain('--issuer');
  });

  it('token para o servidor: variável de ambiente, ou login ainda válido', async () => {
    const cfg = {
      auditHubVersion: 0 as const,
      repo: 'api',
      auto: 'off' as const,
      destination: { kind: 'server' as const, url: 'https://hub' },
    };
    expect(await tokenParaOServidor(cfg, { EZ_AI_HUB_TOKEN: 'abc' })).toBe('abc');
    await expect(tokenParaOServidor(cfg, {})).rejects.toThrow(/EZ_AI_HUB_TOKEN/);
    await expect(
      tokenParaOServidor({ ...cfg, oidc: { issuer: 'https://login.nao-existe.example', clientId: 'x' } }, {}),
    ).rejects.toThrow(/ez-ai login/);
  });
});
