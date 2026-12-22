// Licença do ezproof (ADR-0053): formato, assinatura e conferência offline. Sem I/O: só `node:crypto`.
//
// A licença é um texto `ezl1.<dados>.<assinatura>`: os dados em JSON (base64url) e a assinatura Ed25519 do servidor de
// licenças sobre os dados, com separação de domínio. A CLI confere com a chave pública embutida, sem internet, e
// confere também que a licença é desta máquina e que a data bate.
import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

/** Recursos pagos do pacote de empresa (ADR-0053). Tudo fora desta lista é núcleo grátis. */
export const RECURSOS = [
  'hub',
  'envio-automatico',
  'oidc',
  'chave-externa',
  'relatorio-assinado',
  'pacotes-de-conformidade',
  'pacotes-da-empresa',
] as const;
export type Recurso = (typeof RECURSOS)[number];

export const PREFIXO_DA_LICENCA = 'ezl1';
const DOMINIO = 'ezproof-license-v1\n';
const UM_DIA = 86_400_000;
/** Tolerância do relógio: licença emitida "no futuro" até 1 dia ainda vale (relógio de outra máquina). */
const FOLGA_DO_RELOGIO = UM_DIA;
/** Teto de tamanho aceito para uma licença (um texto maior que isso nunca é legítimo). */
const MAXIMO_DE_BYTES = 8192;

export interface DadosDaLicenca {
  readonly v: 1;
  /** Identificador da licença (uma por ativação). */
  readonly id: string;
  /** Identificador do cliente no servidor de licenças. */
  readonly cliente: string;
  readonly plano: string;
  readonly recursos: readonly Recurso[];
  /** Impressão da máquina (sha256 hex): a licença só vale nela. */
  readonly maquina: string;
  readonly emitidaEm: string;
  readonly expiraEm: string;
  /** Dias de tolerância depois de `expiraEm`, com aviso, antes de parar os recursos pagos. */
  readonly toleranciaDias: number;
  /** Identificador da chave que assinou (rotação). */
  readonly kid: string;
}

export interface ChavePublicaDaLicenca {
  readonly kid: string;
  /** PEM (SPKI) de uma chave Ed25519. */
  readonly pem: string;
}

/**
 * Chaves públicas do servidor de licenças, embutidas na CLI. Lista para permitir rotação: a nova entra antes de a
 * antiga sair. A chave `k1` foi gerada em 2026-12-22 (`node scripts/gerar-chave-de-licenca.mjs`, runbook do servidor);
 * a privada fica só com o Eduardo e no servidor de licenças. Sem nenhuma chave na lista, nenhuma licença seria aceita
 * e os recursos pagos ficariam parados (falha fechada).
 */
export const CHAVES_PUBLICAS_DA_LICENCA: readonly ChavePublicaDaLicenca[] = [
  {
    kid: 'k1',
    pem: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAREebPogDg86/LuTPT/oWMb/cYLvBl+Ayo8HQcxB9Nww=
-----END PUBLIC KEY-----`,
  },
];

function emBase64Url(buffer: Buffer): string {
  return buffer.toString('base64url');
}

/** Impressão estável da máquina a partir do identificador do sistema. O identificador bruto nunca sai da máquina. */
export function impressaoDaMaquina(identificador: string): string {
  return createHash('sha256').update(`ezproof-machine-v1:${identificador}`).digest('hex');
}

/** Assina os dados (lado do servidor de licenças). A chave privada é um PEM Ed25519. */
export function assinarLicenca(dados: DadosDaLicenca, chavePrivadaPem: string): string {
  const chave = createPrivateKey(chavePrivadaPem);
  if (chave.asymmetricKeyType !== 'ed25519') throw new Error('a chave de licença precisa ser Ed25519');
  const corpo = emBase64Url(Buffer.from(JSON.stringify(dados), 'utf8'));
  const assinatura = sign(null, Buffer.from(DOMINIO + corpo, 'utf8'), chave);
  return `${PREFIXO_DA_LICENCA}.${corpo}.${emBase64Url(assinatura)}`;
}

/** Deriva a chave pública (PEM) da privada, para o runbook e os testes. */
export function chavePublicaDe(chavePrivadaPem: string): string {
  return createPublicKey(createPrivateKey(chavePrivadaPem)).export({ type: 'spki', format: 'pem' }).toString();
}

export type ResultadoDaLeitura =
  | { readonly ok: true; readonly dados: DadosDaLicenca }
  | { readonly ok: false; readonly motivo: string };

function textoOuNada(valor: unknown, maximo = 200): string | undefined {
  return typeof valor === 'string' && valor.length > 0 && valor.length <= maximo ? valor : undefined;
}

function dataValida(valor: unknown): string | undefined {
  const t = textoOuNada(valor, 40);
  return t !== undefined && !Number.isNaN(Date.parse(t)) ? t : undefined;
}

function lerDados(bruto: unknown): DadosDaLicenca | undefined {
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) return undefined;
  const o = bruto as Record<string, unknown>;
  const id = textoOuNada(o.id);
  const cliente = textoOuNada(o.cliente);
  const plano = textoOuNada(o.plano, 80);
  const maquina = textoOuNada(o.maquina, 64);
  const emitidaEm = dataValida(o.emitidaEm);
  const expiraEm = dataValida(o.expiraEm);
  const kid = textoOuNada(o.kid, 80);
  if (
    o.v !== 1 ||
    !id ||
    !cliente ||
    !plano ||
    !maquina ||
    !/^[0-9a-f]{64}$/.test(maquina) ||
    !emitidaEm ||
    !expiraEm ||
    !kid
  ) {
    return undefined;
  }
  const tolerancia = o.toleranciaDias;
  if (typeof tolerancia !== 'number' || !Number.isInteger(tolerancia) || tolerancia < 0 || tolerancia > 30) {
    return undefined;
  }
  if (!Array.isArray(o.recursos)) return undefined;
  // Recurso que esta versão da CLI não conhece é ignorado (licença nova, CLI antiga): nunca libera nada a mais.
  const recursos = o.recursos.filter((r): r is Recurso => (RECURSOS as readonly unknown[]).includes(r));
  return { v: 1, id, cliente, plano, recursos, maquina, emitidaEm, expiraEm, toleranciaDias: tolerancia, kid };
}

/** Confere formato e assinatura (não confere data nem máquina: isso é `avaliarLicenca`). */
export function lerLicenca(token: string, chaves: readonly ChavePublicaDaLicenca[]): ResultadoDaLeitura {
  if (Buffer.byteLength(token, 'utf8') > MAXIMO_DE_BYTES) return { ok: false, motivo: 'licença grande demais' };
  const partes = token.trim().split('.');
  const [prefixo, corpo, assinatura] = partes;
  if (partes.length !== 3 || prefixo !== PREFIXO_DA_LICENCA || !corpo || !assinatura) {
    return { ok: false, motivo: 'formato de licença inválido' };
  }
  let dados: DadosDaLicenca | undefined;
  try {
    dados = lerDados(JSON.parse(Buffer.from(corpo, 'base64url').toString('utf8')));
  } catch {
    dados = undefined;
  }
  if (dados === undefined) return { ok: false, motivo: 'dados da licença inválidos' };
  const chave = chaves.find((c) => c.kid === dados.kid);
  if (chave === undefined) return { ok: false, motivo: `chave de licença desconhecida (${dados.kid})` };
  let conferiu = false;
  try {
    conferiu = verify(
      null,
      Buffer.from(DOMINIO + corpo, 'utf8'),
      createPublicKey(chave.pem),
      Buffer.from(assinatura, 'base64url'),
    );
  } catch {
    conferiu = false;
  }
  return conferiu ? { ok: true, dados } : { ok: false, motivo: 'assinatura da licença não confere' };
}

export type EstadoDaLicenca = 'valida' | 'tolerancia' | 'expirada' | 'invalida';

export interface AvaliacaoDaLicenca {
  readonly estado: EstadoDaLicenca;
  /** Dias até expirar (valida) ou até o fim da tolerância (tolerancia); 0 nos demais. */
  readonly diasRestantes: number;
  readonly motivo?: string;
}

export interface ContextoDaAvaliacao {
  readonly agora: Date;
  readonly maquina: string;
  /** Maior data já vista pela CLI com esta licença: detecta o relógio voltado para trás. */
  readonly ultimoVistoEm?: string | undefined;
}

/** Offline: máquina, relógio e validade. Não olha o servidor (o servidor só renova). */
export function avaliarLicenca(dados: DadosDaLicenca, contexto: ContextoDaAvaliacao): AvaliacaoDaLicenca {
  if (dados.maquina !== contexto.maquina) {
    return { estado: 'invalida', diasRestantes: 0, motivo: 'esta licença foi emitida para outra máquina' };
  }
  const agora = contexto.agora.getTime();
  const visto = contexto.ultimoVistoEm === undefined ? Number.NaN : Date.parse(contexto.ultimoVistoEm);
  const atrasado =
    agora < Date.parse(dados.emitidaEm) - FOLGA_DO_RELOGIO ||
    (!Number.isNaN(visto) && agora < visto - FOLGA_DO_RELOGIO);
  if (atrasado) {
    return { estado: 'invalida', diasRestantes: 0, motivo: 'o relógio da máquina está atrasado em relação à licença' };
  }
  const expira = Date.parse(dados.expiraEm);
  if (agora <= expira) return { estado: 'valida', diasRestantes: Math.ceil((expira - agora) / UM_DIA) };
  const fimDaTolerancia = expira + dados.toleranciaDias * UM_DIA;
  if (agora <= fimDaTolerancia) {
    return { estado: 'tolerancia', diasRestantes: Math.ceil((fimDaTolerancia - agora) / UM_DIA) };
  }
  return { estado: 'expirada', diasRestantes: 0, motivo: 'a licença venceu e a tolerância acabou' };
}

export type DecisaoDoPortao =
  | { readonly ok: true; readonly aviso?: string }
  | { readonly ok: false; readonly mensagem: string };

const COMO_ATIVAR =
  'Ative com: ezproof license activate --server <endereço> (código da conta em EZPROOF_LICENSE_CODE). Detalhes: docs/guias/licenca.md.';
const SEM_PERDA = 'Seus logs e o trabalho já feito continuam intactos.';

/** Decide se um recurso pago pode rodar, dada a licença lida (ou a falta dela). Falha fechada. */
export function decidirPortao(
  recurso: Recurso,
  licenca: { readonly dados: DadosDaLicenca; readonly avaliacao: AvaliacaoDaLicenca } | undefined,
  motivoDaFalta?: string,
): DecisaoDoPortao {
  if (licenca === undefined) {
    const motivo = motivoDaFalta ? ` (${motivoDaFalta})` : '';
    return {
      ok: false,
      mensagem: `"${recurso}" é um recurso do pacote de empresa e precisa de licença${motivo}. ${COMO_ATIVAR} ${SEM_PERDA}`,
    };
  }
  const { dados, avaliacao } = licenca;
  if (avaliacao.estado === 'invalida' || avaliacao.estado === 'expirada') {
    return {
      ok: false,
      mensagem: `Licença sem efeito: ${avaliacao.motivo ?? 'inválida'}. Renove com: ezproof license renew (ou ative de novo). ${SEM_PERDA}`,
    };
  }
  if (!dados.recursos.includes(recurso)) {
    return {
      ok: false,
      mensagem: `O plano "${dados.plano}" não inclui "${recurso}". Fale com o seu contato comercial para trocar de plano.`,
    };
  }
  if (avaliacao.estado === 'tolerancia') {
    return {
      ok: true,
      aviso: `aviso: licença vencida, em tolerância por mais ${avaliacao.diasRestantes} dia(s). Renove com: ezproof license renew.`,
    };
  }
  return { ok: true };
}
