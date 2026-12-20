import { generateKeyPairSync } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { lerArgumentos } from '../../src/cli/args.js';
import { criarPortaoDeLicenca, executarLicenca, recursoExigido } from '../../src/cli/licenca.js';
import { main } from '../../src/cli/main.js';
import { chavePublicaDe, impressaoDaMaquina } from '../../src/core/licenca/licenca.js';
import { Armazem } from '../../src/servidor-de-licencas/armazem.js';
import { principal } from '../../src/servidor-de-licencas/index.js';
import { criarServidorDeLicencas } from '../../src/servidor-de-licencas/servidor.js';
import { lerConfiguracao } from '../../src/servidor-de-licencas/config.js';
import { chamarServidorDeLicencas, lerArquivoDaLicenca } from '../../src/plataforma/licenca.js';
import type { Contexto } from '../../src/core/index.js';

const privada = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const chaves = [{ kid: 'k1', pem: chavePublicaDe(privada) }];
const DIA = 86_400_000;

interface Ambiente {
  raiz: string;
  url: string;
  config: string;
  servidor: Server;
  relogio: { agora: Date };
  maquinaA: string;
  maquinaB: string;
}

const pastas: string[] = [];
const servidores: Server[] = [];
afterEach(async () => {
  for (const s of servidores.splice(0)) await new Promise((ok) => s.close(ok));
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
});

async function portaLivre(): Promise<number> {
  const { createServer } = await import('node:net');
  return new Promise((ok) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => ok(port));
    });
  });
}

async function subir(extra: Record<string, unknown> = {}): Promise<Ambiente> {
  const raiz = mkdtempSync(join(tmpdir(), 'ez-ai-licencas-'));
  pastas.push(raiz);
  const porta = await portaLivre();
  const url = `http://127.0.0.1:${porta}`;
  writeFileSync(join(raiz, 'chave.pem'), privada);
  const cfg = {
    porta,
    endereco: '127.0.0.1',
    dados: './dados',
    chavePrivada: './chave.pem',
    kid: 'k1',
    urlPublica: url,
    planos: { empresa: { maxAtivacoes: 2, validadeDias: 30, toleranciaDias: 5 } },
    efi: { segredoDoWebhook: 'segredo-do-webhook-com-mais-de-32-caracteres', ipsPermitidos: [], periodoDias: 30 },
    limitePorMinuto: 1000,
    ...extra,
  };
  const config = join(raiz, 'servidor.json');
  writeFileSync(config, JSON.stringify(cfg));
  const relogio = { agora: new Date('2026-12-20T12:00:00.000Z') };
  const lida = lerConfiguracao(JSON.stringify(cfg));
  const servidor = criarServidorDeLicencas({
    armazem: new Armazem(join(raiz, 'dados', 'licencas.json'), () => relogio.agora),
    config: { ...lida, dados: join(raiz, 'dados') },
    chavePrivadaPem: privada,
    agora: () => relogio.agora,
  });
  await new Promise<void>((ok) => servidor.listen(porta, '127.0.0.1', ok));
  servidores.push(servidor);
  return { raiz, url, config, servidor, relogio, maquinaA: impressaoDaMaquina('A'), maquinaB: impressaoDaMaquina('B') };
}

async function admin(a: Ambiente, args: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await principal(
    [...args, '--config', a.config],
    { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
    () => a.relogio.agora,
  );
  return { code, out: out.join(''), err: err.join('') };
}

async function novaConta(a: Ambiente, pagar = true): Promise<{ id: string; codigo: string }> {
  const r = await admin(a, ['cliente', 'criar', '--nome', 'Acme']);
  expect(r.code, r.err).toBe(0);
  const id = /cliente (c_[0-9a-f]+)/.exec(r.out)?.[1] as string;
  const codigo = /: (EZ-[A-Z0-9-]+)/.exec(r.out)?.[1] as string;
  if (pagar) expect((await admin(a, ['cliente', 'pagar', id])).code).toBe(0);
  return { id, codigo };
}

function deps(a: Ambiente, maquina: string, extra: Record<string, unknown> = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'ez-ai-home-'));
  pastas.push(pasta);
  return {
    pasta,
    agora: () => a.relogio.agora,
    maquina: async () => maquina,
    chaves,
    env: {},
    nomeDaMaquina: 'pc-teste',
    ...extra,
  };
}

const arg = (...a: string[]) => {
  const r = lerArgumentos(a);
  if (typeof r === 'string') throw new Error(r);
  return r;
};

/** Ativa pela API e devolve a licença da resposta (rede), para usar como senha do registro e em chamadas diretas. */
async function tokenDe(a: Ambiente, codigo: string, maquina: string): Promise<string> {
  const r = await fetch(`${a.url}/v1/activate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ codigo, maquina, nome: 'teste' }),
  });
  return ((await r.json()) as { licenca: string }).licenca;
}

async function post(url: string, caminho: string, corpo: unknown, cabecalhos: Record<string, string> = {}) {
  const r = await fetch(`${url}${caminho}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...cabecalhos },
    body: JSON.stringify(corpo),
  });
  return { status: r.status, corpo: (await r.json().catch(() => undefined)) as Record<string, unknown> };
}

describe('servidor de licenças: ciclo de vida da licença', () => {
  it('ativa, confere offline, renova, desativa e reativa', async () => {
    const a = await subir();
    const { codigo } = await novaConta(a);
    const d = deps(a, a.maquinaA);

    const antes = await executarLicenca(arg('license', 'status'), d);
    expect(antes.output[0]).toContain('sem licença ativa');

    const ativ = await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);
    expect(ativ.code, ativ.erros.join()).toBe(0);
    expect(ativ.output.join('\n')).toContain('hub');
    expect((await executarLicenca(arg('license', 'status'), d)).output[0]).toContain('válida (faltam 30 dia(s))');

    // O portão libera com a licença e sem a rede: o servidor aqui já nem é chamado.
    const portao = criarPortaoDeLicenca(d);
    expect(await portao.exigir('hub')).toEqual({ ok: true });

    a.relogio.agora = new Date(a.relogio.agora.getTime() + 5 * DIA);
    const ren = await executarLicenca(arg('license', 'renew'), d);
    expect(ren.code, ren.erros.join()).toBe(0);

    const des = await executarLicenca(arg('license', 'deactivate'), d);
    expect(des.output[0]).toContain('vaga devolvida');
    expect(await lerArquivoDaLicenca(d.pasta)).toBeUndefined();
    expect(await portao.exigir('hub')).toMatchObject({
      ok: false,
      mensagem: expect.stringContaining('precisa de licença'),
    });

    const de_novo = await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);
    expect(de_novo.code).toBe(0);
  });

  it('não ativa sem pagamento, com código errado nem acima do limite de máquinas', async () => {
    const a = await subir();
    const sem = await novaConta(a, false);
    const r1 = await executarLicenca(
      arg('license', 'activate', '--server', a.url, '--code', sem.codigo),
      deps(a, a.maquinaA),
    );
    expect(r1.erros[0]).toContain('pagamento pendente');

    const { codigo } = await novaConta(a);
    const errado = await executarLicenca(
      arg('license', 'activate', '--server', a.url, '--code', 'EZ-ERRADO-ERRADO-ERRADO'),
      deps(a, a.maquinaA),
    );
    expect(errado.erros[0]).toContain('inválido');

    for (const m of ['1', '2']) {
      expect(
        (
          await executarLicenca(
            arg('license', 'activate', '--server', a.url, '--code', codigo),
            deps(a, impressaoDaMaquina(m)),
          )
        ).code,
      ).toBe(0);
    }
    const terceira = await executarLicenca(
      arg('license', 'activate', '--server', a.url, '--code', codigo),
      deps(a, impressaoDaMaquina('3')),
    );
    expect(terceira.code).toBe(1);
    expect(terceira.erros[0]).toContain('limite de 2');
  });

  it('licença copiada para outra máquina não vale (presa à máquina)', async () => {
    const a = await subir();
    const { codigo } = await novaConta(a);
    const dA = deps(a, a.maquinaA);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), dA);
    const copiada = await lerArquivoDaLicenca(dA.pasta);
    expect(copiada).toBeDefined();
    const dB = deps(a, a.maquinaB);
    writeFileSync(join(dB.pasta, 'license.json'), JSON.stringify(copiada));
    const r = await criarPortaoDeLicenca(dB).exigir('hub');
    expect(r).toMatchObject({ ok: false, mensagem: expect.stringContaining('outra máquina') });
    expect((await executarLicenca(arg('license', 'status'), dB)).code).toBe(1);
  });

  it('a licença nunca passa do fim do período pago e o pagamento atrasado para a renovação', async () => {
    const a = await subir();
    const { id, codigo } = await novaConta(a);
    const d = deps(a, a.maquinaA);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);

    // 25 dias depois, sem novo pagamento: renovar não estende nada, porque a licença nunca passa do período pago.
    a.relogio.agora = new Date(a.relogio.agora.getTime() + 25 * DIA);
    const portao = criarPortaoDeLicenca(d);
    expect(await portao.exigir('hub')).toEqual({ ok: true });
    expect((await executarLicenca(arg('license', 'renew'), d)).code).toBe(0);
    expect((await executarLicenca(arg('license', 'status'), d)).output[0]).toContain('faltam 5 dia(s)');

    // Vence: tolerância com aviso, depois nega, e os dados do usuário não são tocados.
    a.relogio.agora = new Date(Date.parse('2026-12-20T12:00:00.000Z') + 32 * DIA);
    expect(await portao.exigir('hub')).toMatchObject({ ok: true, aviso: expect.stringContaining('tolerância') });
    a.relogio.agora = new Date(Date.parse('2026-12-20T12:00:00.000Z') + 40 * DIA);
    expect(await portao.exigir('hub')).toMatchObject({ ok: false });

    // Passou do período pago: o servidor não renova mais.
    expect((await executarLicenca(arg('license', 'renew'), d)).erros[0]).toContain('pagamento pendente');
    // Pagou: volta a renovar sozinha.
    expect((await admin(a, ['cliente', 'pagar', id])).code).toBe(0);
    expect((await executarLicenca(arg('license', 'renew'), d)).code).toBe(0);
    expect(await portao.exigir('hub')).toEqual({ ok: true });
  });

  it('o portão renova em segundo plano quando faltam poucos dias e há pagamento', async () => {
    const a = await subir();
    const { id, codigo } = await novaConta(a);
    const d = deps(a, a.maquinaA);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);
    await admin(a, ['cliente', 'pagar', id]); // período pago até ~60 dias
    a.relogio.agora = new Date(a.relogio.agora.getTime() + 25 * DIA);
    expect(await criarPortaoDeLicenca(d).exigir('hub')).toEqual({ ok: true });
    expect((await executarLicenca(arg('license', 'status'), d)).output[0]).toContain('válida (faltam 30 dia(s))');
  });

  it('conta suspensa: não ativa nem renova; reativada, volta', async () => {
    const a = await subir();
    const { id, codigo } = await novaConta(a);
    const d = deps(a, a.maquinaA);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);
    await admin(a, ['cliente', 'suspender', id]);
    expect((await executarLicenca(arg('license', 'renew'), d)).erros[0]).toContain('suspensa');
    expect(
      (await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), deps(a, a.maquinaB)))
        .erros[0],
    ).toContain('suspensa');
    await admin(a, ['cliente', 'reativar', id]);
    expect((await executarLicenca(arg('license', 'renew'), d)).code).toBe(0);
  });

  it('desativar sem internet exige --force e não perde a ativação por engano', async () => {
    const a = await subir();
    const { codigo } = await novaConta(a);
    const d = deps(a, a.maquinaA);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);
    const fora = {
      ...d,
      chamar: async () => {
        throw new Error('sem rede');
      },
    };
    const r = await executarLicenca(arg('license', 'deactivate'), fora);
    expect(r.code).toBe(1);
    expect(await lerArquivoDaLicenca(d.pasta)).toBeDefined();
    const forcado = await executarLicenca(arg('license', 'deactivate', '--force'), fora);
    expect(forcado.output[0]).toContain('continua ocupada');
    expect(await lerArquivoDaLicenca(d.pasta)).toBeUndefined();
  });

  it('servidor que devolve licença de outra máquina ou inválida não grava nada', async () => {
    const a = await subir();
    const { codigo } = await novaConta(a);
    const d1 = deps(a, a.maquinaA, { chamar: async () => ({ status: 200, corpo: { licenca: 'ezl1.x.y' } }) });
    const r1 = await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d1);
    expect(r1.erros[0]).toContain('não confere');
    expect(await lerArquivoDaLicenca(d1.pasta)).toBeUndefined();
    // Licença válida, mas de outra máquina (o servidor real emitiu para B e a CLI é A).
    const real = deps(a, a.maquinaB);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), real);
    const token = (await lerArquivoDaLicenca(real.pasta))?.token;
    const d2 = deps(a, a.maquinaA, { chamar: async () => ({ status: 200, corpo: { licenca: token } }) });
    const r2 = await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d2);
    expect(r2.erros[0]).toContain('outra máquina');
    expect(await lerArquivoDaLicenca(d2.pasta)).toBeUndefined();
  });

  it('exige servidor https (http só em localhost) e o código por variável ou flag', async () => {
    const a = await subir();
    const d = deps(a, a.maquinaA);
    const semCodigo = await executarLicenca(arg('license', 'activate', '--server', a.url), d);
    expect(semCodigo.erros[0]).toContain('EZ_AI_LICENSE_CODE');
    const semServidor = await executarLicenca(arg('license', 'activate', '--code', 'EZ-X'), d);
    expect(semServidor.erros[0]).toContain('informe o servidor');
    const http = await executarLicenca(
      arg('license', 'activate', '--server', 'http://exemplo.com', '--code', 'EZ-XXXXXXXX'),
      d,
    );
    expect(http.erros[0]).toContain('https');
    expect((await executarLicenca(arg('license', 'frobnicate'), d)).erros[0]).toContain('uso:');
  });
});

describe('servidor de licenças: proteção da API', () => {
  it('limita pedidos por IP e recusa corpo inválido ou enorme', async () => {
    const a = await subir({ limitePorMinuto: 3 });
    for (let i = 0; i < 3; i++) expect((await post(a.url, '/v1/activate', {})).status).toBe(400);
    expect((await post(a.url, '/v1/activate', {})).status).toBe(429);
    const b = await subir();
    const ruim = await fetch(`${b.url}/v1/activate`, { method: 'POST', body: '{nao-json' });
    expect(ruim.status).toBe(400);
    const grande = await fetch(`${b.url}/v1/activate`, {
      method: 'POST',
      body: JSON.stringify({ x: 'a'.repeat(70_000) }),
    }).catch(() => undefined);
    expect(grande?.status).toBe(413);
    expect((await fetch(`${b.url}/healthz`)).status).toBe(200);
    expect((await fetch(`${b.url}/qualquer`)).status).toBe(404);
  });

  it('o código da conta nunca fica gravado em claro', async () => {
    const a = await subir();
    const { codigo } = await novaConta(a);
    const arquivo = readFileSync(join(a.raiz, 'dados', 'licencas.json'), 'utf8');
    expect(arquivo).not.toContain(codigo);
    expect(arquivo).toContain('chaveHash');
  });
});

describe('servidor de licenças: webhook de pagamento (Efí Pix)', () => {
  const TXID = 'fc9a43k6ff384ryP5f41719abc';
  const pix = (extra: Record<string, unknown> = {}) => ({
    pix: [
      {
        endToEndId: 'E1803615022211340s08793XPJ',
        txid: TXID,
        chave: 'x',
        valor: '49.90',
        horario: '2026-12-20T13:40:34.000Z',
        ...extra,
      },
    ],
  });

  it('confirma o Pix esperado, soma o período uma vez só e ignora o que não conhece', async () => {
    const a = await subir();
    const { id, codigo } = await novaConta(a, false);
    expect((await admin(a, ['cliente', 'cobranca', id, '--txid', TXID, '--valor', '49.90'])).code).toBe(0);
    const url = '/webhook/efi?hmac=segredo-do-webhook-com-mais-de-32-caracteres&ignorar=';
    expect((await post(a.url, url, pix({ valor: '10.00' }))).status).toBe(200);
    expect(
      (await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), deps(a, a.maquinaA)))
        .erros[0],
    ).toContain('pendente');
    expect((await post(a.url, url, pix())).status).toBe(200);
    expect(
      (await post(a.url, '/webhook/efi/pix?hmac=segredo-do-webhook-com-mais-de-32-caracteres', pix())).status,
    ).toBe(200); // repetição
    expect((await post(a.url, url, pix({ txid: 'ZZZZZZZZZZZZZZZZZZZZZZZZZZ' }))).status).toBe(200);
    const lista = (await admin(a, ['cliente', 'listar'])).out;
    expect(lista).toContain('pagoAte=2027-01-19');
    expect(
      (await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), deps(a, a.maquinaA)))
        .code,
    ).toBe(0);
  });

  it('recusa segredo errado, webhook desligado e IP fora da lista', async () => {
    const a = await subir();
    expect((await post(a.url, '/webhook/efi?hmac=errado', pix())).status).toBe(404);
    expect((await post(a.url, '/webhook/efi', pix())).status).toBe(404);
    const desligado = await subir({ efi: { segredoDoWebhook: '', ipsPermitidos: [], periodoDias: 30 } });
    expect((await post(desligado.url, '/webhook/efi?hmac=', pix())).status).toBe(404);
    const ipErrado = await subir({
      efi: {
        segredoDoWebhook: 'segredo-do-webhook-com-mais-de-32-caracteres',
        ipsPermitidos: ['34.193.116.226'],
        periodoDias: 30,
      },
    });
    expect(
      (await post(ipErrado.url, '/webhook/efi?hmac=segredo-do-webhook-com-mais-de-32-caracteres', pix())).status,
    ).toBe(403);
    // Corpo de teste da Efí (sem "pix") só responde 200.
    expect(
      (await post(a.url, '/webhook/efi?hmac=segredo-do-webhook-com-mais-de-32-caracteres', { evento: 'teste_webhook' }))
        .status,
    ).toBe(200);
  });
});

function tarball(manifesto: Record<string, unknown>): Buffer {
  const conteudo = Buffer.from(JSON.stringify(manifesto));
  const cab = Buffer.alloc(512);
  cab.write('package/package.json', 0, 'utf8');
  cab.write('0000644\0', 100);
  cab.write('0000000\0', 108);
  cab.write('0000000\0', 116);
  cab.write(`${conteudo.length.toString(8).padStart(11, '0')}\0`, 124);
  cab.write('00000000000\0', 136);
  cab.write('        ', 148);
  cab.write('0', 156);
  cab.write('ustar\0', 257);
  let soma = 0;
  for (const b of cab) soma += b;
  cab.write(`${soma.toString(8).padStart(6, '0')}\0 `, 148);
  const corpo = Buffer.concat([conteudo, Buffer.alloc((512 - (conteudo.length % 512)) % 512)]);
  return gzipSync(Buffer.concat([cab, corpo, Buffer.alloc(1024)]));
}

describe('servidor de licenças: registro privado do pacote', () => {
  async function comPacote() {
    const a = await subir();
    const { id, codigo } = await novaConta(a);
    const tgz = join(a.raiz, 'pacote.tgz');
    writeFileSync(
      tgz,
      tarball({
        name: '@ez-ai/empresa',
        version: '1.2.3',
        dependencies: { yaml: '^2.0.0' },
        scripts: { postinstall: 'x' },
      }),
    );
    const pub = await admin(a, ['pacote', 'publicar', tgz]);
    expect(pub.code, pub.err).toBe(0);
    const d = deps(a, a.maquinaA);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);
    const token = await tokenDe(a, codigo, a.maquinaA);
    return { a, id, token, tgz };
  }

  it('serve packument e tarball só com a licença como senha', async () => {
    const { a, token, tgz } = await comPacote();
    const auth = { authorization: `Bearer ${token}` };
    const sem = await fetch(`${a.url}/npm/@ez-ai%2fempresa`);
    expect(sem.status).toBe(401);
    expect(sem.headers.get('www-authenticate')).toContain('Bearer');
    expect(
      (await fetch(`${a.url}/npm/@ez-ai%2fempresa`, { headers: { authorization: 'Bearer ezl1.a.b' } })).status,
    ).toBe(401);

    const p = (await (await fetch(`${a.url}/npm/@ez-ai%2fempresa`, { headers: auth })).json()) as {
      'dist-tags': { latest: string };
      versions: Record<
        string,
        { dist: { tarball: string; integrity: string }; dependencies: unknown; scripts?: unknown }
      >;
    };
    expect(p['dist-tags'].latest).toBe('1.2.3');
    const v = p.versions['1.2.3'];
    expect(v?.dependencies).toEqual({ yaml: '^2.0.0' });
    // O manifesto servido só leva campos que o npm precisa para resolver: nada de scripts de instalação.
    expect(v?.scripts).toBeUndefined();
    expect(v?.dist.tarball).toBe(`${a.url}/npm/@ez-ai/empresa/-/empresa-1.2.3.tgz`);
    const baixado = await fetch(v?.dist.tarball as string, { headers: auth });
    expect(baixado.status).toBe(200);
    expect(Buffer.from(await baixado.arrayBuffer()).equals(readFileSync(tgz))).toBe(true);
  });

  it('nega sem pagamento em dia (depois da tolerância), a licença desativada e caminhos estranhos', async () => {
    const { a, token } = await comPacote();
    const auth = { authorization: `Bearer ${token}` };
    expect((await fetch(`${a.url}/npm/@ez-ai/empresa/-/empresa-1.2.3.tgz`, { headers: auth })).status).toBe(200);
    for (const ruim of [
      '/npm/@ez-ai/empresa/-/empresa-..%2f..%2fliche.tgz',
      '/npm/@ez-ai/empresa/-/empresa-9.9.9.tgz',
      '/npm/outro-pacote',
      '/npm/..%2f..%2fchave.pem',
    ]) {
      expect((await fetch(`${a.url}${ruim}`, { headers: auth })).status).toBe(404);
    }
    // Venceu o pagamento e a tolerância do plano (5 dias): 402.
    a.relogio.agora = new Date(a.relogio.agora.getTime() + 36 * DIA);
    expect((await fetch(`${a.url}/npm/@ez-ai%2fempresa`, { headers: auth })).status).toBe(402);
  });

  it('publicar recusa pacote com outro nome e arquivo que não é tarball', async () => {
    const a = await subir();
    const tgz = join(a.raiz, 'x.tgz');
    writeFileSync(tgz, tarball({ name: '@outro/pacote', version: '1.0.0' }));
    expect((await admin(a, ['pacote', 'publicar', tgz])).err).toContain('precisa se chamar');
    writeFileSync(tgz, 'nao e gzip');
    expect((await admin(a, ['pacote', 'publicar', tgz])).code).toBe(1);
  });
});

describe('servidor de licenças: administração', () => {
  it('lista, libera vaga, troca o código e recusa comandos inválidos', async () => {
    const a = await subir();
    const { id, codigo } = await novaConta(a);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), deps(a, a.maquinaA));
    const lista = await admin(a, ['cliente', 'listar']);
    expect(lista.out).toContain('máquinas=1');
    expect((await admin(a, ['cliente', 'liberar-vaga', id, '--maquina', 'zz'])).code).toBe(1);
    expect((await admin(a, ['cliente', 'liberar-vaga', id, '--maquina', a.maquinaA.slice(0, 12)])).code).toBe(0);
    expect((await admin(a, ['cliente', 'listar'])).out).toContain('máquinas=0');
    const novo = await admin(a, ['cliente', 'novo-codigo', id]);
    const outro = /: (EZ-[A-Z0-9-]+)/.exec(novo.out)?.[1];
    expect(outro).not.toBe(codigo);
    expect(
      (await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), deps(a, a.maquinaA)))
        .erros[0],
    ).toContain('inválido');
    expect((await admin(a, ['cliente', 'pagar', 'c_inexistente'])).err).toContain('não existe');
    expect((await admin(a, ['cliente', 'cobranca', id, '--txid', 'curto'])).code).toBe(1);
    expect((await admin(a, ['cliente', 'criar'])).err).toContain('--nome');
    expect((await admin(a, ['cliente', 'criar', '--nome', 'X', '--plano', 'inexistente'])).err).toContain('não existe');
    expect((await admin(a, ['cliente', 'dancar', id])).code).toBe(2);
    expect((await principal(['serve'], { stdout: () => {}, stderr: () => {} })).valueOf()).toBe(2);
  });

  it('a configuração recusa campo desconhecido e valor fora do limite', () => {
    expect(() => lerConfiguracao('{"portaa": 1}')).toThrow(/desconhecido/);
    expect(() => lerConfiguracao('{"planos": {"x": {"recursos": ["voar"]}}}')).toThrow(/aceita só/);
    expect(() => lerConfiguracao('{"planos": {"x": {"validadeDias": 999}}}')).toThrow();
    expect(lerConfiguracao('{}').planos.empresa?.recursos.length).toBeGreaterThan(0);
  });
});

describe('CLI: o portão de licença antes dos recursos pagos', () => {
  async function rodar(args: string[], d: ReturnType<typeof deps>) {
    const out: string[] = [];
    const err: string[] = [];
    const c = await main(
      args,
      { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
      {
        criarContexto: async () => {
          throw new Error('o comando não devia nem chegar ao projeto');
        },
        licencaDeps: d,
      },
    );
    return { c, out: out.join(''), err: err.join('') };
  }

  it('sem licença, cada recurso pago para antes de tocar no projeto, sem apagar nada', async () => {
    const a = await subir();
    const d = deps(a, a.maquinaA);
    for (const args of [
      ['hub', 'dashboard'],
      ['hub', 'init', 'acme'],
      ['audit', 'ship'],
      ['login'],
      ['approver', 'enroll', '--id', 'a', '--owner', 'a@b.c'],
      ['evidence', '--sign'],
      ['add', 'https://github.com/educarvalhoo/policy-iso27001'],
      ['setup', '--with', 'policy-soc2'],
    ]) {
      const r = await rodar(args, d);
      expect(r.c, args.join(' ')).toBe(1);
      expect(r.err).toContain('precisa de licença');
      expect(r.err).toContain('intactos');
    }
  });

  it('o que é do núcleo grátis não pede licença', async () => {
    const a = await subir();
    const d = deps(a, a.maquinaA);
    for (const args of [
      ['audit', 'repair'],
      ['login', 'status'],
      ['approver', 'list'],
      ['evidence', 'verify', 'x'],
      ['add', 'https://github.com/educarvalhoo/workflow-feature'],
    ]) {
      const r = await rodar(args, d);
      expect(r.err, args.join(' ')).not.toContain('precisa de licença');
    }
  });

  it('com licença ativa o comando segue adiante (chega ao projeto)', async () => {
    const a = await subir();
    const { codigo } = await novaConta(a);
    const d = deps(a, a.maquinaA);
    expect((await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d)).code).toBe(0);
    const r = await rodar(['evidence', '--sign'], d);
    expect(r.err).toContain('o comando não devia nem chegar ao projeto');
    expect(r.err).not.toContain('precisa de licença');
  });
});

describe('revisão: correções do code review e da revisão de segurança', () => {
  it('mapa de recursos pagos: o que é leitura de evidência ou aprovação segue grátis', () => {
    const r = (...a: string[]) => recursoExigido(arg(...a));
    expect(r('hub', 'status')).toBeUndefined();
    expect(r('hub', 'verify')).toBeUndefined();
    expect(r('hub', 'evidence')).toBeUndefined();
    for (const sub of ['init', 'add', 'dashboard', 'serve', 'token', 'fetch']) expect(r('hub', sub)).toBe('hub');
    expect(r('audit', 'sync')).toBeUndefined();
    expect(r('audit', 'ship')).toBe('hub');
    // Aprovar G1/G3 com a chave já cadastrada nunca fica trancado pela licença (requireKey não pode virar armadilha).
    expect(r('workflow', 'step', 'x', 'G1', 'verified', '--agent', 'human', '--with-key')).toBeUndefined();
    expect(r('approver', 'enroll', '--id', 'a', '--owner', 'a@b.c')).toBe('chave-externa');
    expect(r('apply')).toBeUndefined();
  });

  it('apply/update recusam pacote de norma novo na configuração, mas deixam passar o que já está instalado', async () => {
    const a = await subir();
    const d = deps(a, a.maquinaA);
    const ctxCom = (config: string, lock: string) =>
      ({
        arquivos: {
          read: async (p: string) => (p.endsWith('config.json') ? config : p.endsWith('lock.json') ? lock : undefined),
        },
      }) as unknown as Contexto;
    const rodarCom = async (config: string, lock: string) => {
      const err: string[] = [];
      const c = await main(
        ['apply'],
        { stdout: () => {}, stderr: (x) => err.push(x) },
        {
          criarContexto: async () => ctxCom(config, lock),
          licencaDeps: d,
        },
      );
      return { c, err: err.join('') };
    };
    const novo = await rodarCom('{"packages":["https://github.com/educarvalhoo/policy-soc2"]}', '{}');
    expect(novo.c).toBe(1);
    expect(novo.err).toContain('pacotes-de-conformidade');
    const jaInstalado = await rodarCom(
      '{"packages":["https://github.com/educarvalhoo/policy-soc2"]}',
      '{"packages":{"educarvalhoo/policy-soc2":{}}}',
    );
    expect(jaInstalado.err).not.toContain('precisa de licença');
  });

  it('sem licença o envio automático só avisa e não falha o comando', async () => {
    const a = await subir();
    const d = deps(a, a.maquinaA);
    const ctx = {
      arquivos: {
        raiz: '.',
        read: async (p: string) =>
          p.endsWith('audit-hub.json')
            ? JSON.stringify({ destination: { kind: 'server', url: 'https://hub.exemplo.com' }, auto: 'always' })
            : undefined,
      },
    } as unknown as Contexto;
    const err: string[] = [];
    const c = await main(
      ['audit', 'sync'],
      { stdout: () => {}, stderr: (x) => err.push(x) },
      { criarContexto: async () => ctx, licencaDeps: d },
    );
    expect(c).toBe(0);
    expect(err.join('')).toMatch(/envio automático parado|aviso/);
  });

  it('desativar e o registro recusam licença vencida de vez (senha vazada num log não serve mais)', async () => {
    const a = await subir();
    const { codigo } = await novaConta(a);
    const d = deps(a, a.maquinaA);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);
    const token = await tokenDe(a, codigo, a.maquinaA);
    a.relogio.agora = new Date(a.relogio.agora.getTime() + 200 * DIA);
    const des = await post(a.url, '/v1/deactivate', { licenca: token });
    expect(des.status).toBe(403);
    const npm = await fetch(`${a.url}/npm/@ez-ai%2fempresa`, { headers: { authorization: `Bearer ${token}` } });
    expect([401, 402, 403]).toContain(npm.status);
  });

  it('o Pix só confirma com valor válido e o admin recusa valor e txid mal formados ou repetidos', async () => {
    const a = await subir();
    const { id } = await novaConta(a, false);
    const TX = 'ab12cd34ef56gh78ij90kl12mn34';
    expect((await admin(a, ['cliente', 'cobranca', id, '--txid', TX, '--valor', '49,90'])).code).toBe(1);
    expect((await admin(a, ['cliente', 'cobranca', id, '--txid', TX, '--valor', '49.90'])).code).toBe(0);
    expect((await admin(a, ['cliente', 'cobranca', id, '--txid', TX])).err).toContain('já foi registrado');
    const url = `/webhook/efi?hmac=${'segredo-do-webhook-com-mais-de-32-caracteres'}`;
    await post(a.url, url, { pix: [{ txid: TX, endToEndId: 'E1', valor: 'abc' }] });
    expect((await admin(a, ['cliente', 'listar'])).out).toContain('pagoAte=-');
    await post(a.url, url, { pix: [{ txid: TX, endToEndId: 'E1', valor: '49.90' }] });
    expect((await admin(a, ['cliente', 'listar'])).out).not.toContain('pagoAte=-');
  });

  it('a configuração exige segredo de webhook forte e recusa campo desconhecido em efi e nos planos', () => {
    expect(() => lerConfiguracao('{"efi": {"segredoDoWebhook": "curto"}}')).toThrow(/32 caracteres/);
    expect(() => lerConfiguracao('{"efi": {"segredoDoWebhook": "TROQUE-POR-UM-SEGREDO-LONGO-E-ALEATORIO"}}')).toThrow(
      /exemplo/,
    );
    expect(() => lerConfiguracao('{"efi": {"segredoDoWebhok": "x"}}')).toThrow(/desconhecido em efi/);
    expect(() => lerConfiguracao('{"planos": {"x": {"maxAtivacao": 3}}}')).toThrow(/desconhecido/);
    expect(lerConfiguracao('{}').efi.segredoDoWebhook).toBe('');
  });

  it('caminho malformado no registro responde 404, sem erro interno', async () => {
    const a = await subir();
    const { codigo } = await novaConta(a);
    const d = deps(a, a.maquinaA);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);
    const token = await tokenDe(a, codigo, a.maquinaA);
    const r = await fetch(`${a.url}/npm/%E0%A4%A`, { headers: { authorization: `Bearer ${token}` } });
    expect(r.status).toBe(404);
  });

  it('registro: não republica a mesma versão e latest ignora pré-release', async () => {
    const a = await subir();
    const { codigo } = await novaConta(a);
    for (const v of ['1.0.0', '1.1.0-beta.1']) {
      const tgz = join(a.raiz, `p-${v}.tgz`);
      writeFileSync(tgz, tarball({ name: '@ez-ai/empresa', version: v }));
      expect((await admin(a, ['pacote', 'publicar', tgz])).code).toBe(0);
    }
    const repetido = join(a.raiz, 'p-1.0.0.tgz');
    expect((await admin(a, ['pacote', 'publicar', repetido])).err).toContain('já foi publicado');
    const d = deps(a, a.maquinaA);
    await executarLicenca(arg('license', 'activate', '--server', a.url, '--code', codigo), d);
    const token = await tokenDe(a, codigo, a.maquinaA);
    const p = (await (
      await fetch(`${a.url}/npm/@ez-ai%2fempresa`, { headers: { authorization: `Bearer ${token}` } })
    ).json()) as {
      'dist-tags': { latest: string };
      versions: Record<string, { dist: { integrity: string } }>;
    };
    expect(p['dist-tags'].latest).toBe('1.0.0');
    expect(p.versions['1.0.0']?.dist.integrity).toMatch(/^sha512-/);
  });
});

describe('armazém: trava de arquivo', () => {
  it('trava de processo morto é retomada na hora e a trava própria é solta', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ez-ai-trava-'));
    pastas.push(raiz);
    const arquivo = join(raiz, 'licencas.json');
    writeFileSync(`${arquivo}.lock`, '2147483646:abc');
    const armazem = new Armazem(arquivo);
    const inicio = Date.now();
    await armazem.transacao((dados) => armazem.registrar(dados, 'x'));
    expect(Date.now() - inicio).toBeLessThan(2000);
    expect(existsSync(`${arquivo}.lock`)).toBe(false);
    // Erro dentro da transação não grava nada e também solta a trava.
    await expect(
      armazem.transacao(() => {
        throw new Error('falhou');
      }),
    ).rejects.toThrow('falhou');
    expect(existsSync(`${arquivo}.lock`)).toBe(false);
    expect((await armazem.ler()).eventos).toHaveLength(1);
  });

  it('duas transações ao mesmo tempo não perdem atualização', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ez-ai-trava-'));
    pastas.push(raiz);
    const a = new Armazem(join(raiz, 'l.json'));
    const b = new Armazem(join(raiz, 'l.json'));
    await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).transacao((d) => a.registrar(d, `e${i}`))));
    expect((await a.ler()).eventos).toHaveLength(10);
  });
});

describe('cliente HTTP: teto da resposta', () => {
  it('um servidor que manda resposta enorme é cortado', async () => {
    const { createServer } = await import('node:http');
    const s = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('x'.repeat(200_000));
    });
    await new Promise<void>((ok) => s.listen(0, '127.0.0.1', ok));
    servidores.push(s);
    const { port } = s.address() as AddressInfo;
    await expect(chamarServidorDeLicencas(`http://127.0.0.1:${port}`, '/v1/renew', {})).rejects.toThrow(
      /grande demais/,
    );
  });
});
