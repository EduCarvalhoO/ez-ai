// Servidor de licenças do ez-ai (ADR-0053): ativação, renovação, webhook de pagamento (Efí Pix) e registro privado.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Armazem } from './armazem.js';
import type { ConfigDoServidor } from './config.js';
import { criarRegistro } from './registro.js';
import {
  ativar,
  autorizarRegistro,
  confirmarPix,
  desativar,
  type Emissor,
  type PixConfirmado,
  type Resultado,
  renovar,
} from './regras.js';

const LIMITE_DO_CORPO = 65_536;
const JANELA_MS = 60_000;

export interface OpcoesDoServidor {
  readonly armazem: Armazem;
  readonly config: ConfigDoServidor;
  readonly chavePrivadaPem: string;
  readonly agora?: () => Date;
}

function responder(res: ServerResponse, status: number, corpo: unknown, tipo = 'application/json'): void {
  const bytes = Buffer.isBuffer(corpo) ? corpo : Buffer.from(JSON.stringify(corpo), 'utf8');
  res.writeHead(status, {
    'content-type': tipo,
    'content-length': bytes.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(bytes);
}

function lerCorpo(req: IncomingMessage): Promise<unknown> {
  return new Promise((ok, falha) => {
    const partes: Buffer[] = [];
    let total = 0;
    req.on('data', (p: Buffer) => {
      total += p.length;
      if (total > LIMITE_DO_CORPO) {
        falha(new Error('corpo grande demais'));
        req.pause();
        return;
      }
      partes.push(p);
    });
    req.on('end', () => {
      try {
        ok(partes.length === 0 ? {} : JSON.parse(Buffer.concat(partes).toString('utf8')));
      } catch {
        falha(new Error('JSON inválido'));
      }
    });
    req.on('error', falha);
  });
}

function iguais(a: string, b: string): boolean {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}

/** Lê o Pix do corpo da Efí: `{ pix: [{ txid, endToEndId, valor }] }`. Item mal formado é descartado. */
export function lerPixDaEfi(corpo: unknown): PixConfirmado[] {
  if (typeof corpo !== 'object' || corpo === null || !('pix' in corpo) || !Array.isArray(corpo.pix)) return [];
  const saida: PixConfirmado[] = [];
  for (const item of corpo.pix as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const { txid, endToEndId, valor } = item as Record<string, unknown>;
    if (typeof txid === 'string' && txid.length <= 100 && typeof endToEndId === 'string' && endToEndId.length <= 100) {
      saida.push({
        txid,
        endToEndId,
        ...(typeof valor === 'string' || typeof valor === 'number' ? { valor: String(valor) } : {}),
      });
    }
  }
  return saida;
}

export function criarServidorDeLicencas(o: OpcoesDoServidor): Server {
  const agora = o.agora ?? (() => new Date());
  const emissor: Emissor = { chavePrivadaPem: o.chavePrivadaPem, config: o.config, agora };
  const registro = criarRegistro(join(o.config.dados, 'pacotes'), o.config.pacote, o.config.urlPublica);
  const janelas = new Map<string, { n: number; fim: number }>();

  function ipDe(req: IncomingMessage): string {
    if (o.config.confiarNoProxy) {
      const ultimo = String(req.headers['x-forwarded-for'] ?? '')
        .split(',')
        .pop()
        ?.trim();
      if (ultimo) return ultimo;
    }
    return req.socket.remoteAddress ?? 'desconhecido';
  }

  function dentroDoLimite(ip: string, limite: number): boolean {
    const t = agora().getTime();
    const j = janelas.get(ip);
    if (j === undefined || j.fim <= t) {
      if (janelas.size > 10_000) janelas.clear();
      janelas.set(ip, { n: 1, fim: t + JANELA_MS });
      return true;
    }
    j.n++;
    return j.n <= limite;
  }

  function mandar(res: ServerResponse, r: Resultado<object>): void {
    if (r.ok) responder(res, 200, r.valor);
    else responder(res, r.status, { erro: r.erro });
  }

  async function rotaDaApi(req: IncomingMessage, res: ServerResponse, caminho: string): Promise<void> {
    if (!dentroDoLimite(`api:${ipDe(req)}`, o.config.limitePorMinuto)) {
      responder(res, 429, { erro: 'muitos pedidos; espere um minuto' });
      return;
    }
    const corpo = (await lerCorpo(req)) as Record<string, unknown>;
    if (typeof corpo !== 'object' || corpo === null || Array.isArray(corpo)) {
      responder(res, 400, { erro: 'pedido inválido' });
      return;
    }
    const r = await o.armazem.transacao((dados) => {
      if (caminho === '/v1/activate')
        return ativar(o.armazem, dados, emissor, corpo as { codigo: unknown; maquina: unknown; nome: unknown });
      if (caminho === '/v1/renew') return renovar(o.armazem, dados, emissor, corpo.licenca);
      return desativar(o.armazem, dados, emissor, corpo.licenca);
    });
    mandar(res, r);
  }

  async function rotaDaEfi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const { segredoDoWebhook, ipsPermitidos } = o.config.efi;
    if (!dentroDoLimite(`efi:${ipDe(req)}`, o.config.limitePorMinuto * 10)) {
      responder(res, 429, { erro: 'muitos pedidos' });
      return;
    }
    const hmac = url.searchParams.get('hmac') ?? '';
    // Webhook desligado (sem segredo) ou segredo errado: 404, sem dizer qual dos dois.
    if (segredoDoWebhook === '' || !iguais(hmac, segredoDoWebhook)) {
      responder(res, 404, { erro: 'não encontrado' });
      return;
    }
    if (ipsPermitidos.length > 0 && !ipsPermitidos.includes(ipDe(req))) {
      responder(res, 403, { erro: 'origem não permitida' });
      return;
    }
    const pix = lerPixDaEfi(await lerCorpo(req));
    if (pix.length > 0) {
      await o.armazem.transacao((dados) => confirmarPix(o.armazem, dados, emissor, pix));
    }
    // 2xx sempre que autenticado e legível: a Efí só repete o que não recebe 2xx.
    responder(res, 200, { ok: true });
  }

  async function rotaDoRegistro(req: IncomingMessage, res: ServerResponse, caminho: string): Promise<void> {
    if (!dentroDoLimite(`npm:${ipDe(req)}`, o.config.limitePorMinuto * 10)) {
      responder(res, 429, { erro: 'muitos pedidos' });
      return;
    }
    const auth = String(req.headers.authorization ?? '');
    const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
    const dados = await o.armazem.ler();
    const aut = token === undefined ? undefined : autorizarRegistro(dados, emissor, token);
    if (aut === undefined || !aut.ok) {
      res.setHeader('www-authenticate', 'Bearer realm="ez-ai"');
      responder(res, aut && !aut.ok && aut.status !== 403 ? aut.status : 401, {
        erro: aut && !aut.ok ? aut.erro : 'licença necessária (npm: _authToken)',
      });
      return;
    }
    let nome: string;
    try {
      nome = decodeURIComponent(caminho.slice('/npm/'.length));
    } catch {
      responder(res, 404, { erro: 'não encontrado' });
      return;
    }
    const curto = o.config.pacote.split('/').pop() ?? o.config.pacote;
    if (nome === o.config.pacote) {
      const p = await registro.packument();
      if (p === undefined) responder(res, 404, { erro: 'sem versões publicadas' });
      else responder(res, 200, p);
      return;
    }
    const entrada = `${o.config.pacote}/-/${curto}-`;
    const versao =
      nome.startsWith(entrada) && nome.endsWith('.tgz') ? nome.slice(entrada.length, -'.tgz'.length) : undefined;
    const bytes = versao === undefined ? undefined : await registro.tarball(versao);
    if (bytes === undefined) responder(res, 404, { erro: 'não encontrado' });
    else responder(res, 200, bytes, 'application/octet-stream');
  }

  const servidor = createServer((req, res) => {
    const tratar = async (): Promise<void> => {
      const url = new URL(req.url ?? '/', 'http://local');
      const { pathname } = url;
      if (req.method === 'GET' && pathname === '/healthz') return responder(res, 200, { ok: true });
      if (
        req.method === 'POST' &&
        (pathname === '/v1/activate' || pathname === '/v1/renew' || pathname === '/v1/deactivate')
      ) {
        return rotaDaApi(req, res, pathname);
      }
      if (req.method === 'POST' && (pathname === '/webhook/efi' || pathname === '/webhook/efi/pix')) {
        return rotaDaEfi(req, res, url);
      }
      if (req.method === 'GET' && pathname.startsWith('/npm/')) return rotaDoRegistro(req, res, pathname);
      return responder(res, 404, { erro: 'não encontrado' });
    };
    tratar().catch((e: unknown) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const msg = e instanceof Error ? e.message : '';
      const grande = msg === 'corpo grande demais';
      const ruim = msg === 'JSON inválido' || grande;
      // Erro interno nunca vaza detalhe para fora; o motivo vai para o log do processo.
      if (!ruim) process.stderr.write(`erro interno: ${msg}\n`);
      res.setHeader('connection', 'close');
      responder(res, grande ? 413 : ruim ? 400 : 500, { erro: ruim ? msg : 'erro interno' });
    });
  });
  servidor.requestTimeout = 15_000;
  servidor.headersTimeout = 10_000;
  servidor.maxHeadersCount = 50;
  return servidor;
}
