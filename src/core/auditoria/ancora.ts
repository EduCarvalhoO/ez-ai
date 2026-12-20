// Âncora do log local (ADR-0049): quando os meses fechados já estão no hub de auditoria da empresa, eles saem da
// máquina e fica só `.harness/audit/anchor.json`, com o `seq` e o `hash` do último evento arquivado. A corrente local
// continua a partir dela. A âncora é local e não prova nada sozinha: a prova é o pacote no hub, que tem o mesmo hash.
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import type { Resultado } from '../contratos/resultado.js';

export const NOME_DA_ANCORA = 'anchor.json';

export interface AncoraDoLog {
  readonly anchorVersion: 0;
  /** Id da corrente (16 hex do hash do evento `seq: 1`). */
  readonly chain: string;
  /** Último mês arquivado (`AAAA-MM`): arquivos desse mês ou de antes não fazem mais parte da corrente local. */
  readonly through: string;
  readonly seq: number;
  readonly hash: string;
  /** Repositório e pacote do hub que guardam os eventos arquivados. */
  readonly hub: { readonly repository: string; readonly package: string };
  readonly at: string;
}

export const PADRAO_DA_CORRENTE = /^[0-9a-f]{16}$/;
export const PADRAO_DO_MES = /^\d{4}-(0[1-9]|1[0-2])$/;
export const PADRAO_DO_HASH = /^sha256:[0-9a-f]{64}$/;
export const PADRAO_DO_PACOTE = /^\d{8}-\d{8}$/;
export const PADRAO_DO_NOME = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** Id estável da corrente: os 16 primeiros hex do hash do primeiro evento. */
export const idDaCorrente = (hashDoPrimeiro: string): string => hashDoPrimeiro.replace(/^sha256:/, '').slice(0, 16);

type Json = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export function validarAncora(texto: string): Resultado<AncoraDoLog> {
  const lido = lerJsonSeguro(texto, { bytes: 4096, profundidade: 4 });
  if (!lido.ok) return lido;
  const d = lido.valor;
  const falha = (mensagem: string): Resultado<AncoraDoLog> => ({
    ok: false,
    erros: [{ caminho: '', rule: 'ancora', mensagem }],
  });
  if (!ehObjeto(d)) return falha('a âncora é um objeto');
  const chaves = ['anchorVersion', 'chain', 'through', 'seq', 'hash', 'hub', 'at'];
  if (Object.keys(d).some((k) => !chaves.includes(k))) return falha('campo desconhecido na âncora');
  if (d.anchorVersion !== 0) return falha('"anchorVersion" deve ser 0');
  if (typeof d.chain !== 'string' || !PADRAO_DA_CORRENTE.test(d.chain)) return falha('"chain" inválido');
  if (typeof d.through !== 'string' || !PADRAO_DO_MES.test(d.through)) return falha('"through" é AAAA-MM');
  if (typeof d.seq !== 'number' || !Number.isSafeInteger(d.seq) || d.seq < 1) return falha('"seq" inválido');
  if (typeof d.hash !== 'string' || !PADRAO_DO_HASH.test(d.hash)) return falha('"hash" inválido');
  if (typeof d.at !== 'string' || Number.isNaN(Date.parse(d.at))) return falha('"at" inválido');
  const hub = d.hub;
  if (
    !ehObjeto(hub) ||
    Object.keys(hub).some((k) => k !== 'repository' && k !== 'package') ||
    typeof hub.repository !== 'string' ||
    !PADRAO_DO_NOME.test(hub.repository) ||
    typeof hub.package !== 'string' ||
    !PADRAO_DO_PACOTE.test(hub.package)
  ) {
    return falha('"hub" inválido');
  }
  return {
    ok: true,
    valor: {
      anchorVersion: 0,
      chain: d.chain,
      through: d.through,
      seq: d.seq,
      hash: d.hash,
      hub: { repository: hub.repository, package: hub.package },
      at: d.at,
    },
  };
}

export const serializarAncora = (a: AncoraDoLog): string => `${JSON.stringify(a, null, 2)}\n`;
