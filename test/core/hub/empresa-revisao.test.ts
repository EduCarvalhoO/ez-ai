// Achados da revisão de segurança da Sprint 33: chave forjada no projeto é pega pelo hub, corrente tem dono no servidor.
import { describe, expect, it } from 'vitest';
import {
  aprovarComChave,
  atenderNoHub,
  cadastrarChave,
  type Contexto,
  type ContextoDoHub,
  conferirAprovacoes,
  enviarAoHub,
  incluirNoHub,
  iniciarHub,
  init,
  painelDoHub,
  registrarEtapa,
  verificarHub,
} from '../../../src/core/index.js';
import { criarHubNoServidor } from '../../../src/plataforma/hub-remoto.js';
import { autenticadorFalso } from '../../helpers/autenticador.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const ANA = { method: 'token' as const, subject: 'ana', roles: ['ship' as const] };
const BOB = { method: 'token' as const, subject: 'bob', roles: ['ship' as const] };

async function hub(): Promise<ContextoDoHub> {
  const h: ContextoDoHub = { arquivos: arquivosEmMemoria(), relogio: relogioFixo(), harness: '0.0.0' };
  await iniciarHub(h, 'empresa', false);
  await incluirNoHub(h, 'api', undefined, false);
  return h;
}

/** Projeto com um G1 assinado pela chave `aut` (cadastrada só no projeto, como faria um agente). */
async function projetoComG1(aut = autenticadorFalso(), quem = 'ana@empresa.com'): Promise<Contexto> {
  const c: Contexto = {
    arquivos: arquivosEmMemoria(),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(quem),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  };
  await init(c, { dryRun: false });
  await cadastrarChave(c, { id: 'ana-key', owner: 'ana@empresa.com', dryRun: false }, async (p) =>
    aut.cadastrar(p.challenge),
  );
  for (const [step, result] of [
    ['E1', 'executed'],
    ['E2', 'executed'],
    ['G0', 'verified'],
  ] as const)
    await registrarEtapa({ ...c, tipoDeAtor: 'agent' }, { item: 'x', step, result, agent: 'a' });
  const r = await aprovarComChave(c, { item: 'x', step: 'G1', result: 'verified', agent: 'human' }, async (p) =>
    aut.assinar(p.challenge),
  );
  expect(r.code, r.erros.join('\n')).toBe(0);
  return c;
}

function cliente(h: ContextoDoHub, quem: typeof ANA) {
  return criarHubNoServidor({
    url: 'https://hub.empresa.com',
    token: 'qualquer-token',
    buscar: async (url, init) => {
      const u = new URL(url);
      const r = await atenderNoHub(
        h,
        {
          method: init.method ?? 'GET',
          rota: u.pathname,
          parametros: u.searchParams,
          ...(typeof init.body === 'string' ? { corpo: init.body } : {}),
        },
        quem,
      );
      return new Response(r.corpo, { status: r.status });
    },
  });
}

describe('revisão de segurança da Sprint 33', () => {
  it('chave forjada no projeto: o hub com as chaves aprovadas acusa, o painel marca e o servidor recusa', async () => {
    const real = autenticadorFalso('ec', 'real');
    const forjada = autenticadorFalso('ec', 'forjada');
    const chavesDoHub = await (async () => {
      const c = await projetoComG1(real);
      return c.arquivos.read('.harness/approver-keys.json');
    })();
    // Hub em Git com as chaves aprovadas: o pacote com a chave real confere; o da forjada, não.
    const h = await hub();
    await h.arquivos.gravar('approver-keys.json', chavesDoHub);
    await enviarAoHub(await projetoComG1(real), h.arquivos, { repo: 'api', dryRun: false });
    expect((await verificarHub(h)).code).toBe(0);
    const forjado = await projetoComG1(forjada, 'agente@empresa.com');
    // O próprio projeto acha que confere (o arquivo local foi trocado), mas com --keys do hub não confere.
    expect((await conferirAprovacoes(forjado)).code).toBe(0);
    expect((await conferirAprovacoes(forjado, chavesDoHub)).code).toBe(1);
    await enviarAoHub(forjado, h.arquivos, { repo: 'api', dryRun: false });
    const v = await verificarHub(h);
    expect(v.code).toBe(1);
    expect(v.erros.join('\n')).toContain('não confere com approver-keys.json do hub');
    await painelDoHub(h, { dryRun: false, output: 'p.html' });
    const html = await h.arquivos.read('p.html');
    expect(html).toContain('NÃO CONFERE');
    expect(html).toContain('>confere<');
    // Servidor com as mesmas chaves: recusa o pacote forjado antes de aceitar.
    const s = await hub();
    await s.arquivos.gravar('approver-keys.json', chavesDoHub);
    await expect(
      enviarAoHub(await projetoComG1(forjada, 'agente@empresa.com'), cliente(s, ANA), { repo: 'api', dryRun: false }),
    ).rejects.toThrow(/422.*não confere com as chaves do hub/);
  });

  it('hub sem chaves confiáveis falha fechado; --keys de fora do hub vale no lugar', async () => {
    const real = autenticadorFalso('ec', 'real');
    const h = await hub();
    const c = await projetoComG1(real);
    await enviarAoHub(c, h.arquivos, { repo: 'api', dryRun: false });
    const v = await verificarHub(h);
    expect(v.code).toBe(1);
    expect(v.erros.join('\n')).toContain('sem chaves confiáveis');
    const chaves = await c.arquivos.read('.harness/approver-keys.json');
    expect((await verificarHub({ ...h, chavesConfiaveis: chaves })).code).toBe(0);
    // O --keys vence o arquivo do hub: um approver-keys.json plantado no hub não salva a chave forjada.
    const forjada = autenticadorFalso('ec', 'forjada');
    const f = await projetoComG1(forjada, 'agente@empresa.com');
    await h.arquivos.gravar('approver-keys.json', await f.arquivos.read('.harness/approver-keys.json'));
    await enviarAoHub(f, h.arquivos, { repo: 'api', dryRun: false });
    expect((await verificarHub({ ...h, chavesConfiaveis: chaves })).code).toBe(1);
    expect((await verificarHub({ ...h, chavesConfiaveis: '{}' })).erros.join('\n')).toContain('--keys é inválido');
  });

  it('servidor: corrente que veio do Git (com pacote e sem recibo) não é tomada por ninguém', async () => {
    const s = await hub();
    await enviarAoHub(await projetoComG1(), s.arquivos, { repo: 'api', dryRun: false });
    const manifesto = (await s.arquivos.listar('repos')).find((x) => x.endsWith('manifest.json')) as string;
    const r = await atenderNoHub(
      s,
      { method: 'GET', rota: '/v1/fs/read', parametros: new URLSearchParams({ path: manifesto }) },
      BOB,
    );
    expect(r.status).toBe(403);
  });

  it('servidor: a corrente é de quem enviou primeiro; outra pessoa não lê, não lista, não continua', async () => {
    const s = await hub();
    const c = await projetoComG1();
    expect((await enviarAoHub(c, cliente(s, ANA), { repo: 'api', dryRun: false })).code).toBe(0);
    const manifesto = (await s.arquivos.listar('repos')).find((x) => x.endsWith('manifest.json')) as string;
    const pasta = manifesto.split('/').slice(0, 3).join('/');
    const p = (method: string, rota: string, q: Record<string, string>, corpo?: string) => ({
      method,
      rota,
      parametros: new URLSearchParams(q),
      ...(corpo !== undefined ? { corpo } : {}),
    });
    expect((await atenderNoHub(s, p('GET', '/v1/fs/read', { path: manifesto }), BOB)).status).toBe(403);
    expect((await atenderNoHub(s, p('GET', '/v1/fs/list', { dir: pasta }), BOB)).status).toBe(403);
    expect((await atenderNoHub(s, p('GET', '/v1/fs/list', { dir: 'repos/api' }), BOB)).status).toBe(400);
    const proximo = `${pasta}/99999999-99999999/events.jsonl`;
    expect((await atenderNoHub(s, p('PUT', '/v1/fs/create', { path: proximo }, 'x'), BOB)).status).toBe(403);
    expect((await atenderNoHub(s, p('GET', '/v1/fs/read', { path: manifesto }), ANA)).status).toBe(200);
    expect((await atenderNoHub(s, p('GET', '/v1/fs/list', { dir: pasta }), ANA)).status).toBe(200);
  });
});
