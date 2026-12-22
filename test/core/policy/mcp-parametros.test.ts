import { describe, expect, it } from 'vitest';
import {
  decidirChamadaDeMcp,
  globCasa,
  normalizarValor,
  responderMcp,
  validarPolicyDeMcp,
  type Contexto,
} from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const arq = (regras: object[]) => JSON.stringify({ mcpPolicyVersion: 0, rules: regras });
const regra = (o: object) => ({
  id: 'r1',
  effect: 'deny',
  tool: 'ez_documento',
  param: 'file',
  patterns: ['segredo/**'],
  reason: 'x',
  ...o,
});
const policy = (regras: object[]) => {
  const v = validarPolicyDeMcp(arq(regras));
  if (!v.ok) throw new Error(v.erros.join());
  return v.policy;
};

describe('policy por parâmetro de MCP', () => {
  it('glob linear com * e ?', () => {
    expect(globCasa('docs/*', 'docs/a/b.md')).toBe(true);
    expect(globCasa('a?c', 'abc')).toBe(true);
    expect(globCasa('a?c', 'ac')).toBe(false);
    expect(globCasa(`${'*'.repeat(50)}x`, 'a'.repeat(5000))).toBe(false);
  });
  it('normaliza barra invertida, ponto e ..', () => {
    expect(normalizarValor('.\\docs\\..\\segredo//a.md')).toBe('segredo/a.md');
  });
  it('arquivo é fechado: campo desconhecido, efeito "allow" e id repetido são recusados', () => {
    expect(validarPolicyDeMcp(arq([regra({ effect: 'allow' })])).ok).toBe(false);
    expect(validarPolicyDeMcp(arq([regra({ extra: 1 })])).ok).toBe(false);
    expect(validarPolicyDeMcp(arq([regra({}), regra({})])).ok).toBe(false);
    expect(validarPolicyDeMcp('{"mcpPolicyVersion":1,"rules":[]}').ok).toBe(false);
  });
  it('nega valor que casa, mesmo disfarçado por .. ou barra invertida', () => {
    const p = policy([regra({ patterns: ['segredo/*'] })]);
    expect(decidirChamadaDeMcp(p, 'ez_documento', { file: 'segredo/a.md' }).efeito).toBe('deny');
    expect(decidirChamadaDeMcp(p, 'ez_documento', { file: 'docs/../segredo/a.md' }).efeito).toBe('deny');
    expect(decidirChamadaDeMcp(p, 'ez_documento', { file: 'segredo\\a.md' }).efeito).toBe('deny');
    expect(decidirChamadaDeMcp(p, 'ez_documento', { file: 'docs/a.md' }).efeito).toBe('allow');
    expect(decidirChamadaDeMcp(p, 'ez_status', { file: 'segredo/a.md' }).efeito).toBe('allow');
  });
  it('não escapa por caixa, ponto ou espaço no fim, Unicode, valor enorme ou parâmetro omitido', () => {
    const p = policy([
      regra({ patterns: ['segredo/*'] }),
      regra({ id: 'r2', tool: 'map', param: 'folder', patterns: ['*'], matchMissing: true }),
    ]);
    for (const f of ['SEGREDO/a.md', 'segredo./a.md', 'segredo /a.md', 'Segredo\\a.md']) {
      expect(decidirChamadaDeMcp(p, 'ez_documento', { file: f }).efeito).toBe('deny');
    }
    expect(decidirChamadaDeMcp(p, 'ez_documento', { file: `docs/${'a'.repeat(5000)}` }).efeito).toBe('deny');
    expect(decidirChamadaDeMcp(p, 'map', {}).efeito).toBe('deny');
    expect(decidirChamadaDeMcp(p, 'ez_documento', {}).efeito).toBe('allow');
    expect(normalizarValor('Cafe\u0301/')).toBe('caf\u00e9');
  });
  it('exceção não salva valor que só parece estar nela', () => {
    const p = policy([regra({ patterns: ['**'], except: ['docs/*'] })]);
    expect(decidirChamadaDeMcp(p, 'ez_documento', { file: 'docs/a.md' }).efeito).toBe('allow');
    expect(decidirChamadaDeMcp(p, 'ez_documento', { file: 'docs/../src/a.ts' }).efeito).toBe('deny');
  });
  it('o efeito mais forte vence', () => {
    const p = policy([
      regra({ id: 'a', effect: 'warn', patterns: ['*'] }),
      regra({ id: 'b', effect: 'require-approval', patterns: ['*'] }),
    ]);
    expect(decidirChamadaDeMcp(p, 'ez_documento', { file: 'x' }).efeito).toBe('require-approval');
  });
});

function ctx(inicial: Record<string, string>): Contexto {
  return {
    arquivos: arquivosEmMemoria(inicial),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'agent',
  };
}
type Resp = { result?: { content: { text: string }[]; isError?: boolean } };
const chamar = (c: Contexto, name: string, args: object) =>
  responderMcp(
    c,
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    'ezproof',
  ) as Promise<Resp>;

describe('servidor MCP com policy de parâmetros', () => {
  const F = '.harness/mcp-policy.json';
  it('recusa a chamada barrada e deixa passar as outras', async () => {
    const c = ctx({ [F]: arq([regra({})]), 'docs/a.md': '# x' });
    const r = await chamar(c, 'ez_documento', { file: 'segredo/a.md' });
    expect(r.result?.isError).toBe(true);
    expect(r.result?.content[0]?.text).toMatch(/deny pela policy de MCP/);
    expect((await chamar(c, 'ez_documento', { file: 'docs/a.md' })).result?.content[0]?.text).not.toMatch(
      /policy de MCP/,
    );
  });
  it('require-approval manda a pessoa para a CLI', async () => {
    const c = ctx({ [F]: arq([regra({ effect: 'require-approval' })]) });
    expect((await chamar(c, 'ez_documento', { file: 'segredo/a' })).result?.content[0]?.text).toMatch(/CLI/);
  });
  it('warn executa e avisa no começo da resposta', async () => {
    const c = ctx({ [F]: arq([regra({ effect: 'warn' })]), 'segredo/a.md': '# x' });
    const r = await chamar(c, 'ez_documento', { file: 'segredo/a.md' });
    expect(r.result?.content[0]?.text).toMatch(/^aviso: .*warn/);
  });
  it('arquivo inválido falha fechado: nenhuma ferramenta roda', async () => {
    const c = ctx({ [F]: '{ruim' });
    const r = await chamar(c, 'ez_status', { item: 'x' });
    expect(r.result?.isError).toBe(true);
    expect(r.result?.content[0]?.text).toMatch(/falha fechada/);
  });
  it('sem arquivo não há regra', async () => {
    const r = await chamar(ctx({}), 'ez_status', { item: 'x' });
    expect(r.result?.content[0]?.text).not.toMatch(/policy de MCP/);
  });
});
