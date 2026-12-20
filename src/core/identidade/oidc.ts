// Login corporativo OIDC (ADR-0051): conferência de um id_token (JWT) contra as chaves públicas do provedor (JWKS).
// Puro: quem busca a configuração e o JWKS na rede é a plataforma. Aceita só RS256 e ES256 (os que todo provedor
// corporativo oferece); "none" e HMAC são recusados, porque deixariam qualquer um forjar o token.
import { createPublicKey, type JsonWebKey, verify } from 'node:crypto';

export interface ChavePublicaJwk extends JsonWebKey {
  readonly kid?: string;
  readonly kty?: string;
  readonly alg?: string;
  readonly use?: string;
}

export interface Jwks {
  readonly keys: readonly ChavePublicaJwk[];
}

export interface IdentidadeOidc {
  readonly issuer: string;
  readonly subject: string;
  readonly email?: string;
  readonly emailVerified?: boolean;
  readonly name?: string;
  readonly expiresAt: string;
}

export interface ExigenciasDoToken {
  readonly issuer: string;
  /** `aud` precisa conter este valor (o client_id do app). */
  readonly audience: string;
  readonly agora: Date;
  /** Folga de relógio aceita, em segundos (padrão 60). */
  readonly folga?: number;
}

const ALGORITMOS = { RS256: 'RSA', ES256: 'EC' } as const;
const BYTES_MAXIMOS_DO_TOKEN = 16 * 1024;

function base64url(parte: string): Buffer {
  if (!/^[A-Za-z0-9_-]*$/.test(parte)) throw new Error('trecho do token fora de base64url');
  return Buffer.from(parte, 'base64url');
}

function json(parte: string): Record<string, unknown> {
  const v: unknown = JSON.parse(base64url(parte).toString('utf8'));
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('trecho do token não é objeto');
  return v as Record<string, unknown>;
}

/** Lê as partes do JWT sem conferir nada (para saber o `kid` antes de buscar a chave). */
export function cabecalhoDoToken(token: string): { readonly alg: string; readonly kid?: string } {
  if (token.length > BYTES_MAXIMOS_DO_TOKEN) throw new Error('token grande demais');
  const [h] = token.split('.');
  const cab = json(h ?? '');
  if (typeof cab.alg !== 'string') throw new Error('token sem "alg"');
  return { alg: cab.alg, ...(typeof cab.kid === 'string' ? { kid: cab.kid } : {}) };
}

/** Confere assinatura, emissor, público e validade. Lança com o motivo; devolve a identidade conferida. */
export function conferirIdToken(token: string, jwks: Jwks, e: ExigenciasDoToken): IdentidadeOidc {
  if (token.length > BYTES_MAXIMOS_DO_TOKEN) throw new Error('token grande demais');
  const partes = token.split('.');
  if (partes.length !== 3) throw new Error('token não é um JWT (três partes)');
  const [h = '', c = '', s = ''] = partes;
  const cab = json(h);
  const alg = cab.alg;
  if (alg !== 'RS256' && alg !== 'ES256') throw new Error(`algoritmo do token recusado: ${String(alg)}`);
  const kid = typeof cab.kid === 'string' ? cab.kid : undefined;
  const candidatas = jwks.keys.filter(
    (k) =>
      k.kty === ALGORITMOS[alg] &&
      (k.use === undefined || k.use === 'sig') &&
      (k.alg === undefined || k.alg === alg) &&
      (kid === undefined || k.kid === kid),
  );
  if (candidatas.length === 0) throw new Error('nenhuma chave do provedor confere com o token (kid/alg)');
  const assinatura = base64url(s);
  const dados = Buffer.from(`${h}.${c}`);
  const valida = candidatas.some((k) => {
    try {
      const chave = createPublicKey({ key: k as JsonWebKey, format: 'jwk' });
      if (alg === 'ES256' && chave.asymmetricKeyDetails?.namedCurve !== 'prime256v1') return false;
      return verify('sha256', dados, alg === 'ES256' ? { key: chave, dsaEncoding: 'ieee-p1363' } : chave, assinatura);
    } catch {
      return false;
    }
  });
  if (!valida) throw new Error('assinatura do token não confere');
  const r = json(c);
  if (r.iss !== e.issuer) throw new Error('emissor (iss) do token diferente do provedor configurado');
  const aud = Array.isArray(r.aud) ? r.aud : [r.aud];
  if (!aud.includes(e.audience)) throw new Error('o token não é para este app (aud)');
  if (Array.isArray(r.aud) && r.aud.length > 1 && r.azp !== undefined && r.azp !== e.audience)
    throw new Error('o token foi emitido para outro app (azp)');
  const agora = Math.floor(e.agora.getTime() / 1000);
  const folga = e.folga ?? 60;
  if (typeof r.exp !== 'number' || r.exp + folga < agora) throw new Error('token expirado; faça "ez-ai login" de novo');
  if (typeof r.nbf === 'number' && r.nbf - folga > agora) throw new Error('token ainda não vale (nbf)');
  if (typeof r.iat === 'number' && r.iat - folga > agora) throw new Error('token emitido no futuro (iat)');
  if (typeof r.sub !== 'string' || r.sub === '' || r.sub.length > 255) throw new Error('token sem "sub"');
  return {
    issuer: e.issuer,
    subject: r.sub,
    ...(typeof r.email === 'string' && r.email.length <= 320 ? { email: r.email.toLowerCase() } : {}),
    ...(typeof r.email_verified === 'boolean' ? { emailVerified: r.email_verified } : {}),
    ...(typeof r.name === 'string' ? { name: r.name.slice(0, 200) } : {}),
    expiresAt: new Date(r.exp * 1000).toISOString(),
  };
}

/** Confere um JWKS lido da rede (formato, tamanho) antes de usar. */
export function validarJwks(v: unknown): Jwks {
  const keys = (v as { keys?: unknown })?.keys;
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > 50)
    throw new Error('JWKS do provedor fora do formato');
  return { keys: keys.filter((k): k is ChavePublicaJwk => typeof k === 'object' && k !== null) };
}

/** E-mail aceito por uma lista de domínios (`empresa.com`) ou e-mails exatos. Lista vazia não aceita ninguém. */
export function emailPermitido(email: string | undefined, permitidos: readonly string[]): boolean {
  if (email === undefined || email.split('@').length !== 2) return false;
  const e = email.toLowerCase();
  const dominio = e.split('@')[1];
  return permitidos.some((p) => {
    const x = p.toLowerCase();
    return x.includes('@') ? x === e : dominio === x;
  });
}
