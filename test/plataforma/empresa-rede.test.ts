import { generateKeyPairSync, sign } from 'node:crypto';
import { request } from 'node:http';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { hashDoToken, incluirNoHub, iniciarHub, validarConfiguracaoDoServidor } from '../../src/core/index.js';
import { apagarToken, guardarToken, lerToken, loginPorDispositivo } from '../../src/plataforma/oidc.js';
import { criarPaginaDeChave, paginaDaChave } from '../../src/plataforma/pagina-de-chave.js';
import {
  criarConferenciaDeCredencial,
  iniciarServidorDoHub,
  tokenDoPedido,
} from '../../src/plataforma/servidor-do-hub.js';
import { arquivosEmMemoria, relogioFixo } from '../helpers/memoria.js';

/** Pedido HTTP cru (com Host e Origin escolhidos, o que o fetch não deixa). */
function pedir(porta: number, metodo: string, caminho: string, headers: Record<string, string>, corpo?: string) {
  return new Promise<{ status: number; corpo: string; headers: Record<string, unknown> }>((resolver, rejeitar) => {
    const r = request({ host: '127.0.0.1', port: porta, method: metodo, path: caminho, headers }, (res) => {
      let t = '';
      res.on('data', (c) => {
        t += c;
      });
      res.on('end', () => resolver({ status: res.statusCode ?? 0, corpo: t, headers: res.headers }));
    });
    r.on('error', rejeitar);
    if (corpo) r.write(corpo);
    r.end();
  });
}

describe('página local da chave externa', () => {
  it('serve a página só ao Host localhost, aceita a resposta da mesma origem e fecha', async () => {
    let url = '';
    const espera = criarPaginaDeChave({ mostrarEndereco: (u) => (url = u), prazoMs: 5000 })({
      tipo: 'assinar',
      challenge: 'abc',
      credenciais: ['cred'],
      titulo: 'G1 verified: x</script><script>alert(1)',
      linhas: ['linha'],
    });
    await new Promise((r) => setTimeout(r, 50));
    const u = new URL(url);
    const porta = Number(u.port);
    const host = `localhost:${porta}`;
    expect((await pedir(porta, 'GET', u.pathname, { host: `evil.com:${porta}` })).status).toBe(421);
    expect((await pedir(porta, 'GET', '/outro', { host })).status).toBe(404);
    const pagina = await pedir(porta, 'GET', u.pathname, { host });
    expect(pagina.status).toBe(200);
    expect(String(pagina.headers['content-security-policy'])).toContain("script-src 'nonce-");
    expect(pagina.corpo).not.toContain('</script><script>alert(1)');
    const rota = `${u.pathname}/resposta`;
    expect((await pedir(porta, 'POST', rota, { host, origin: 'https://evil.com' }, '{}')).status).toBe(403);
    const ok = await pedir(
      porta,
      'POST',
      rota,
      { host, origin: `http://${host}`, 'content-type': 'application/json' },
      '{"signature":"s"}',
    );
    expect(ok.status).toBe(200);
    await expect(espera).resolves.toEqual({ signature: 's', expectedOrigin: `http://${host}` });
  });

  it('erro informado pelo navegador e prazo esgotado rejeitam', async () => {
    let url = '';
    const espera = criarPaginaDeChave({ mostrarEndereco: (u) => (url = u), prazoMs: 5000 })({
      tipo: 'cadastrar',
      challenge: 'abc',
      usuario: 'a@b.com',
      titulo: 't',
      linhas: [],
    });
    await new Promise((r) => setTimeout(r, 50));
    const u = new URL(url);
    const host = `localhost:${u.port}`;
    const recusado = expect(espera).rejects.toThrow(/NotAllowedError/);
    await pedir(
      Number(u.port),
      'POST',
      `${u.pathname}/resposta`,
      { host, origin: `http://${host}` },
      '{"error":"NotAllowedError"}',
    );
    await recusado;
    await expect(
      criarPaginaDeChave({ mostrarEndereco: () => undefined, prazoMs: 30 })({
        tipo: 'cadastrar',
        challenge: 'a',
        usuario: 'a',
        titulo: 't',
        linhas: [],
      }),
    ).rejects.toThrow(/tempo/);
    expect(
      paginaDaChave({ tipo: 'cadastrar', challenge: 'a', usuario: '<b>', titulo: 't', linhas: [] }, 'n', '/r'),
    ).toContain('\\u003cb>');
  });
});

describe('servidor do hub (HTTP)', () => {
  it('responde healthz, exige credencial, aceita Basic no painel e recusa bind público sem TLS', async () => {
    const h = { arquivos: arquivosEmMemoria(), relogio: relogioFixo(), harness: '0.0.0' };
    await iniciarHub(h, 'empresa', false);
    await incluirNoHub(h, 'api', undefined, false);
    const cfg = validarConfiguracaoDoServidor(
      JSON.stringify({
        serverVersion: 0,
        tokens: [{ name: 'dir', sha256: hashDoToken('token-da-diretoria'), roles: ['view'] }],
      }),
    );
    if (!cfg.ok) throw new Error('cfg');
    const linhas: string[] = [];
    const s = await iniciarServidorDoHub({
      hub: h,
      config: cfg.valor,
      host: '127.0.0.1',
      porta: 0,
      registrar: (l) => linhas.push(l),
    });
    const a = s.address();
    const porta = typeof a === 'object' && a ? a.port : 0;
    try {
      expect((await pedir(porta, 'GET', '/healthz', {})).status).toBe(200);
      const sem = await pedir(porta, 'GET', '/dashboard', {});
      expect(sem.status).toBe(401);
      expect(String(sem.headers['www-authenticate'])).toContain('Basic');
      const basic = Buffer.from('x:token-da-diretoria').toString('base64');
      const painel = await pedir(porta, 'GET', '/dashboard', { authorization: `Basic ${basic}` });
      expect(painel.status).toBe(200);
      expect(painel.corpo).toContain('Painel de governança');
      expect(
        (await pedir(porta, 'PUT', '/v1/fs/create?path=x', { authorization: 'Bearer token-da-diretoria' }, 'x')).status,
      ).toBe(403);
      expect((await pedir(porta, 'PUT', '/v1/fs/create?path=x', {}, 'x')).status).toBe(401);
      expect(linhas.some((l) => l.includes('GET /dashboard 200 token:dir'))).toBe(true);
    } finally {
      await new Promise((r) => s.close(r));
    }
    await expect(iniciarServidorDoHub({ hub: h, config: cfg.valor, host: '0.0.0.0', porta: 0 })).rejects.toThrow(/TLS/);
  });

  it('lê o token do Bearer e do Basic e confere id_token OIDC com papel por e-mail', async () => {
    expect(tokenDoPedido('Bearer abcdefghij')).toBe('abcdefghij');
    expect(tokenDoPedido(`Basic ${Buffer.from('u:segredo-longo').toString('base64')}`)).toBe('segredo-longo');
    expect(tokenDoPedido('Basic !!')).toBeUndefined();
    expect(tokenDoPedido(undefined)).toBeUndefined();
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }] };
    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const emitir = (claims: object) => {
      const base = `${b64({ alg: 'RS256', kid: 'k' })}.${b64(claims)}`;
      return `${base}.${sign('sha256', Buffer.from(base), privateKey).toString('base64url')}`;
    };
    const agora = Math.floor(Date.now() / 1000);
    const claims = {
      iss: 'https://login.empresa.com',
      aud: 'ez-ai-hub',
      sub: 's1',
      exp: agora + 600,
      email_verified: true,
    };
    const cfg = validarConfiguracaoDoServidor(
      JSON.stringify({
        serverVersion: 0,
        oidc: {
          issuer: 'https://login.empresa.com',
          audience: 'ez-ai-hub',
          shippers: ['empresa.com'],
          viewers: ['chefe@empresa.com'],
        },
      }),
    );
    if (!cfg.ok) throw new Error('cfg');
    const conferir = criarConferenciaDeCredencial(cfg.valor, async () => jwks as never);
    expect(await conferir(emitir({ ...claims, email: 'ana@empresa.com' }))).toMatchObject({
      method: 'oidc',
      roles: ['ship'],
    });
    expect(await conferir(emitir({ ...claims, email: 'chefe@empresa.com' }))).toMatchObject({
      roles: ['ship', 'view'],
    });
    expect(await conferir(emitir({ ...claims, email: 'ana@empresa.com', email_verified: false }))).toBeUndefined();
    expect(await conferir(emitir({ ...claims, email: 'x@outra.com' }))).toBeUndefined();
    const { email_verified: _ev, ...semVerificacao } = claims;
    expect(await conferir(emitir({ ...semVerificacao, email: 'ana@empresa.com' }))).toBeUndefined();
    expect(await conferir(emitir({ ...claims, email: 'x@empresa.com@evil.com' }))).toBeUndefined();
    expect(await conferir(emitir({ ...claims, aud: 'outro', email: 'ana@empresa.com' }))).toBeUndefined();
    expect(await conferir('nao-e-jwt')).toBeUndefined();
    expect(await conferir(undefined)).toBeUndefined();
  });
});

describe('login OIDC por dispositivo', () => {
  const pastas: string[] = [];
  afterAll(async () => {
    for (const p of pastas) await rm(p, { recursive: true, force: true });
  });

  it('descobre o provedor, mostra o código, espera e confere o id_token; guarda só para o dono', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    const agora = Math.floor(Date.now() / 1000);
    const base = `${b64({ alg: 'ES256', kid: 'e' })}.${b64({ iss: 'https://login.empresa.com', aud: 'cli', sub: 'u', email: 'a@empresa.com', exp: agora + 3600 })}`;
    const idToken = `${base}.${sign('sha256', Buffer.from(base), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    let tentativas = 0;
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    const buscar = async (url: string) => {
      if (url.endsWith('/.well-known/openid-configuration'))
        return json({
          issuer: 'https://login.empresa.com',
          jwks_uri: 'https://login.empresa.com/jwks',
          token_endpoint: 'https://login.empresa.com/token',
          device_authorization_endpoint: 'https://login.empresa.com/device',
        });
      if (url.endsWith('/jwks')) return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'e' }] });
      if (url.endsWith('/device'))
        return json({
          device_code: 'dc',
          user_code: 'ABCD-EFGH',
          verification_uri: 'https://login.empresa.com/ativar',
          interval: 1,
        });
      tentativas++;
      if (tentativas === 1) return json({ error: 'authorization_pending' });
      if (tentativas === 2) return json({ error: 'slow_down' });
      return json({ id_token: idToken });
    };
    const mostrados: string[] = [];
    const r = await loginPorDispositivo({
      issuer: 'https://login.empresa.com',
      clientId: 'cli',
      buscar,
      mostrar: (p) => mostrados.push(`${p.verificationUri} ${p.userCode}`),
      esperar: async () => undefined,
    });
    expect(r.identidade.email).toBe('a@empresa.com');
    expect(mostrados[0]).toBe('https://login.empresa.com/ativar ABCD-EFGH');
    const pasta = await mkdtemp(join(tmpdir(), 'ez-oidc-'));
    pastas.push(pasta);
    const caminho = await guardarToken(
      { issuer: 'https://login.empresa.com', clientId: 'cli', idToken, identidade: r.identidade },
      pasta,
    );
    if (process.platform !== 'win32') expect((await stat(caminho)).mode & 0o077).toBe(0);
    expect((await lerToken('https://login.empresa.com', 'cli', pasta))?.idToken).toBe(idToken);
    await guardarToken(
      { issuer: 'https://login.empresa.com', clientId: 'cli', idToken, identidade: r.identidade },
      pasta,
    );
    expect(await lerToken('https://login.empresa.com', 'outro', pasta)).toBeUndefined();
    await apagarToken('https://login.empresa.com', 'cli', pasta);
    expect(await lerToken('https://login.empresa.com', 'cli', pasta)).toBeUndefined();
  });

  it('recusa provedor sem fluxo de dispositivo, emissor trocado e erro do provedor', async () => {
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    const cfg = {
      issuer: 'https://login.empresa.com',
      jwks_uri: 'https://login.empresa.com/j',
      token_endpoint: 'https://login.empresa.com/t',
    };
    const o = {
      issuer: 'https://login.empresa.com',
      clientId: 'c',
      mostrar: () => undefined,
      esperar: async () => undefined,
    };
    await expect(loginPorDispositivo({ ...o, buscar: async () => json(cfg) })).rejects.toThrow(/dispositivo/);
    await expect(
      loginPorDispositivo({ ...o, buscar: async () => json({ ...cfg, issuer: 'https://evil' }) }),
    ).rejects.toThrow(/outro "issuer"/);
    const comDev = { ...cfg, device_authorization_endpoint: 'https://login.empresa.com/d' };
    await expect(
      loginPorDispositivo({
        ...o,
        buscar: async (u: string) =>
          u.endsWith('configuration')
            ? json(comDev)
            : u.endsWith('/d')
              ? json({ device_code: 'x', user_code: 'y', verification_uri: 'https://login.empresa.com/v' })
              : json({ error: 'access_denied' }),
      }),
    ).rejects.toThrow(/access_denied/);
    await expect(
      loginPorDispositivo({ ...o, issuer: 'http://login.empresa.com', buscar: async () => json(cfg) }),
    ).rejects.toThrow(/recusada/);
  });
});
