// Porta HTTP(S) do servidor do hub (ADR-0051). Abre o socket, lê o pedido com limites, confere quem é (token do
// servidor ou id_token OIDC, pelo JWKS do provedor) e entrega ao núcleo. Fora do loopback só com TLS: o token não
// trafega em texto aberto pela rede da empresa.
import { readFileSync } from 'node:fs';
import { createServer as criarHttp, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as criarHttps } from 'node:https';
import {
  atenderNoHub,
  type ConfiguracaoDoServidorDoHub,
  type Credencial,
  credencialPorToken,
  type PapelNoServidor,
} from '../core/comandos/servidor-do-hub.js';
import type { ContextoDoHub } from '../core/comandos/hub.js';
import { conferirIdToken, emailPermitido, type Jwks } from '../core/identidade/oidc.js';
import { criarLeitorDeJwks } from './oidc.js';

export interface OpcoesDoServidorDoHub {
  readonly hub: ContextoDoHub;
  readonly config: ConfiguracaoDoServidorDoHub;
  readonly host: string;
  readonly porta: number;
  readonly certificado?: string;
  readonly chave?: string;
  /** Injetável para teste; padrão: busca o JWKS do provedor da configuração. */
  readonly jwks?: () => Promise<Jwks>;
  readonly registrar?: (linha: string) => void;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);
const BYTES_MAXIMOS = 5 * 1024 * 1024;

function lerCorpo(req: IncomingMessage): Promise<string | undefined> {
  return new Promise((resolver, rejeitar) => {
    let total = 0;
    const partes: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > BYTES_MAXIMOS) {
        resolver(undefined);
        req.destroy();
        return;
      }
      partes.push(c);
    });
    req.on('end', () => {
      try {
        resolver(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(partes)));
      } catch {
        rejeitar(new Error('corpo não é UTF-8'));
      }
    });
    req.on('error', rejeitar);
  });
}

/** Token do pedido: Bearer (CLI) ou senha do Basic (navegador abrindo o painel). */
export function tokenDoPedido(autorizacao: string | undefined): string | undefined {
  if (!autorizacao) return undefined;
  const bearer = /^Bearer ([A-Za-z0-9._~+/=-]{8,16384})$/.exec(autorizacao);
  if (bearer) return bearer[1];
  const basic = /^Basic ([A-Za-z0-9+/=]{4,4096})$/.exec(autorizacao);
  if (!basic) return undefined;
  const texto = Buffer.from(basic[1] ?? '', 'base64').toString('utf8');
  const i = texto.indexOf(':');
  return i >= 0 && texto.length - i > 8 ? texto.slice(i + 1) : undefined;
}

export function criarConferenciaDeCredencial(
  config: ConfiguracaoDoServidorDoHub,
  jwks: (() => Promise<Jwks>) | undefined,
): (token: string | undefined) => Promise<Credencial | undefined> {
  const oidc = config.oidc;
  const leitor = jwks ?? (oidc ? criarLeitorDeJwks(oidc.issuer) : undefined);
  return async (token) => {
    if (token === undefined) return undefined;
    const porToken = credencialPorToken(token, config);
    if (porToken) return porToken;
    if (!oidc || !leitor || token.split('.').length !== 3) return undefined;
    try {
      const id = conferirIdToken(token, await leitor(), {
        issuer: oidc.issuer,
        audience: oidc.audience,
        agora: new Date(),
      });
      // E-mail só vale como identidade corporativa se o provedor diz que o verificou (ausente = não verificado).
      if (id.emailVerified !== true) return undefined;
      const roles: PapelNoServidor[] = [];
      if (emailPermitido(id.email, oidc.shippers)) roles.push('ship');
      if (emailPermitido(id.email, oidc.viewers)) roles.push('view');
      if (roles.length === 0) return undefined;
      return { method: 'oidc', subject: id.subject, ...(id.email ? { email: id.email } : {}), roles };
    } catch {
      return undefined;
    }
  };
}

export function iniciarServidorDoHub(o: OpcoesDoServidorDoHub): Promise<Server> {
  const tls = o.certificado !== undefined && o.chave !== undefined;
  if (!tls && !LOOPBACK.has(o.host)) {
    return Promise.reject(
      new Error(
        'fora do loopback, o servidor do hub só sobe com TLS (--tls-cert e --tls-key) ou atrás de um proxy HTTPS na mesma máquina',
      ),
    );
  }
  const conferir = criarConferenciaDeCredencial(o.config, o.jwks);
  const registrar = o.registrar ?? (() => undefined);
  const tratar = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('cache-control', 'no-store');
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-frame-options', 'DENY');
    res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    if (tls) res.setHeader('strict-transport-security', 'max-age=31536000');
    try {
      const url = new URL(req.url ?? '/', 'http://hub.invalid');
      // Autentica antes de ler o corpo: pedido anônimo ou sem papel de envio não ocupa memória.
      const quem = await conferir(tokenDoPedido(req.headers.authorization));
      if (req.method === 'PUT' && !quem?.roles.includes('ship')) {
        res
          .writeHead(quem ? 403 : 401, { 'content-type': 'application/json', connection: 'close' })
          .end('{"error":"sem permissão de envio"}\n');
        // `connection: close` fecha a conexão depois que a resposta sai, sem ler o corpo (destruir antes cortava a resposta).
        return;
      }
      const corpo = req.method === 'PUT' ? await lerCorpo(req) : undefined;
      if (req.method === 'PUT' && corpo === undefined) {
        res.writeHead(413, { 'content-type': 'application/json' }).end('{"error":"corpo grande demais"}\n');
        return;
      }
      const r = await atenderNoHub(
        o.hub,
        {
          method: req.method ?? 'GET',
          rota: url.pathname,
          parametros: url.searchParams,
          ...(corpo !== undefined ? { corpo } : {}),
        },
        quem,
      );
      const cab: Record<string, string> = { 'content-type': r.tipo };
      if (r.status === 401 && url.pathname === '/dashboard')
        cab['www-authenticate'] = 'Basic realm="ez-ai hub", charset="UTF-8"';
      res.writeHead(r.status, cab).end(r.corpo);
      registrar(
        `${new Date().toISOString()} ${req.method} ${url.pathname} ${r.status} ${quem ? `${quem.method}:${quem.email ?? quem.subject}` : 'anônimo'}`,
      );
    } catch (e: unknown) {
      if (!res.headersSent)
        res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":"erro interno"}\n');
      registrar(`erro: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const servidor: Server = tls
    ? criarHttps(
        { cert: readFileSync(o.certificado as string), key: readFileSync(o.chave as string), minVersion: 'TLSv1.2' },
        tratar,
      )
    : criarHttp(tratar);
  servidor.requestTimeout = 60_000;
  servidor.headersTimeout = 15_000;
  servidor.maxHeadersCount = 50;
  servidor.maxConnections = 256;
  return new Promise((resolver, rejeitar) => {
    servidor.once('error', rejeitar);
    servidor.listen(o.porta, o.host, () => resolver(servidor));
  });
}
