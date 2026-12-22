import { describe, expect, it } from 'vitest';
import {
  type Contexto,
  lerAuditoria,
  registrarEtapaPelaCli,
  responderMcp,
  servirMcp,
} from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const novo = (): Contexto => ({
  arquivos: arquivosEmMemoria({}),
  git: gitEmMemoria({}),
  relogio: relogioFixo(),
  identity: identidadeFixa(),
  harness: '0.0.0',
  tipoDeAtor: 'agent',
});
type Resp = { result?: { content: { text: string }[]; isError?: boolean } };
type Sessao = NonNullable<Parameters<typeof responderMcp>[3]>;
const chamar = (c: Contexto, name: string, args: object, sessao?: Sessao) =>
  responderMcp(
    c,
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    'ezproof',
    sessao,
  ) as Promise<Resp>;

async function ateG1(c: Contexto, item = 'x') {
  for (const [step, result] of [
    ['E1', 'executed'],
    ['E2', 'executed'],
    ['G0', 'verified'],
  ] as const) {
    const r = await chamar(c, 'ez_etapa', { item, step, result, agent: 'a' });
    expect(r.result?.isError, `${step}: ${r.result?.content[0]?.text}`).toBeUndefined();
  }
}
const eventosG1 = async (c: Contexto) => {
  const l = await lerAuditoria(c.arquivos);
  if (!l.ok) throw new Error(l.mensagem);
  return l.eventos.filter((e) => (e.data as { step?: string }).step === 'G1');
};

describe('aprovação de G1 e G3 por clique (ADR-0045)', () => {
  it('grava G1 como pessoa, com o canal, só quando a pessoa aceita e marca aprovar', async () => {
    const c = novo();
    await ateG1(c);
    const pedidos: string[] = [];
    const r = await chamar(
      c,
      'ez_aprovar',
      { item: 'x', step: 'G1' },
      {
        elicitation: true,
        perguntar: async (p) => {
          pedidos.push(p.message);
          return { action: 'accept', content: { approve: true } };
        },
      },
    );
    expect(r.result?.isError).toBeUndefined();
    expect(pedidos[0]).toContain('Aprovar G1 do item "x"');
    const [e] = await eventosG1(c);
    expect(e?.actor.type).toBe('human');
    expect((e?.data as { channel?: string } | undefined)?.channel).toBe('mcp-elicitation');
  });

  it.each([
    ['decline', { approve: true }],
    ['cancel', undefined],
    ['accept', { approve: false }],
    ['accept', { approve: 'true' }],
    ['accept', undefined],
  ])('não grava com ação %s e conteúdo %j', async (action, content) => {
    const c = novo();
    await ateG1(c);
    const r = await chamar(
      c,
      'ez_aprovar',
      { item: 'x', step: 'G1' },
      {
        elicitation: true,
        perguntar: async () => ({ action, content }),
      },
    );
    expect(r.result?.isError).toBe(true);
    expect(await eventosG1(c)).toHaveLength(0);
  });

  it('sem suporte a elicitation recusa e manda pedir à pessoa, sem entregar o comando ao agente (A2)', async () => {
    const c = novo();
    await ateG1(c);
    const r = await chamar(c, 'ez_aprovar', { item: 'x', step: 'G1' }, { elicitation: false });
    expect(r.result?.isError).toBe(true);
    expect(r.result?.content[0]?.text).toContain('Peça à pessoa responsável');
    expect(r.result?.content[0]?.text).not.toContain('ezproof workflow step');
    expect(await eventosG1(c)).toHaveLength(0);
  });

  it('recusa etapa que não é G1/G3, G1 fora da ordem e erro ou tempo esgotado ao perguntar', async () => {
    const c = novo();
    const s: Sessao = { elicitation: true, perguntar: async () => ({ action: 'accept', content: { approve: true } }) };
    expect((await chamar(c, 'ez_aprovar', { item: 'x', step: 'E1' }, s)).result?.isError).toBe(true);
    expect((await chamar(c, 'ez_aprovar', { item: 'x', step: 'G1' }, s)).result?.isError).toBe(true);
    await ateG1(c);
    const falho: Sessao = {
      elicitation: true,
      perguntar: async () => {
        throw new Error('sem resposta a tempo');
      },
    };
    expect((await chamar(c, 'ez_aprovar', { item: 'x', step: 'G1' }, falho)).result?.isError).toBe(true);
    expect(await eventosG1(c)).toHaveLength(0);
  });

  it('não grava se o log mudou enquanto a pessoa decidia', async () => {
    const c = novo();
    await ateG1(c);
    const r = await chamar(
      c,
      'ez_aprovar',
      { item: 'x', step: 'G1' },
      {
        elicitation: true,
        perguntar: async () => {
          await chamar(c, 'ez_etapa', { item: 'y', step: 'E1', result: 'executed', agent: 'a' });
          return { action: 'accept', content: { approve: true } };
        },
      },
    );
    expect(r.result?.isError).toBe(true);
    expect(r.result?.content[0]?.text).toContain('o log mudou');
    expect(await eventosG1(c)).toHaveLength(0);
  });

  it('ez_etapa continua recusando G1 e G3 do agente', async () => {
    const c = novo();
    await ateG1(c);
    const r = await chamar(c, 'ez_etapa', { item: 'x', step: 'G1', result: 'verified', agent: 'a' });
    expect(r.result?.isError).toBe(true);
    expect(await eventosG1(c)).toHaveLength(0);
  });

  it('pelo laço do servidor: pergunta ao cliente, só vale resposta ao id pedido e termina sem travar', async () => {
    const c = novo();
    await ateG1(c);
    const saidas: string[] = [];
    async function* entrada() {
      yield JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { capabilities: { elicitation: {} } },
      });
      yield JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'ez_aprovar', arguments: { item: 'x', step: 'G1' } },
      });
      // espera o pedido do servidor sair
      for (let i = 0; i < 200 && !saidas.some((s) => s.includes('elicitation/create')); i++)
        await new Promise((r) => setTimeout(r, 5));
      const pedido = JSON.parse(saidas.find((s) => s.includes('elicitation/create')) as string) as { id: string };
      yield JSON.stringify({ jsonrpc: '2.0', id: 'forjado', result: { action: 'accept', content: { approve: true } } });
      yield JSON.stringify({ jsonrpc: '2.0', id: pedido.id, result: { action: 'accept', content: { approve: true } } });
    }
    await servirMcp(c, entrada(), (l) => saidas.push(l), 'ezproof');
    expect(await eventosG1(c)).toHaveLength(1);
    expect(saidas.some((s) => s.includes('"id":2') && !s.includes('isError'))).toBe(true);
  });

  it('se a conexão termina com a pergunta aberta, nada é gravado', async () => {
    const c = novo();
    await ateG1(c);
    const saidas: string[] = [];
    async function* entrada() {
      yield JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { capabilities: { elicitation: {} } },
      });
      yield JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'ez_aprovar', arguments: { item: 'x', step: 'G1' } },
      });
      for (let i = 0; i < 200 && !saidas.some((s) => s.includes('elicitation/create')); i++)
        await new Promise((r) => setTimeout(r, 5));
    }
    await servirMcp(c, entrada(), (l) => saidas.push(l), 'ezproof');
    expect(await eventosG1(c)).toHaveLength(0);
  });
});

describe('laço do servidor: erros do cliente', () => {
  it('resposta com error do cliente não grava e a fila continua', async () => {
    const c = novo();
    await ateG1(c);
    const saidas: string[] = [];
    async function* entrada() {
      yield JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { capabilities: { elicitation: {} } },
      });
      yield JSON.stringify({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'ez_aprovar', arguments: { item: 'x', step: 'G1' } },
      });
      for (let i = 0; i < 200 && !saidas.some((s) => s.includes('elicitation/create')); i++)
        await new Promise((r) => setTimeout(r, 5));
      const p = JSON.parse(saidas.find((s) => s.includes('elicitation/create')) as string) as { id: string };
      yield JSON.stringify({ jsonrpc: '2.0', id: p.id, error: { code: -1, message: 'x' } });
      yield JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' });
    }
    await servirMcp(c, entrada(), (l) => saidas.push(l), 'ezproof');
    expect(await eventosG1(c)).toHaveLength(0);
    expect(saidas.some((s) => s.includes('"id":3'))).toBe(true);
  });

  it('a mcp-policy pode negar ez_aprovar', async () => {
    const c: Contexto = {
      ...novo(),
      arquivos: arquivosEmMemoria({
        '.harness/mcp-policy.json': JSON.stringify({
          mcpPolicyVersion: 0,
          rules: [
            {
              id: 'sem-clique',
              effect: 'deny',
              tool: 'ez_aprovar',
              param: 'item',
              patterns: ['*'],
              reason: 'desligado',
            },
          ],
        }),
      }),
    };
    const r = await chamar(
      c,
      'ez_aprovar',
      { item: 'x', step: 'G1' },
      { elicitation: true, perguntar: async () => ({ action: 'accept', content: { approve: true } }) },
    );
    expect(r.result?.isError).toBe(true);
  });
});

describe('G1 e G3 pela CLI exigem terminal e confirmação digitada (A2, ADR-0048)', () => {
  const g1 = { item: 'x', step: 'G1', result: 'verified', agent: 'human' };
  it('agente ou CI são recusados mesmo com terminal; sem terminal também', async () => {
    for (const tipoDeAtor of ['agent', 'ci'] as const) {
      const c = { ...novo(), tipoDeAtor };
      await ateG1(c);
      const r = await registrarEtapaPelaCli(c, g1, async () => 'x');
      expect(r.code).toBe(1);
      expect(r.erros.join('\n')).not.toContain('ezproof workflow step');
    }
    const p = { ...novo(), tipoDeAtor: 'human' as const };
    await ateG1(p);
    const sem = await registrarEtapaPelaCli(p, g1, undefined);
    expect(sem.erros.join('\n')).toMatch(/terminal interativo/);
    expect(await eventosG1(p)).toHaveLength(0);
  });
  it('confirmação errada não grava; certa grava como pessoa no canal cli-tty', async () => {
    const c = { ...novo(), tipoDeAtor: 'human' as const };
    await ateG1(c);
    const perguntas: string[] = [];
    expect((await registrarEtapaPelaCli(c, g1, async () => 'y')).code).toBe(1);
    expect(await eventosG1(c)).toHaveLength(0);
    const r = await registrarEtapaPelaCli(c, g1, async (p) => {
      perguntas.push(p);
      return ' x \n';
    });
    expect(r.code, r.erros.join('\n')).toBe(0);
    expect(perguntas[0]).toContain('digite o nome do item');
    const [e] = await eventosG1(c);
    expect(e?.actor.type).toBe('human');
    expect((e?.data as { channel?: string } | undefined)?.channel).toBe('cli-tty');
  });
  it('etapas comuns e G1 requested não perguntam nada', async () => {
    const c = novo();
    const nunca = async () => {
      throw new Error('não devia perguntar');
    };
    expect(
      (await registrarEtapaPelaCli(c, { item: 'y', step: 'E1', result: 'executed', agent: 'a' }, nunca)).code,
    ).toBe(0);
  });
});
