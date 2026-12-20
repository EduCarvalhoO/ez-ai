// Autenticador WebAuthn falso para testes (ADR-0051): gera o par de chaves e responde como o navegador responderia.
import { createHash, generateKeyPairSync, type KeyObject, sign } from 'node:crypto';

export interface Autenticador {
  readonly credentialId: string;
  readonly publica: KeyObject;
  cadastrar(challenge: string, extra?: { origin?: string; flags?: number; tipo?: string }): Record<string, unknown>;
  assinar(
    challenge: string,
    extra?: { origin?: string; flags?: number; rpId?: string; tipo?: string },
  ): Record<string, unknown>;
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export function autenticadorFalso(tipo: 'ec' | 'rsa' = 'ec', id = 'cred-1'): Autenticador {
  const { publicKey, privateKey } =
    tipo === 'ec'
      ? generateKeyPairSync('ec', { namedCurve: 'P-256' })
      : generateKeyPairSync('rsa', { modulusLength: 2048 });
  const credentialId = b64u(id);
  const dados = (rpId: string, flags: number) =>
    Buffer.concat([createHash('sha256').update(rpId).digest(), Buffer.from([flags]), Buffer.from([0, 0, 0, 7])]);
  const cliente = (t: string, challenge: string, origin: string) =>
    JSON.stringify({ type: t, challenge, origin, crossOrigin: false });
  return {
    credentialId,
    publica: publicKey,
    cadastrar(challenge, extra = {}) {
      return {
        credentialId,
        publicKey: b64u(publicKey.export({ format: 'der', type: 'spki' })),
        algorithm: tipo === 'ec' ? -7 : -257,
        clientDataJSON: b64u(
          cliente(extra.tipo ?? 'webauthn.create', challenge, extra.origin ?? 'http://localhost:4321'),
        ),
        authenticatorData: b64u(dados('localhost', extra.flags ?? 0x45)),
      };
    },
    assinar(challenge, extra = {}) {
      const cd = cliente(extra.tipo ?? 'webauthn.get', challenge, extra.origin ?? 'http://localhost:4321');
      const ad = dados(extra.rpId ?? 'localhost', extra.flags ?? 0x05);
      const assinado = Buffer.concat([ad, createHash('sha256').update(cd).digest()]);
      return {
        credentialId,
        authenticatorData: b64u(ad),
        clientDataJSON: b64u(cd),
        signature: b64u(sign('sha256', assinado, tipo === 'ec' ? { key: privateKey, dsaEncoding: 'der' } : privateKey)),
      };
    },
  };
}
