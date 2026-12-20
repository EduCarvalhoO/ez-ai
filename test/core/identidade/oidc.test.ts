import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { conferirIdToken, emailPermitido, validarJwks } from '../../../src/core/index.js';

const b64 = (v: unknown) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

function emitirToken(
  chave: KeyObject,
  alg: 'RS256' | 'ES256',
  claims: Record<string, unknown>,
  kid = 'k1',
): string {
  const cab = b64({ alg, kid, typ: 'JWT' });
  const corpo = b64(claims);
  const assinatura = sign(
    'sha256',
    Buffer.from(`${cab}.${corpo}`),
    alg === 'ES256' ? { key: chave, dsaEncoding: 'ieee-p1363' } : chave,
  );
  return `${cab}.${corpo}.${assinatura.toString('base64url')}`;
}

const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const jwks = validarJwks({
  keys: [
    { ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' },
    { ...ec.publicKey.export({ format: 'jwk' }), kid: 'k2' },
  ],
});
const agora = new Date('2026-12-20T12:00:00Z');
const seg = Math.floor(agora.getTime() / 1000);
const claims = {
  iss: 'https://login.empresa.com',
  aud: 'ez-ai',
  sub: 'u1',
  email: 'Ana@Empresa.com',
  email_verified: true,
  exp: seg + 600,
  iat: seg,
};
const exige = { issuer: 'https://login.empresa.com', audience: 'ez-ai', agora };

describe('OIDC: conferência do id_token', () => {
  it('aceita RS256 e ES256 do provedor e devolve a identidade', () => {
    expect(conferirIdToken(emitirToken(rsa.privateKey, 'RS256', claims), jwks, exige)).toMatchObject({
      subject: 'u1',
      email: 'ana@empresa.com',
      emailVerified: true,
    });
    expect(conferirIdToken(emitirToken(ec.privateKey, 'ES256', claims, 'k2'), jwks, exige).subject).toBe('u1');
  });

  it('recusa emissor, público, validade, algoritmo, chave e assinatura errados', () => {
    const t = (c: object, alg: 'RS256' | 'ES256' = 'RS256', kid = 'k1') =>
      emitirToken(alg === 'RS256' ? rsa.privateKey : ec.privateKey, alg, { ...claims, ...c }, kid);
    expect(() => conferirIdToken(t({ iss: 'https://outro' }), jwks, exige)).toThrow(/iss/);
    expect(() => conferirIdToken(t({ aud: 'outro' }), jwks, exige)).toThrow(/aud/);
    expect(() => conferirIdToken(t({ aud: ['ez-ai', 'x'], azp: 'x' }), jwks, exige)).toThrow(/azp/);
    expect(() => conferirIdToken(t({ exp: seg - 3600 }), jwks, exige)).toThrow(/expirado/);
    expect(() => conferirIdToken(t({ nbf: seg + 3600 }), jwks, exige)).toThrow(/nbf/);
    expect(() => conferirIdToken(t({ iat: seg + 3600 }), jwks, exige)).toThrow(/iat/);
    expect(() => conferirIdToken(t({ sub: '' }), jwks, exige)).toThrow(/sub/);
    expect(() => conferirIdToken(t({}, 'RS256', 'k9'), jwks, exige)).toThrow(/nenhuma chave/);
    const outra = generateKeyPairSync('rsa', { modulusLength: 2048 });
    expect(() => conferirIdToken(emitirToken(outra.privateKey, 'RS256', claims), jwks, exige)).toThrow(/assinatura/);
    const none = `${b64({ alg: 'none' })}.${b64(claims)}.`;
    expect(() => conferirIdToken(none, jwks, exige)).toThrow(/algoritmo/);
    const hs = `${b64({ alg: 'HS256' })}.${b64(claims)}.abc`;
    expect(() => conferirIdToken(hs, jwks, exige)).toThrow(/algoritmo/);
    expect(() => conferirIdToken('a.b', jwks, exige)).toThrow(/três partes/);
    expect(() => conferirIdToken('x'.repeat(20_000), jwks, exige)).toThrow(/grande/);
  });

  it('JWKS e lista de e-mails', () => {
    expect(() => validarJwks({})).toThrow();
    expect(() => validarJwks({ keys: [] })).toThrow();
    expect(emailPermitido('ana@empresa.com', ['empresa.com'])).toBe(true);
    expect(emailPermitido('ana@empresa.com.evil', ['empresa.com'])).toBe(false);
    expect(emailPermitido('bob@x.com', ['BOB@x.com'])).toBe(true);
    expect(emailPermitido(undefined, ['empresa.com'])).toBe(false);
    expect(emailPermitido('a@b.com', [])).toBe(false);
  });
});
