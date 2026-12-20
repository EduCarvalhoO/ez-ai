// Configuração do servidor de licenças (ADR-0053): arquivo JSON, com valores de fábrica seguros.
import { RECURSOS, type Recurso } from '../core/licenca/licenca.js';

export interface Plano {
  readonly recursos: readonly Recurso[];
  /** Máquinas ao mesmo tempo. */
  readonly maxAtivacoes: number;
  /** Validade de cada licença emitida (limitada ao fim do período pago). */
  readonly validadeDias: number;
  /** Dias de tolerância depois de vencer, com aviso na CLI. */
  readonly toleranciaDias: number;
}

export interface ConfigDoServidor {
  readonly porta: number;
  readonly endereco: string;
  /** Pasta dos dados (armazém, pacotes). */
  readonly dados: string;
  /** Arquivo PEM da chave privada Ed25519 de assinatura das licenças. */
  readonly chavePrivada: string;
  readonly kid: string;
  /** Endereço público (https://...), usado nos links do registro de pacotes. */
  readonly urlPublica: string;
  /** Confiar no cabeçalho X-Forwarded-For do proxy reverso (só quando há proxy na frente). */
  readonly confiarNoProxy: boolean;
  readonly planos: Readonly<Record<string, Plano>>;
  readonly efi: {
    /** Segredo que a Efí devolve no `?hmac=` da URL do webhook. Vazio = webhook desligado. */
    readonly segredoDoWebhook: string;
    /** IPs de origem aceitos no webhook; vazio = não confere o IP. */
    readonly ipsPermitidos: readonly string[];
    /** Dias de acesso que cada Pix confirmado soma. */
    readonly periodoDias: number;
  };
  /** Nome do pacote privado servido pelo registro. */
  readonly pacote: string;
  /** Pedidos por minuto, por IP, nas rotas /v1. */
  readonly limitePorMinuto: number;
}

export const PLANO_DE_FABRICA: Plano = {
  recursos: RECURSOS,
  maxAtivacoes: 10,
  validadeDias: 30,
  toleranciaDias: 5,
};

export const CONFIG_DE_FABRICA: ConfigDoServidor = {
  porta: 8787,
  endereco: '127.0.0.1',
  dados: './dados',
  chavePrivada: './dados/license-signing-key.pem',
  kid: 'k1',
  urlPublica: 'http://127.0.0.1:8787',
  confiarNoProxy: false,
  planos: { empresa: PLANO_DE_FABRICA },
  efi: { segredoDoWebhook: '', ipsPermitidos: ['34.193.116.226'], periodoDias: 30 },
  pacote: '@ez-ai/empresa',
  limitePorMinuto: 30,
};

function objeto(v: unknown, onde: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${onde} precisa ser um objeto`);
  return v as Record<string, unknown>;
}

function texto(v: unknown, padrao: string, onde: string): string {
  if (v === undefined) return padrao;
  if (typeof v !== 'string' || v === '') throw new Error(`${onde} precisa ser um texto`);
  return v;
}

function inteiro(v: unknown, padrao: number, minimo: number, maximo: number, onde: string): number {
  if (v === undefined) return padrao;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < minimo || v > maximo) {
    throw new Error(`${onde} precisa ser um inteiro de ${minimo} a ${maximo}`);
  }
  return v;
}

function plano(v: unknown, onde: string): Plano {
  const o = objeto(v, onde);
  for (const k of Object.keys(o)) {
    if (!['recursos', 'maxAtivacoes', 'validadeDias', 'toleranciaDias'].includes(k))
      throw new Error(`campo desconhecido em ${onde}: "${k}"`);
  }
  const recursos = o.recursos === undefined ? [...RECURSOS] : o.recursos;
  if (!Array.isArray(recursos) || recursos.some((r) => !(RECURSOS as readonly unknown[]).includes(r))) {
    throw new Error(`${onde}.recursos aceita só: ${RECURSOS.join(', ')}`);
  }
  return {
    recursos: recursos as Recurso[],
    maxAtivacoes: inteiro(o.maxAtivacoes, PLANO_DE_FABRICA.maxAtivacoes, 1, 10_000, `${onde}.maxAtivacoes`),
    validadeDias: inteiro(o.validadeDias, PLANO_DE_FABRICA.validadeDias, 1, 90, `${onde}.validadeDias`),
    toleranciaDias: inteiro(o.toleranciaDias, PLANO_DE_FABRICA.toleranciaDias, 0, 30, `${onde}.toleranciaDias`),
  };
}

/** Lê e valida a configuração; campo fora do esperado é erro (nada de typo silencioso em segurança). */
export function lerConfiguracao(textoJson: string): ConfigDoServidor {
  const o = objeto(JSON.parse(textoJson), 'a configuração');
  const conhecidos = new Set([
    'porta',
    'endereco',
    'dados',
    'chavePrivada',
    'kid',
    'urlPublica',
    'confiarNoProxy',
    'planos',
    'efi',
    'pacote',
    'limitePorMinuto',
  ]);
  for (const k of Object.keys(o)) if (!conhecidos.has(k)) throw new Error(`campo desconhecido na configuração: "${k}"`);
  const efi = o.efi === undefined ? {} : objeto(o.efi, 'efi');
  for (const k of Object.keys(efi)) {
    if (!['segredoDoWebhook', 'ipsPermitidos', 'periodoDias'].includes(k))
      throw new Error(`campo desconhecido em efi: "${k}"`);
  }
  const segredo = efi.segredoDoWebhook === undefined ? '' : efi.segredoDoWebhook;
  if (typeof segredo !== 'string') throw new Error('efi.segredoDoWebhook precisa ser um texto');
  if (segredo !== '' && (segredo.length < 32 || segredo.startsWith('TROQUE'))) {
    throw new Error(
      'efi.segredoDoWebhook precisa ter 32 caracteres ou mais e não pode ser o texto do exemplo (openssl rand -hex 32)',
    );
  }
  const planos: Record<string, Plano> = {};
  if (o.planos === undefined) planos.empresa = PLANO_DE_FABRICA;
  else for (const [nome, p] of Object.entries(objeto(o.planos, 'planos'))) planos[nome] = plano(p, `planos.${nome}`);
  if (Object.keys(planos).length === 0) throw new Error('planos precisa ter ao menos um plano');
  const ips = efi.ipsPermitidos ?? CONFIG_DE_FABRICA.efi.ipsPermitidos;
  if (!Array.isArray(ips) || ips.some((i) => typeof i !== 'string'))
    throw new Error('efi.ipsPermitidos precisa ser uma lista de textos');
  if (o.confiarNoProxy !== undefined && typeof o.confiarNoProxy !== 'boolean') {
    throw new Error('confiarNoProxy precisa ser verdadeiro ou falso');
  }
  const urlPublica = texto(o.urlPublica, CONFIG_DE_FABRICA.urlPublica, 'urlPublica').replace(/\/+$/, '');
  return {
    porta: inteiro(o.porta, CONFIG_DE_FABRICA.porta, 0, 65_535, 'porta'),
    endereco: texto(o.endereco, CONFIG_DE_FABRICA.endereco, 'endereco'),
    dados: texto(o.dados, CONFIG_DE_FABRICA.dados, 'dados'),
    chavePrivada: texto(o.chavePrivada, CONFIG_DE_FABRICA.chavePrivada, 'chavePrivada'),
    kid: texto(o.kid, CONFIG_DE_FABRICA.kid, 'kid'),
    urlPublica,
    confiarNoProxy: o.confiarNoProxy === true,
    planos,
    efi: {
      segredoDoWebhook: segredo,
      ipsPermitidos: ips as string[],
      periodoDias: inteiro(efi.periodoDias, CONFIG_DE_FABRICA.efi.periodoDias, 1, 366, 'efi.periodoDias'),
    },
    pacote: texto(o.pacote, CONFIG_DE_FABRICA.pacote, 'pacote'),
    limitePorMinuto: inteiro(o.limitePorMinuto, CONFIG_DE_FABRICA.limitePorMinuto, 1, 10_000, 'limitePorMinuto'),
  };
}
