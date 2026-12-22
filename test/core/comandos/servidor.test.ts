import { describe, expect, it } from 'vitest';
import {
  type Contexto,
  type DadosDoPr,
  type LeitorDaBase,
  type ProvedorDoPr,
  validarNoServidor,
} from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const HEAD = 'a'.repeat(40);

const config = (aprovadores: string[], origens: string[] = []) =>
  JSON.stringify({
    configVersion: 0,
    environments: ['claude-code'],
    allowedSources: origens,
    packages: {},
    approvers: aprovadores,
  });
const LOCK = JSON.stringify({ lockfileVersion: 0, packages: {} });
const POLICY = (regras: unknown[]) => JSON.stringify({ policyVersion: 0, rules: regras });
const REGRA = { id: 'sem-pip', effect: 'deny', category: 'execute', patterns: ['pip'], reason: 'sem pip' };

function ctx(inicial: Record<string, string>): Contexto {
  return {
    arquivos: arquivosEmMemoria(inicial),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'ci',
  };
}

const base = (arquivos: Record<string, string>): LeitorDaBase => ({ read: async (c) => arquivos[c] });
const provedor = (pr?: DadosDoPr, checks: { name: string; conclusao: string | null }[] = []): ProvedorDoPr => ({
  data: async () => pr,
  checkRuns: async () => checks.map((c) => ({ ...c, sha: HEAD })),
});
const PR = (reviews: DadosDoPr['reviews']): DadosDoPr => ({
  shaDaHead: HEAD,
  autor: 'agent',
  reviews,
  protecaoDaBase: { ultimoPushPrecisaDeAprovacao: true, descartaAprovacoesAntigas: true },
});
const OPCOES = { requireEvidence: false, checksExigidos: [] as string[] };

describe('validate --server', () => {
  it('sem mudança em relação à base passa', async () => {
    const arquivos = { '.harness/config.json': config(['dona']), '.harness/lock.json': LOCK };
    const r = await validarNoServidor(ctx(arquivos), { ...OPCOES, base: base(arquivos), pr: provedor(PR([])) });
    expect(r.erros).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.output.join('\n')).not.toContain('o CI não recalcula');
  });

  it('agente apaga a policy do projeto na própria branch: falha sem review do aprovador da base', async () => {
    const head = { '.harness/config.json': config(['dona']), '.harness/lock.json': LOCK };
    const antes = { ...head, '.harness/policy.json': POLICY([REGRA]) };
    const r = await validarNoServidor(ctx(head), { ...OPCOES, base: base(antes), pr: provedor(PR([])) });
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('faltam aprovadores');
    const ok = await validarNoServidor(ctx(head), {
      ...OPCOES,
      base: base(antes),
      pr: provedor(PR([{ login: 'dona', estado: 'APPROVED', commit: HEAD }])),
    });
    expect(ok.code).toBe(0);
  });

  it('o agente não vira aprovador editando `aprovadores` na head: vale a lista da base', async () => {
    const head = { '.harness/config.json': config(['dona', 'agent']), '.harness/lock.json': LOCK };
    const antes = { '.harness/config.json': config(['dona']), '.harness/lock.json': LOCK };
    const r = await validarNoServidor(ctx(head), {
      ...OPCOES,
      base: base(antes),
      pr: provedor(PR([{ login: 'agent', estado: 'APPROVED', commit: HEAD }])),
    });
    expect(r.code).toBe(1);
  });

  it('origem permitida acrescentada exige review', async () => {
    const head = { '.harness/config.json': config(['dona'], ['https://github.com/x/y']), '.harness/lock.json': LOCK };
    const antes = { '.harness/config.json': config(['dona']), '.harness/lock.json': LOCK };
    const r = await validarNoServidor(ctx(head), { ...OPCOES, base: base(antes), pr: provedor(PR([])) });
    expect(r.erros.join('\n')).toContain('faltam aprovadores');
  });

  it('mudar .harness/mcp-policy.json exige review de aprovador (M1)', async () => {
    const antes = { '.harness/config.json': config(['dona']), '.harness/lock.json': LOCK };
    const head = { ...antes, '.harness/mcp-policy.json': '{}' };
    const r = await validarNoServidor(ctx(head), { ...OPCOES, base: base(antes), pr: provedor(PR([])) });
    expect(r.erros.join('\n')).toContain('faltam aprovadores');
    expect(r.output.join('\n')).toContain(
      'arquivo de enforcement alterado em relação à base: .harness/mcp-policy.json',
    );
  });

  it('workflow.json: afrouxar exige review com o motivo; endurecer ou equivalente passa (ADR-0050)', async () => {
    const antes = {
      '.harness/config.json': config(['dona']),
      '.harness/lock.json': LOCK,
      '.harness/workflow.json': JSON.stringify({
        spec: { minScore: { light: 85, medium: 85, complex: 85 }, required: true },
      }),
    };
    const afrouxado = { ...antes, '.harness/workflow.json': JSON.stringify({ disabledSteps: ['E2'] }) };
    const r = await validarNoServidor(ctx(afrouxado), { ...OPCOES, base: base(antes), pr: provedor(PR([])) });
    expect(r.erros.join('\n')).toContain('faltam aprovadores');
    const texto = [...r.output, ...r.erros].join('\n');
    expect(texto).toContain('etapa E2 desligada');
    expect(texto).toContain('spec.required deixou de ser obrigatório');
    const endurecido = {
      ...antes,
      '.harness/workflow.json': JSON.stringify({
        cycleLimit: { documentation: 1, code: 1 },
        spec: { minScore: { light: 90, medium: 90, complex: 90 }, required: true },
      }),
    };
    const ok = await validarNoServidor(ctx(endurecido), { ...OPCOES, base: base(antes), pr: provedor(PR([])) });
    expect(ok.erros.join('\n')).not.toContain('faltam aprovadores');
    expect(ok.output.join('\n')).toContain('mudou sem afrouxar');
    const ilegivel = { ...antes, '.harness/workflow.json': '{' };
    const fechado = await validarNoServidor(ctx(ilegivel), { ...OPCOES, base: base(antes), pr: provedor(PR([])) });
    expect(fechado.code).toBe(1);
  });

  it('raiz de confiança e host acrescentados exigem review (ADR-0050)', async () => {
    const comRaiz = JSON.stringify({
      ...JSON.parse(config(['dona'])),
      trustedHosts: [{ host: 'ghe.acme.com', kind: 'ghes' }],
      trustRoots: [{ name: 'acme', kind: 'key', file: '.harness/trust/a.pub', owners: ['https://github.com/acme'] }],
    });
    const antes = { '.harness/config.json': config(['dona']), '.harness/lock.json': LOCK };
    const head = { ...antes, '.harness/config.json': comRaiz, '.harness/trust/a.pub': 'PEM' };
    const r = await validarNoServidor(ctx(head), { ...OPCOES, base: base(antes), pr: provedor(PR([])) });
    const texto = [...r.output, ...r.erros].join('\n');
    expect(texto).toContain('host confiável acrescentado ou alterado: ghe.acme.com');
    expect(texto).toContain('raiz de confiança acrescentada ou alterada: acme');
  });

  it('base ilegível falha fechado', async () => {
    const head = { '.harness/config.json': config(['dona']), '.harness/lock.json': LOCK };
    const r = await validarNoServidor(ctx(head), {
      ...OPCOES,
      base: base({ ...head, '.harness/config.json': '{' }),
      pr: provedor(PR([])),
    });
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('base');
  });

  it('--require-evidence confere os checks do CI no SHA da head, não o log local', async () => {
    const arquivos = { '.harness/config.json': config(['dona']), '.harness/lock.json': LOCK };
    const opcoes = { base: base(arquivos), requireEvidence: true, checksExigidos: ['quality'] };
    const verde = await validarNoServidor(ctx(arquivos), {
      ...opcoes,
      pr: provedor(PR([]), [{ name: 'quality', conclusao: 'success' }]),
    });
    expect(verde.code).toBe(0);
    const vermelho = await validarNoServidor(ctx(arquivos), {
      ...opcoes,
      pr: provedor(PR([]), [{ name: 'quality', conclusao: 'failure' }]),
    });
    expect(vermelho.code).toBe(1);
    const semPr = await validarNoServidor(ctx(arquivos), { ...opcoes, pr: provedor(undefined) });
    expect(semPr.erros.join('\n')).toContain('sem PR');
  });
});
