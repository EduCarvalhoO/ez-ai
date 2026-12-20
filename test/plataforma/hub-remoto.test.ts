import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  type Contexto,
  enviarAoHub,
  incluirNoHub,
  iniciarHub,
  init,
  registrarEtapa,
  verificarHub,
} from '../../src/core/index.js';
import {
  assinarSigV4,
  codificarAws,
  credenciaisDoAmbiente,
  criarHubNoServidor,
  criarHubS3,
} from '../../src/plataforma/hub-remoto.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';

const VAZIO = createHash('sha256').update('').digest('hex');
const CRED = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' };
const QUANDO = new Date('2013-05-24T00:00:00Z');

/** Bucket S3 em memória que entende o que o cliente usa: GET, HEAD, PUT condicional e ListObjectsV2 com páginas. */
function bucketFalso() {
  const objetos = new Map<string, string>();
  const pedidos: { method: string; url: string; headers: Record<string, string> }[] = [];
  const buscar = async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    pedidos.push({ method: init.method ?? 'GET', url, headers });
    if (!headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=')) return new Response('', { status: 403 });
    const u = new URL(url);
    const chave = decodeURIComponent(u.pathname.replace(/^\/auditoria\//, '').replace(/^\//, ''));
    if (u.searchParams.get('list-type') === '2') {
      const prefixo = u.searchParams.get('prefix') ?? '';
      const todas = [...objetos.keys()].filter((k) => k.startsWith(prefixo)).sort();
      const inicio = Number(u.searchParams.get('continuation-token') ?? '0');
      const pagina = todas.slice(inicio, inicio + 2);
      const truncado = inicio + 2 < todas.length;
      const xml = `<ListBucketResult>${pagina.map((k) => `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key></Contents>`).join('')}<IsTruncated>${truncado}</IsTruncated>${truncado ? `<NextContinuationToken>${inicio + 2}</NextContinuationToken>` : ''}</ListBucketResult>`;
      return new Response(xml, { status: 200 });
    }
    if (init.method === 'PUT') {
      if (headers['if-none-match'] === '*' && objetos.has(chave)) return new Response('', { status: 412 });
      objetos.set(chave, String(init.body));
      return new Response('', { status: 200 });
    }
    const v = objetos.get(chave);
    if (v === undefined) return new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });
    return new Response(init.method === 'HEAD' ? null : v, { status: 200 });
  };
  return { objetos, pedidos, buscar };
}

describe('S3: assinatura SigV4', () => {
  it('bate com o exemplo da documentação da AWS (GET Object com Range)', () => {
    const h = assinarSigV4(
      {
        method: 'GET',
        url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
        headers: { Range: 'bytes=0-9' },
        payloadSha256: VAZIO,
      },
      CRED,
      'us-east-1',
      QUANDO,
    );
    expect(h.authorization).toContain('SignedHeaders=host;range;x-amz-content-sha256;x-amz-date');
    expect(h.authorization).toContain('Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
  });

  it('bate com o exemplo da AWS de listagem (query ordenada)', () => {
    const h = assinarSigV4(
      {
        method: 'GET',
        url: new URL('https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J'),
        headers: {},
        payloadSha256: VAZIO,
      },
      CRED,
      'us-east-1',
      QUANDO,
    );
    expect(h.authorization).toContain('Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
  });

  it('codifica como a AWS e lê credenciais só do ambiente', () => {
    expect(codificarAws('a b/ç~', true)).toBe('a%20b/%C3%A7~');
    expect(codificarAws('a/b', false)).toBe('a%2Fb');
    expect(() => credenciaisDoAmbiente({})).toThrow(/AWS_ACCESS_KEY_ID/);
    expect(() => credenciaisDoAmbiente({ AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 'b\nc' })).toThrow(/quebra/);
    expect(
      credenciaisDoAmbiente({ AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 'b', AWS_SESSION_TOKEN: 't' }),
    ).toMatchObject({
      sessionToken: 't',
    });
    const h = assinarSigV4(
      { method: 'GET', url: new URL('https://b.s3.x.amazonaws.com/k'), headers: {}, payloadSha256: VAZIO },
      { ...CRED, sessionToken: 'tok' },
      'x',
      QUANDO,
    );
    expect(h['x-amz-security-token']).toBe('tok');
  });
});

describe('S3 como hub', () => {
  it('o audit ship envia ao bucket sem sobrescrever, com prefixo, e o hub lido do bucket confere', async () => {
    const b = bucketFalso();
    const env = { AWS_ACCESS_KEY_ID: 'AKIA', AWS_SECRET_ACCESS_KEY: 'segredo' };
    const hub = criarHubS3({
      bucket: 'auditoria',
      region: 'sa-east-1',
      prefix: 'ez',
      endpoint: 'https://minio.empresa.com:9000',
      environment: env,
      buscar: b.buscar,
    });
    expect(hub.raiz).toBe('s3://auditoria/ez/');
    const h = { arquivos: hub, relogio: relogioFixo(), harness: '0.0.0' };
    // O bucket começa com o cadastro do hub (feito por quem administra, como no Git).
    const local = { arquivos: arquivosEmMemoria(), relogio: relogioFixo(), harness: '0.0.0' };
    await iniciarHub(local, 'empresa', false);
    await incluirNoHub(local, 'api', undefined, false);
    b.objetos.set('ez/ez-ai-hub.json', await local.arquivos.read('ez-ai-hub.json'));
    const c: Contexto = {
      arquivos: arquivosEmMemoria(),
      git: gitEmMemoria({}),
      relogio: relogioFixo(),
      identity: identidadeFixa(),
      harness: '0.0.0',
      tipoDeAtor: 'agent',
    };
    await init(c, { dryRun: false });
    await registrarEtapa(c, { item: 'x', step: 'E1', result: 'executed', agent: 'a' });
    const r = await enviarAoHub(c, hub, { repo: 'api', dryRun: false });
    expect(r.code, r.erros.join('\n')).toBe(0);
    expect([...b.objetos.keys()].some((k) => k.startsWith('ez/repos/api/') && k.endsWith('manifest.json'))).toBe(true);
    expect(b.pedidos.filter((p) => p.method === 'PUT').every((p) => p.headers['if-none-match'] === '*')).toBe(true);
    expect(b.pedidos.every((p) => p.url.startsWith('https://minio.empresa.com:9000/auditoria/'))).toBe(true);
    expect((await verificarHub(h)).code).toBe(0);
    // Gravar de novo o mesmo arquivo: o bucket recusa (412) e o cliente devolve false.
    const k = [...b.objetos.keys()].find((x) => x.endsWith('events.jsonl'))?.slice(3) ?? '';
    expect(await hub.criarExclusivo(k, 'x')).toBe(false);
    expect(await hub.existe(k)).toBe(true);
    expect(await hub.existe('repos/nada')).toBe(false);
    await expect(hub.read('repos/nada')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(hub.gravar('a', 'b')).rejects.toThrow(/não é suportado/);
  });

  it('sem endpoint usa a AWS virtual-hosted; recusa endpoint http e erro do S3 vira mensagem', async () => {
    const urls: string[] = [];
    const hub = criarHubS3({
      bucket: 'auditoria',
      region: 'sa-east-1',
      environment: { AWS_ACCESS_KEY_ID: 'a', AWS_SECRET_ACCESS_KEY: 'b' },
      buscar: async (u) => {
        urls.push(u);
        return new Response('<Error><Code>AccessDenied</Code></Error>', { status: 403 });
      },
    });
    await expect(hub.read('ez-ai-hub.json')).rejects.toThrow(/HTTP 403, AccessDenied/);
    await expect(hub.listar('repos')).rejects.toThrow(/AccessDenied/);
    await expect(hub.criarExclusivo('repos/a', 'x')).rejects.toThrow(/403/);
    await expect(hub.existe('repos/a')).rejects.toThrow(/403/);
    expect(urls[0]).toBe('https://auditoria.s3.sa-east-1.amazonaws.com/ez-ai-hub.json');
    expect(() => criarHubS3({ bucket: 'a', region: 'b', endpoint: 'http://minio.empresa.com' })).toThrow(/recusado/);
  });
});

describe('cliente do servidor do hub', () => {
  it('manda o token como Bearer, trata 404/409/401 e recusa URL e token ruins', async () => {
    const vistos: string[] = [];
    const respostas: Record<string, Response> = {};
    const hub = criarHubNoServidor({
      url: 'https://hub.empresa.com/',
      token: 'tok-123456789',
      buscar: async (u, i) => {
        vistos.push(`${i.method} ${u} ${(i.headers as Record<string, string>).authorization}`);
        const r = respostas[new URL(u).pathname];
        return r ?? new Response('', { status: 404 });
      },
    });
    await expect(hub.read('ez-ai-hub.json')).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await hub.existe('ez-ai-hub.json')).toBe(false);
    expect(vistos[0]).toBe('GET https://hub.empresa.com/v1/fs/read?path=ez-ai-hub.json Bearer tok-123456789');
    respostas['/v1/fs/create'] = new Response('', { status: 409 });
    expect(await hub.criarExclusivo('repos/a/b', 'x')).toBe(false);
    respostas['/v1/fs/list'] = new Response(JSON.stringify({ files: ['repos/a/x', 'outro/y'] }), { status: 200 });
    expect(await hub.listar('repos/a')).toEqual(['repos/a/x']);
    respostas['/v1/fs/list'] = new Response(JSON.stringify({ files: [1] }), { status: 200 });
    await expect(hub.listar('repos/a')).rejects.toThrow(/formato/);
    respostas['/v1/fs/read'] = new Response('', { status: 401 });
    await expect(hub.read('ez-ai-hub.json')).rejects.toThrow(/ez-ai login/);
    respostas['/v1/fs/create'] = new Response('ruim', { status: 422 });
    await expect(hub.criarExclusivo('repos/a/b', 'x')).rejects.toThrow(/422/);
    await expect(hub.read('../fora')).rejects.toThrow(/fora do escopo/);
    expect(() => criarHubNoServidor({ url: 'http://hub.empresa.com', token: 't' })).toThrow(/recusada/);
    expect(() => criarHubNoServidor({ url: 'https://hub.empresa.com', token: 'a\nb' })).toThrow(/token/);
  });
});
