import { describe, expect, it } from 'vitest';
import {
  atenderNoHub,
  type ContextoDoHub,
  type Contexto,
  credencialPorToken,
  enviarAoHub,
  gerarTokenDoHub,
  hashDoToken,
  incluirNoHub,
  init,
  iniciarHub,
  painelDoHub,
  registrarEtapa,
  validarConfiguracaoDoServidor,
  validarDestino,
  verificarHub,
} from '../../../src/core/index.js';
import { criarHubNoServidor } from '../../../src/plataforma/hub-remoto.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const TOKEN_ANA = 'ezh_token-da-ana-1234567890';
const TOKEN_VER = 'ezh_token-de-quem-so-ve-123';
const configServidor = validarConfiguracaoDoServidor(
  JSON.stringify({
    serverVersion: 0,
    tokens: [
      { name: 'ana', sha256: hashDoToken(TOKEN_ANA), roles: ['ship'] },
      { name: 'diretoria', sha256: hashDoToken(TOKEN_VER), roles: ['view'] },
    ],
  }),
);

async function novoHub(): Promise<ContextoDoHub> {
  const h: ContextoDoHub = {
    arquivos: arquivosEmMemoria(),
    relogio: relogioFixo('2026-12-20T10:00:00.000Z'),
    harness: '0.0.0',
  };
  expect((await iniciarHub(h, 'empresa', false)).code).toBe(0);
  expect((await incluirNoHub(h, 'api', undefined, false)).code).toBe(0);
  return h;
}

async function projetoComEventos(): Promise<Contexto> {
  const c: Contexto = {
    arquivos: arquivosEmMemoria(),
    git: gitEmMemoria({}),
    relogio: relogioFixo('2026-12-20T09:00:00.000Z'),
    identity: identidadeFixa('ana@empresa.com'),
    harness: '0.0.0',
    tipoDeAtor: 'agent',
  };
  await init(c, { dryRun: false });
  const consumo = {
    source: 'measured-by-environment',
    inputTokens: 100,
    outputTokens: 50,
    costMicroUsd: 1234,
    costSource: 'reported-by-environment',
    model: 'm1',
  };
  await c.arquivos.gravar('.harness/usage/u.json', JSON.stringify(consumo));
  for (const [step, result] of [
    ['E1', 'executed'],
    ['E2', 'executed'],
  ] as const) {
    const r = await registrarEtapa(c, {
      item: 'x',
      step,
      result,
      agent: 'planner',
      consumoArquivo: '.harness/usage/u.json',
    });
    expect(r.code, r.erros.join('\n')).toBe(0);
  }
  return c;
}

/** Cliente do servidor do hub ligado direto ao núcleo, sem socket. */
function clienteDireto(h: ContextoDoHub, token: string) {
  if (!configServidor.ok) throw new Error('config');
  const cfg = configServidor.valor;
  return criarHubNoServidor({
    url: 'https://hub.empresa.com',
    token,
    buscar: async (url, init) => {
      const u = new URL(url);
      const auth = String((init.headers as Record<string, string>).authorization ?? '').replace(/^Bearer /, '');
      const r = await atenderNoHub(
        h,
        {
          method: init.method ?? 'GET',
          rota: u.pathname,
          parametros: u.searchParams,
          ...(typeof init.body === 'string' ? { corpo: init.body } : {}),
        },
        credencialPorToken(auth, cfg),
      );
      return new Response(r.corpo, { status: r.status, headers: { 'content-type': r.tipo } });
    },
  });
}

describe('destino do hub (.harness/audit-hub.json)', () => {
  it('aceita git, server e s3 e recusa o que desviaria a auditoria', () => {
    expect(
      validarDestino('{"auditHubVersion":0,"repo":"api","destination":{"kind":"git","path":"../hub"}}'),
    ).toMatchObject({
      ok: true,
      valor: { auto: 'off' },
    });
    expect(
      validarDestino(
        '{"auditHubVersion":0,"repo":"api","auto":"after-gate","destination":{"kind":"server","url":"https://hub.empresa.com/"},"oidc":{"issuer":"https://login.empresa.com","clientId":"ez-ai"}}',
      ),
    ).toMatchObject({
      ok: true,
      valor: { destination: { url: 'https://hub.empresa.com' }, oidc: { clientId: 'ez-ai' } },
    });
    expect(
      validarDestino(
        '{"auditHubVersion":0,"repo":"api","destination":{"kind":"s3","bucket":"auditoria-ia","region":"sa-east-1","prefix":"hub/","endpoint":"https://minio.empresa.com:9000"}}',
      ),
    ).toMatchObject({ ok: true, valor: { destination: { prefix: 'hub' } } });
    for (const ruim of [
      '{"auditHubVersion":0,"repo":"api","destination":{"kind":"server","url":"http://hub.empresa.com"}}',
      '{"auditHubVersion":0,"repo":"api","destination":{"kind":"server","url":"https://u:p@hub.empresa.com"}}',
      '{"auditHubVersion":0,"repo":"api","destination":{"kind":"s3","bucket":"A","region":"x"}}',
      '{"auditHubVersion":0,"repo":"api","destination":{"kind":"s3","bucket":"ok-bucket","region":"sa-east-1","prefix":"../x"}}',
      '{"auditHubVersion":0,"repo":"API","destination":{"kind":"git","path":"x"}}',
      '{"auditHubVersion":0,"repo":"api","destination":{"kind":"ftp"}}',
      '{"auditHubVersion":0,"repo":"api","auto":"sempre","destination":{"kind":"git","path":"x"}}',
      '{"auditHubVersion":0,"repo":"api","destination":{"kind":"git","path":"x"},"oidc":{"issuer":"http://x","clientId":"a"}}',
      '{"auditHubVersion":0,"repo":"api","destination":{"kind":"git","path":"x"},"extra":1}',
      '[]',
    ]) {
      expect(validarDestino(ruim).ok, ruim).toBe(false);
    }
  });
});

describe('servidor do hub (atenderNoHub) com o cliente remoto', () => {
  it('recebe o envio, confere a corrente, grava recibo atestado e o hub continua conferindo', async () => {
    const h = await novoHub();
    const c = await projetoComEventos();
    const r = await enviarAoHub(c, clienteDireto(h, TOKEN_ANA), { repo: 'api', dryRun: false });
    expect(r.code, r.erros.join('\n')).toBe(0);
    expect((await verificarHub(h)).code).toBe(0);
    const recibos = (await h.arquivos.listar('receipts')).filter((x) => x.endsWith('.json'));
    expect(recibos).toHaveLength(1);
    expect(await h.arquivos.read(recibos[0] as string)).toContain('"subject": "ana"');
    // Segundo envio sem nada novo e um evento novo depois.
    expect((await enviarAoHub(c, clienteDireto(h, TOKEN_ANA), { repo: 'api', dryRun: false })).output[0]).toContain(
      'Nada novo',
    );
    await registrarEtapa(c, { item: 'x', step: 'G0', result: 'verified', agent: 'revisor' });
    expect((await enviarAoHub(c, clienteDireto(h, TOKEN_ANA), { repo: 'api', dryRun: false })).code).toBe(0);
    expect((await verificarHub(h)).output.at(-1)).toContain('3 evento(s)');
  });

  it('recusa sem login, sem papel, fora do formato, repositório não cadastrado e manifesto que não fecha', async () => {
    const h = await novoHub();
    const p = (method: string, rota: string, q: Record<string, string>, corpo?: string) => ({
      method,
      rota,
      parametros: new URLSearchParams(q),
      ...(corpo !== undefined ? { corpo } : {}),
    });
    const ship = { method: 'token' as const, subject: 'ana', roles: ['ship' as const] };
    const view = { method: 'token' as const, subject: 'dir', roles: ['view' as const] };
    expect((await atenderNoHub(h, p('GET', '/healthz', {}), undefined)).status).toBe(200);
    expect((await atenderNoHub(h, p('GET', '/v1/fs/read', { path: 'ez-ai-hub.json' }), undefined)).status).toBe(401);
    expect((await atenderNoHub(h, p('GET', '/v1/fs/read', { path: 'ez-ai-hub.json' }), view)).status).toBe(403);
    expect((await atenderNoHub(h, p('GET', '/dashboard', {}), ship)).status).toBe(403);
    expect((await atenderNoHub(h, p('GET', '/v1/fs/read', { path: '../segredo' }), ship)).status).toBe(400);
    expect(
      (await atenderNoHub(h, p('GET', '/v1/fs/read', { path: 'repos/api/0123456789abcdef/nada' }), ship)).status,
    ).toBe(404);
    expect((await atenderNoHub(h, p('GET', '/v1/fs/list', { dir: 'receipts' }), ship)).status).toBe(400);
    expect((await atenderNoHub(h, p('PUT', '/v1/fs/create', { path: 'README.md' }, 'x'), ship)).status).toBe(400);
    const pasta = 'repos/web/0123456789abcdef/00000001-00000001';
    expect(
      (await atenderNoHub(h, p('PUT', '/v1/fs/create', { path: `${pasta}/events.jsonl` }, 'x'), ship)).status,
    ).toBe(403);
    const api = 'repos/api/0123456789abcdef/00000001-00000001';
    expect(
      (await atenderNoHub(h, p('PUT', '/v1/fs/create', { path: `${api}/events.jsonl` }, 'x\n'), ship)).status,
    ).toBe(201);
    expect(
      (await atenderNoHub(h, p('PUT', '/v1/fs/create', { path: `${api}/events.jsonl` }, 'y\n'), ship)).status,
    ).toBe(409);
    const m = await atenderNoHub(h, p('PUT', '/v1/fs/create', { path: `${api}/manifest.json` }, '{}'), ship);
    expect(m.status).toBe(422);
    expect(await h.arquivos.existe(`${api}/manifest.json`)).toBe(false);
    expect(
      (await atenderNoHub(h, p('PUT', '/v1/fs/create', { path: `${api}/manifest.json` }, 'x'.repeat(20_000)), ship))
        .status,
    ).toBe(413);
    expect((await atenderNoHub(h, p('DELETE', '/v1/fs/x', {}), ship)).status).toBe(404);
  });

  it('serve o painel e o resumo a quem tem "view", e o painel escapa o que vem do hub', async () => {
    const h = await novoHub();
    const c = await projetoComEventos();
    await enviarAoHub(c, clienteDireto(h, TOKEN_ANA), { repo: 'api', dryRun: false });
    const view = { method: 'token' as const, subject: 'dir', roles: ['view' as const] };
    const html = await atenderNoHub(h, { method: 'GET', rota: '/dashboard', parametros: new URLSearchParams() }, view);
    expect(html.status).toBe(200);
    expect(html.tipo).toContain('text/html');
    expect(html.corpo).toContain('Painel de governança de IA: empresa');
    expect(html.corpo).toContain('ana (token)');
    expect(html.corpo).toContain('US$ 0,0025');
    expect(html.corpo).not.toContain('<script');
    const status = await atenderNoHub(
      h,
      { method: 'GET', rota: '/v1/status', parametros: new URLSearchParams() },
      view,
    );
    expect(JSON.parse(status.corpo)).toMatchObject({ eventos: 2, integro: true, custoMicroUsd: 2468 });
  });

  it('hub dashboard grava o HTML, não sobrescreve e mostra o hub que não confere', async () => {
    const h = await novoHub();
    const c = await projetoComEventos();
    await enviarAoHub(c, clienteDireto(h, TOKEN_ANA), { repo: 'api', dryRun: false });
    expect((await painelDoHub(h, { dryRun: true })).output[0]).toContain('dry-run');
    const r = await painelDoHub(h, { dryRun: false, output: 'painel.html' });
    expect(r.code, r.erros.join('\n')).toBe(0);
    expect(await h.arquivos.read('painel.html')).toContain('Custo de IA por agente');
    expect((await painelDoHub(h, { dryRun: false, output: 'painel.html' })).erros[0]).toContain('já existe');
    const evs = (await h.arquivos.listar('repos')).find((x) => x.endsWith('events.jsonl')) as string;
    await h.arquivos.gravar(evs, `${await h.arquivos.read(evs)}<script>x</script>\n`);
    const quebrado = await painelDoHub(h, { dryRun: false, output: 'p2.html' });
    expect(quebrado.code).toBe(1);
    const texto = await h.arquivos.read('p2.html');
    expect(texto).toContain('O hub NÃO confere');
    expect(texto).not.toContain('<script>x');
  });

  it('configuração do servidor e tokens', () => {
    expect(validarConfiguracaoDoServidor('{"serverVersion":0}').ok).toBe(false);
    expect(
      validarConfiguracaoDoServidor('{"serverVersion":0,"tokens":[{"name":"a","sha256":"x","roles":["ship"]}]}').ok,
    ).toBe(false);
    expect(
      validarConfiguracaoDoServidor(
        '{"serverVersion":0,"oidc":{"issuer":"https://login.empresa.com/","audience":"ez-ai","shippers":["empresa.com"]}}',
      ),
    ).toMatchObject({ ok: true, valor: { oidc: { issuer: 'https://login.empresa.com', viewers: [] } } });
    expect(
      validarConfiguracaoDoServidor('{"serverVersion":0,"oidc":{"issuer":"http://x","audience":"a","shippers":[]}}').ok,
    ).toBe(false);
    const t = gerarTokenDoHub('ana', ['ship', 'view']);
    expect(t.code).toBe(0);
    const token = /ezh_[A-Za-z0-9_-]+/.exec(t.output[0] ?? '')?.[0] ?? '';
    expect(JSON.parse(t.output[2] ?? '{}')).toMatchObject({
      name: 'ana',
      sha256: hashDoToken(token),
      roles: ['ship', 'view'],
    });
    expect(gerarTokenDoHub('Ana!', []).code).toBe(1);
    expect(gerarTokenDoHub('ana', ['admin']).code).toBe(1);
    if (!configServidor.ok) throw new Error('cfg');
    expect(credencialPorToken('errado', configServidor.valor)).toBeUndefined();
    expect(credencialPorToken(TOKEN_VER, configServidor.valor)?.roles).toEqual(['view']);
  });
});
