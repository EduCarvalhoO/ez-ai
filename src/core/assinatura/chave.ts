// Assinatura por chave da empresa (ADR-0050): o mesmo formato de bundle do Sigstore (v0.3, `messageSignature`) com a
// dica de chave pública no lugar do certificado, sem log de transparência. Serve a quem não quer o Sigstore público
// (repositório privado) e não tem um Sigstore próprio. Conferido pelo verificador com a raiz `key` da configuração.
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';

/** Tipos de chave aceitos na assinatura e na raiz `key` (ADR-0050). */
export const TIPOS_DE_CHAVE: readonly string[] = ['ec', 'rsa'];

export const TIPO_DO_BUNDLE = 'application/vnd.dev.sigstore.bundle.v0.3+json';

/**
 * Assina o texto (o hash do pacote, do catálogo ou do relatório) com a chave privada PEM e devolve o bundle JSON. A
 * chave nunca é gravada nem ecoada; só a pública derivada dela vira a dica (`hint`, sha256 da chave pública).
 */
export function assinarComChave(chavePrivadaPem: string, texto: string): string {
  const privada = createPrivateKey(chavePrivadaPem);
  const dado = Buffer.from(texto, 'utf8');
  // O verificador do Sigstore confere mensagem com sha256: só chaves EC (P-256 recomendada) e RSA servem. Ed25519 não.
  if (!TIPOS_DE_CHAVE.includes(privada.asymmetricKeyType ?? '')) {
    throw new Error('use chave EC (P-256) ou RSA; Ed25519 não é aceita pelo verificador do Sigstore');
  }
  const assinatura = sign('sha256', dado, privada);
  const publica = createPublicKey(privada).export({ type: 'spki', format: 'der' });
  const bundle = {
    mediaType: TIPO_DO_BUNDLE,
    verificationMaterial: {
      publicKey: { hint: createHash('sha256').update(publica).digest('hex') },
      tlogEntries: [],
      timestampVerificationData: { rfc3161Timestamps: [] },
    },
    messageSignature: {
      messageDigest: { algorithm: 'SHA2_256', digest: createHash('sha256').update(dado).digest('base64') },
      signature: assinatura.toString('base64'),
    },
  };
  return `${JSON.stringify(bundle, null, 2)}\n`;
}

/** Impressão da chave pública (sha256 do SPKI DER, hex): a mesma `hint` do bundle. Aceita PEM pública ou privada. */
export function impressaoDaChave(pem: string): string {
  const der = createPublicKey(pem).export({ type: 'spki', format: 'der' });
  return `sha256:${createHash('sha256').update(der).digest('hex')}`;
}
