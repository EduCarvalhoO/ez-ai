// Aprovação de G1/G3 com chave fora do computador (ADR-0051): WebAuthn, o padrão das chaves físicas (YubiKey etc.) e
// das passkeys do celular. A chave privada nunca sai do dispositivo, e cada assinatura exige presença e verificação
// da pessoa (toque, PIN ou biometria): um agente na mesma máquina pode pedir, mas não consegue assinar sozinho.
// Puro: a plataforma serve a página local que fala com o navegador; aqui só se confere o que voltou.
import { createHash, createPublicKey, type KeyObject, verify } from 'node:crypto';
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import type { ErroDeContrato, Resultado } from '../contratos/resultado.js';
import { procurarInvisiveis } from '../manifesto/manifesto.js';

export const CAMINHO_DAS_CHAVES = '.harness/approver-keys.json';
/** A página local roda em http://localhost:<porta>; o rpId do WebAuthn é o host, sem a porta. */
export const RP_ID = 'localhost';
const ORIGEM = /^http:\/\/localhost:\d{1,5}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;
const ID_DA_CHAVE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}$/;
/** COSE: -7 = ES256 (EC P-256), -257 = RS256. */
export const ALGORITMOS_ACEITOS = [-7, -257] as const;

export interface ChaveDeAprovador {
  readonly id: string;
  /** Quem é a pessoa (e-mail corporativo; o mesmo do login OIDC quando houver). */
  readonly owner: string;
  readonly credentialId: string;
  /** Chave pública SPKI (DER) em base64. */
  readonly publicKey: string;
  readonly algorithm: (typeof ALGORITMOS_ACEITOS)[number];
  readonly addedAt: string;
}

export interface ChavesDeAprovadores {
  readonly keysVersion: 0;
  readonly keys: readonly ChaveDeAprovador[];
}

type Json = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export function validarChaves(texto: string): Resultado<ChavesDeAprovadores> {
  const lido = lerJsonSeguro(texto, { bytes: 256 * 1024, profundidade: 4 });
  if (!lido.ok) return lido;
  const d = lido.valor;
  const erros: ErroDeContrato[] = [];
  procurarInvisiveis(d, '', erros);
  const falha = (caminho: string, mensagem: string) => erros.push({ caminho, rule: 'approver-keys', mensagem });
  if (!ehObjeto(d) || d.keysVersion !== 0 || !Array.isArray(d.keys) || d.keys.length > 200) {
    return {
      ok: false,
      erros: [{ caminho: '', rule: 'approver-keys', mensagem: '{"keysVersion": 0, "keys": [...]} (até 200)' }],
    };
  }
  const chaves: ChaveDeAprovador[] = [];
  const vistos = new Set<string>();
  for (const [i, k] of d.keys.entries()) {
    const c = `/keys/${i}`;
    if (!ehObjeto(k)) {
      falha(c, 'cada chave é um objeto');
      continue;
    }
    for (const campo of Object.keys(k))
      if (!['id', 'owner', 'credentialId', 'publicKey', 'algorithm', 'addedAt'].includes(campo))
        falha(`${c}/${campo}`, 'campo desconhecido');
    const ok =
      typeof k.id === 'string' &&
      ID_DA_CHAVE.test(k.id) &&
      typeof k.owner === 'string' &&
      EMAIL.test(k.owner) &&
      typeof k.credentialId === 'string' &&
      B64URL.test(k.credentialId) &&
      k.credentialId.length <= 1400 &&
      typeof k.publicKey === 'string' &&
      /^[A-Za-z0-9+/=]{40,2000}$/.test(k.publicKey) &&
      (k.algorithm === -7 || k.algorithm === -257) &&
      typeof k.addedAt === 'string';
    if (!ok) {
      falha(c, 'id, owner (e-mail), credentialId, publicKey (SPKI base64), algorithm (-7 ou -257) e addedAt');
      continue;
    }
    if (vistos.has(k.id as string) || vistos.has(`cred:${k.credentialId}`)) falha(c, 'id ou credentialId repetido');
    vistos.add(k.id as string);
    vistos.add(`cred:${k.credentialId}`);
    try {
      chavePublica(k.publicKey as string, k.algorithm as -7 | -257);
    } catch (e: unknown) {
      falha(`${c}/publicKey`, e instanceof Error ? e.message : 'chave inválida');
      continue;
    }
    chaves.push(k as unknown as ChaveDeAprovador);
  }
  if (erros.length > 0) return { ok: false, erros };
  return { ok: true, valor: { keysVersion: 0, keys: chaves } };
}

export const serializarChaves = (c: ChavesDeAprovadores): string => `${JSON.stringify(c, null, 2)}\n`;

/** Abre a chave pública e confere o tipo: EC só P-256; RSA de 2048 bits ou mais. */
export function chavePublica(spkiBase64: string, alg: -7 | -257): KeyObject {
  const chave = createPublicKey({ key: Buffer.from(spkiBase64, 'base64'), format: 'der', type: 'spki' });
  if (alg === -7 && (chave.asymmetricKeyType !== 'ec' || chave.asymmetricKeyDetails?.namedCurve !== 'prime256v1'))
    throw new Error('algoritmo -7 exige chave EC P-256');
  if (alg === -257 && (chave.asymmetricKeyType !== 'rsa' || (chave.asymmetricKeyDetails?.modulusLength ?? 0) < 2048))
    throw new Error('algoritmo -257 exige RSA de 2048 bits ou mais');
  return chave;
}

/** O que a assinatura prende: a posição exata no log (cabeça), o item, o gate e o resultado. Sem reuso possível. */
export function desafioDoGate(cabeca: string | null, item: string, step: string, result: string): string {
  return createHash('sha256')
    .update(`ez-ai/gate-approval/v0\n${cabeca ?? 'null'}\n${item}\n${step}\n${result}`)
    .digest('base64url');
}

/** Desafio do cadastro: aleatório, gerado por quem chama; só prova que a resposta veio desta sessão. */
export interface DadosDoCliente {
  readonly type: string;
  readonly challenge: string;
  readonly origin: string;
  readonly crossOrigin?: boolean;
}

function lerDadosDoCliente(
  b64: string,
  tipo: 'webauthn.create' | 'webauthn.get',
  desafio: string,
  origemEsperada?: string,
): DadosDoCliente {
  if (!B64URL.test(b64) || b64.length > 4000) throw new Error('clientDataJSON fora de base64url');
  const v: unknown = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
  if (!ehObjeto(v)) throw new Error('clientDataJSON não é objeto');
  if (v.type !== tipo) throw new Error(`clientDataJSON de outro tipo (${String(v.type)})`);
  if (v.challenge !== desafio) throw new Error('o desafio assinado não é o desta aprovação');
  if (typeof v.origin !== 'string' || !ORIGEM.test(v.origin))
    throw new Error('origem do navegador não é a página local');
  // A página local diz a origem exata (com a porta): assinatura feita noutra página local não vale.
  if (origemEsperada !== undefined && v.origin !== origemEsperada)
    throw new Error('a assinatura veio de outra página local (origem diferente)');
  if (v.crossOrigin === true) throw new Error('assinatura feita dentro de outra página (crossOrigin)');
  return v as unknown as DadosDoCliente;
}

/** Bandeiras exigidas: UP (presença: toque) e UV (verificação: PIN ou biometria). */
const UP = 0x01;
const UV = 0x04;

function conferirDadosDoAutenticador(dados: Buffer): { readonly contador: number } {
  if (dados.length < 37) throw new Error('authenticatorData curto demais');
  const rpIdHash = createHash('sha256').update(RP_ID).digest();
  if (!dados.subarray(0, 32).equals(rpIdHash)) throw new Error('a assinatura é de outro site (rpId)');
  const flags = dados[32] ?? 0;
  if ((flags & UP) === 0) throw new Error('a chave não registrou presença da pessoa (toque)');
  if ((flags & UV) === 0) throw new Error('a chave não verificou a pessoa (PIN ou biometria)');
  return { contador: dados.readUInt32BE(33) };
}

export interface RespostaDoCadastro {
  /** Origem exata da página local que fez o pedido (posta pela plataforma, não pelo navegador). */
  readonly expectedOrigin?: string;
  readonly credentialId: string;
  readonly publicKey: string;
  readonly algorithm: number;
  readonly clientDataJSON: string;
  readonly authenticatorData: string;
}

/** Confere o cadastro de uma chave nova e devolve a entrada para `.harness/approver-keys.json`. */
export function conferirCadastro(
  r: RespostaDoCadastro,
  desafio: string,
  id: string,
  owner: string,
  agora: Date,
): ChaveDeAprovador {
  if (!ID_DA_CHAVE.test(id)) throw new Error('--id: a-z, 0-9, ".", "_" e "-", até 64');
  if (!EMAIL.test(owner)) throw new Error('--owner precisa ser o e-mail da pessoa');
  lerDadosDoCliente(r.clientDataJSON, 'webauthn.create', desafio, r.expectedOrigin);
  if (typeof r.authenticatorData !== 'string' || !B64URL.test(r.authenticatorData))
    throw new Error('authenticatorData fora de base64url');
  conferirDadosDoAutenticador(Buffer.from(r.authenticatorData, 'base64url'));
  if (r.algorithm !== -7 && r.algorithm !== -257) throw new Error('algoritmo da chave não aceito (use ES256 ou RS256)');
  if (typeof r.credentialId !== 'string' || !B64URL.test(r.credentialId) || r.credentialId.length > 1400)
    throw new Error('credentialId fora de base64url');
  const spki = Buffer.from(String(r.publicKey), 'base64url').toString('base64');
  chavePublica(spki, r.algorithm);
  return {
    id,
    owner: owner.toLowerCase(),
    credentialId: r.credentialId,
    publicKey: spki,
    algorithm: r.algorithm,
    addedAt: agora.toISOString(),
  };
}

/** Assinatura de um gate, como fica no evento de auditoria (tudo base64url, conferível offline). */
export interface AssinaturaDoGate {
  readonly keyId: string;
  readonly owner: string;
  readonly credentialId: string;
  readonly authenticatorData: string;
  readonly clientDataJSON: string;
  readonly signature: string;
}

export interface RespostaDaAssinatura {
  /** Origem exata da página local que fez o pedido (posta pela plataforma, não pelo navegador). */
  readonly expectedOrigin?: string;
  readonly credentialId: string;
  readonly authenticatorData: string;
  readonly clientDataJSON: string;
  readonly signature: string;
}

/** Confere a assinatura de um gate contra as chaves cadastradas; devolve o que vai para o evento. */
export function conferirAssinaturaDoGate(
  r: RespostaDaAssinatura,
  desafio: string,
  chaves: ChavesDeAprovadores,
): AssinaturaDoGate {
  for (const campo of ['credentialId', 'authenticatorData', 'clientDataJSON', 'signature'] as const) {
    const v = r[campo];
    if (typeof v !== 'string' || !B64URL.test(v) || v.length > 4000) throw new Error(`${campo} fora de base64url`);
  }
  const chave = chaves.keys.find((k) => k.credentialId === r.credentialId);
  if (chave === undefined) throw new Error(`a chave usada não está cadastrada em ${CAMINHO_DAS_CHAVES}`);
  lerDadosDoCliente(r.clientDataJSON, 'webauthn.get', desafio, r.expectedOrigin);
  const dados = Buffer.from(r.authenticatorData, 'base64url');
  conferirDadosDoAutenticador(dados);
  const assinado = Buffer.concat([
    dados,
    createHash('sha256').update(Buffer.from(r.clientDataJSON, 'base64url')).digest(),
  ]);
  const pub = chavePublica(chave.publicKey, chave.algorithm);
  const sig = Buffer.from(r.signature, 'base64url');
  // WebAuthn entrega ES256 em DER (não no formato cru do JWT).
  const ok = verify('sha256', assinado, chave.algorithm === -7 ? { key: pub, dsaEncoding: 'der' } : pub, sig);
  if (!ok) throw new Error('a assinatura da chave não confere');
  return {
    keyId: chave.id,
    owner: chave.owner,
    credentialId: r.credentialId,
    authenticatorData: r.authenticatorData,
    clientDataJSON: r.clientDataJSON,
    signature: r.signature,
  };
}

/** Reconfere offline a assinatura gravada num evento de gate (para `audit approvals` e o auditor). */
export function reconferirGate(
  dados: { readonly item: string; readonly step: string; readonly keyApproval?: AssinaturaDoGate },
  previous: string | null,
  result: string,
  chaves: ChavesDeAprovadores,
): { ok: true; owner: string; keyId: string } | { ok: false; motivo: string } {
  const a = dados.keyApproval;
  if (a === undefined) return { ok: false, motivo: 'sem assinatura de chave' };
  try {
    const r = conferirAssinaturaDoGate(a, desafioDoGate(previous, dados.item, dados.step, result), chaves);
    if (r.keyId !== a.keyId || r.owner !== a.owner) return { ok: false, motivo: 'dono da chave diferente do cadastro' };
    return { ok: true, owner: r.owner, keyId: r.keyId };
  } catch (e: unknown) {
    return { ok: false, motivo: e instanceof Error ? e.message : String(e) };
  }
}

/** Situação de um gate assinado diante de um arquivo de chaves confiável (o do hub, fora do alcance do agente). */
export interface GateConferido {
  readonly seq: number;
  readonly item: string;
  readonly step: string;
  readonly ok: boolean;
  readonly motivo?: string;
}

/** Reconfere todos os gates com `keyApproval` de uma lista de eventos de auditoria. */
export function conferirGatesAssinados(
  eventos: readonly {
    readonly seq: number;
    readonly type: string;
    readonly previous: string | null;
    readonly result: string;
    readonly data: unknown;
  }[],
  chaves: ChavesDeAprovadores,
): GateConferido[] {
  const saida: GateConferido[] = [];
  for (const e of eventos) {
    if (e.type !== 'step') continue;
    const d = e.data as { item: string; step: string; channel?: string; keyApproval?: AssinaturaDoGate };
    if (d.channel !== 'webauthn' && d.keyApproval === undefined) continue;
    const r = reconferirGate(d, e.previous, e.result, chaves);
    saida.push({ seq: e.seq, item: d.item, step: d.step, ok: r.ok, ...(r.ok ? {} : { motivo: r.motivo }) });
  }
  return saida;
}
