import { describe, expect, it } from 'vitest';
import { type Contexto, responderMcp } from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

function ctx(inicial: Record<string, string> = {}): Contexto {
  return {
    arquivos: arquivosEmMemoria(inicial),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  };
}
type Resp = { result?: { content: { text: string }[]; isError?: boolean; tools?: { name: string }[] } };
const chamar = (c: Contexto, name: string, args: object = {}) =>
  responderMcp(
    c,
    JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    'ezproof',
  ) as Promise<Resp>;

describe('servidor MCP do ezproof (linguagem natural na IDE)', () => {
  it('lista as ferramentas da base mais as ez_*, e o perfil padrão continua só com a base', async () => {
    const c = ctx();
    const nomes = async (perfil?: 'ezproof') =>
      ((await responderMcp(c, '{"jsonrpc":"2.0","id":2,"method":"tools/list"}', perfil)) as Resp).result?.tools?.map(
        (t) => t.name,
      );
    expect(await nomes('ezproof')).toEqual(expect.arrayContaining(['search', 'ez_status', 'ez_etapa', 'ez_ajuda']));
    expect(await nomes()).toEqual(['search', 'open', 'catalog', 'map']);
  });

  it('mostra a ajuda com o mapa de pedidos para comandos', async () => {
    const r = await chamar(ctx(), 'ez_ajuda');
    expect(r.result?.content[0]?.text).toContain('execute a tarefa X');
    expect(r.result?.isError).toBeUndefined();
  });

  it('chama o mesmo comando da CLI: o texto é o de "workflow status"', async () => {
    const r = await chamar(ctx(), 'ez_status', { item: 'x' });
    expect(r.result?.isError).toBeUndefined();
    expect(r.result?.content[0]?.text).toContain('item x: em-andamento');
  });

  it('exige os argumentos obrigatórios', async () => {
    expect((await chamar(ctx(), 'ez_status', {})).result?.isError).toBe(true);
    expect((await chamar(ctx(), 'ez_etapa', { item: 'x' })).result?.isError).toBe(true);
  });

  it('recusa G1 e G3, que são aprovação humana, antes de chegar ao motor', async () => {
    for (const step of ['G1', 'G3']) {
      const r = await chamar(ctx(), 'ez_etapa', { item: 'x', step, result: 'verified', agent: 'a' });
      expect(r.result?.isError).toBe(true);
      expect(r.result?.content[0]?.text).toContain('aprovação humana');
    }
  });

  it('não expõe comandos que gravam ou instalam', async () => {
    for (const nome of ['ez_apply', 'ez_add', 'ez_remove']) {
      const r = (await responderMcp(
        ctx(),
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nome, arguments: {} } }),
        'ezproof',
      )) as { error?: { code: number } };
      expect(r.error?.code).toBe(-32602);
    }
  });
});
