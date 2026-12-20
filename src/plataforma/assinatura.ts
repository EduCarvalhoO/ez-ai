// Verificador Sigstore (ADR-0035). Só confere um bundle contra a raiz de confiança fixada no código: sem rede,
// sem TUF, sem assinar. O artefato assinado é o hash do conteúdo do pacote (texto `sha256:<hex>`).
import { createPublicKey } from 'node:crypto';
import type { Verifier } from '@sigstore/verify';
import { type PedidoDeVerificacao, TIPOS_DE_CHAVE, type VerificadorDeAssinatura } from '../core/index.js';
import { RAIZ_DE_CONFIANCA_JSON } from './raiz-de-confianca.js';

export interface OpcoesDoVerificador {
  /** Só para teste: troca a raiz de confiança fixada. */
  readonly raiz?: string;
}

const escaparRegex = (texto: string): string => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Regex da identidade do certificado. O dono e o repositorio do GitHub nao diferenciam maiusculas de minusculas (o
 * certificado traz a grafia real, ex. "EduCarvalhoO", e a configuracao pode estar em minuscula); ja o arquivo do
 * workflow e a tag diferenciam. Por isso so a parte ate "/.github/workflows/" ignora a caixa, e o resto e exato.
 */
export const regexDaIdentidade = (identidade: string): string => {
  const marca = '/.github/workflows/';
  const i = identidade.indexOf(marca);
  const sensivel = i < 0 ? identidade : identidade.slice(i);
  const insensivel = i < 0 ? '' : identidade.slice(0, i);
  const semCaixa = [...insensivel]
    .map((c) => (c.toLowerCase() !== c.toUpperCase() ? `[${c.toLowerCase()}${c.toUpperCase()}]` : escaparRegex(c)))
    .join('');
  return `^${semCaixa}${escaparRegex(sensivel)}$`;
};

// Extensão Fulcio "Source Repository Identifier": o valor é um UTF8String DER (tag 0x0c, tamanho, dígitos ASCII).
const OID_ID_DO_REPOSITORIO = [1, 3, 6, 1, 4, 1, 57264, 1, 15];

/** O par OID/valor que o certificado precisa carregar para o ID dado (só dígitos, até 20: tamanho cabe em 1 byte). */
export function oidDoRepositorio(id: string): { oid: { id: number[] }; value: Buffer } {
  if (!/^[1-9][0-9]{0,19}$/.test(id)) throw new Error('ID de repositório inválido');
  return {
    oid: { id: OID_ID_DO_REPOSITORIO },
    value: Buffer.concat([Buffer.from([0x0c, id.length]), Buffer.from(id, 'ascii')]),
  };
}

// Extensão Fulcio "Source Repository Digest": o SHA do commit que o workflow rodou (40 hex), também UTF8String DER.
export function oidDoCommit(commit: string): { oid: { id: number[] }; value: Buffer } {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error('commit inválido');
  return {
    oid: { id: [1, 3, 6, 1, 4, 1, 57264, 1, 13] },
    value: Buffer.concat([Buffer.from([0x0c, commit.length]), Buffer.from(commit, 'ascii')]),
  };
}

// Raiz vazia (sem CA, logs nem TSA): só a chave da empresa conta. Uma assinatura com certificado não fecha a cadeia.
const RAIZ_SO_CHAVE = JSON.stringify({
  mediaType: 'application/vnd.dev.sigstore.trustedroot+json;version=0.1',
  tlogs: [],
  certificateAuthorities: [],
  ctlogs: [],
  timestampAuthorities: [],
});

export function criarVerificadorSigstore(o: OpcoesDoVerificador = {}): VerificadorDeAssinatura {
  // Um verificador por raiz (pelo conteúdo): a pública fixada no código e as da empresa, lidas de `.harness/trust/`.
  const cache = new Map<string, Verifier>();
  // As bibliotecas carregam só quando há o que verificar: o @sigstore/verify pede Node >= 22.22.2, e num Node mais
  // antigo a importação falha aqui dentro (vira recusa) em vez de derrubar a CLI inteira.
  const obter = async (raiz: PedidoDeVerificacao['raiz']) => {
    const { bundleFromJSON } = await import('@sigstore/bundle');
    const verify = await import('@sigstore/verify');
    // O JSON da raiz traz bytes em base64; o verificador espera a mensagem protobuf com Buffers e datas.
    const { TrustedRoot } = await import('@sigstore/protobuf-specs');
    const chave = raiz ? `${raiz.kind}:${raiz.conteudo}` : 'publica';
    let v = cache.get(chave);
    if (!v) {
      if (raiz?.kind === 'key') {
        const publica = createPublicKey(raiz.conteudo);
        if (publica.type !== 'public') throw new Error('a raiz de chave precisa ser uma chave PÚBLICA (PEM)');
        if (!TIPOS_DE_CHAVE.includes(publica.asymmetricKeyType ?? '')) {
          throw new Error('a raiz de chave precisa ser EC (P-256) ou RSA');
        }
        // Chave da empresa sem log de transparência nem carimbo de tempo: a assinatura vale pela chave só.
        v = new verify.Verifier(
          verify.toTrustMaterial(TrustedRoot.fromJSON(JSON.parse(RAIZ_SO_CHAVE)), () => ({
            publicKey: publica,
            validFor: () => true,
          })),
          { tlogThreshold: 0, ctlogThreshold: 0, timestampThreshold: 0 },
        );
      } else {
        const json = raiz?.kind === 'sigstore' ? raiz.conteudo : (o.raiz ?? RAIZ_DE_CONFIANCA_JSON);
        v = new verify.Verifier(verify.toTrustMaterial(TrustedRoot.fromJSON(JSON.parse(json))));
      }
      cache.set(chave, v);
    }
    return { bundleFromJSON, toSignedEntity: verify.toSignedEntity, verificador: v };
  };
  return {
    async verificar(pedido: PedidoDeVerificacao) {
      try {
        const { bundleFromJSON, toSignedEntity, verificador: v } = await obter(pedido.raiz);
        const bundle = bundleFromJSON(JSON.parse(pedido.bundle));
        // Só assinatura de mensagem: um envelope DSSE (atestação in-toto) é verificado pelo próprio payload e não pelo
        // artefato, então valeria para qualquer conteúdo (revisão de segurança da Sprint 32).
        if (bundle.content.$case !== 'messageSignature')
          throw new Error('o bundle não é assinatura de mensagem (DSSE recusado)');
        const entidade = toSignedEntity(bundle, Buffer.from(pedido.artefato, 'utf8'));
        if (pedido.raiz?.kind === 'key') {
          // Só bundle de chave (dica de chave pública), nunca certificado: a política de identidade não se aplica.
          if (bundle.verificationMaterial.content.$case !== 'publicKey') throw new Error('o bundle não é de chave');
          v.verify(entidade);
          return { ok: true as const };
        }
        // Identidade e emissor exatos (sem regex): o certificado precisa ser do workflow esperado.
        v.verify(entidade, {
          // O @sigstore/verify trata o valor como regex sem âncora: escapa e ancora para valer só a identidade inteira.
          subjectAlternativeName: regexDaIdentidade(pedido.identity),
          extensions: { issuer: pedido.issuer },
          ...(pedido.idDoRepositorio !== undefined || pedido.commit !== undefined
            ? {
                oids: [
                  ...(pedido.idDoRepositorio !== undefined ? [oidDoRepositorio(pedido.idDoRepositorio)] : []),
                  ...(pedido.commit !== undefined ? [oidDoCommit(pedido.commit)] : []),
                ],
              }
            : {}),
        });
        return { ok: true as const };
      } catch (erro: unknown) {
        return { ok: false as const, reason: erro instanceof Error ? erro.message.slice(0, 300) : 'bundle recusado' };
      }
    },
  };
}
