// Validação de listas JSON de objetos com `id` (perguntas de referência, tarefas do benchmark): o formato comum
// (tamanho, objeto, campos desconhecidos, id único) fica aqui; cada contrato só confere os próprios campos.
import { lerJsonSeguro } from './json-seguro.js';
import type { ErroDeContrato, Resultado } from './resultado.js';

export const erroDeContrato = (caminho: string, regra: string, mensagem: string): ErroDeContrato => ({
  caminho,
  rule: regra,
  mensagem,
});

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export interface OpcoesDaLista {
  readonly bytes: number;
  readonly maximo: number;
  /** Ex.: "perguntas"; usado na mensagem de tamanho. */
  readonly nome: string;
  /** Ex.: "cada pergunta"; usado na mensagem de objeto. */
  readonly cadaItem: string;
  /** Campos aceitos além de `id`; o resto é recusado. */
  readonly campos: readonly string[];
}

/**
 * Lê a lista, confere o formato comum e chama `item` para cada objeto com `id` válido. `item` acrescenta erros em
 * `erros` e devolve o valor; o item só entra se não houve erro em nenhum ponto.
 */
export function validarListaComId<T>(
  texto: string,
  o: OpcoesDaLista,
  item: (campos: Record<string, unknown>, caminho: string, erros: ErroDeContrato[]) => T,
): Resultado<readonly T[]> {
  const lido = lerJsonSeguro(texto, { bytes: o.bytes, profundidade: 4 });
  if (!lido.ok) return lido;
  if (!Array.isArray(lido.valor) || lido.valor.length === 0 || lido.valor.length > o.maximo) {
    return { ok: false, erros: [erroDeContrato('', 'lista', `use uma lista de 1 a ${o.maximo} ${o.nome}`)] };
  }
  const erros: ErroDeContrato[] = [];
  const ids = new Set<string>();
  const itens: T[] = [];
  for (const [i, v] of lido.valor.entries()) {
    const c = `/${i}`;
    if (!ehObjeto(v)) {
      erros.push(erroDeContrato(c, 'objeto', `${o.cadaItem} deve ser um objeto`));
      continue;
    }
    for (const k of Object.keys(v)) {
      if (k !== 'id' && !o.campos.includes(k))
        erros.push(erroDeContrato(`${c}/${k}`, 'campo-desconhecido', 'campo desconhecido'));
    }
    const { id } = v;
    if (typeof id !== 'string' || !ID.test(id) || ids.has(id)) {
      erros.push(erroDeContrato(`${c}/id`, 'id', 'id obrigatório, único, em a-z0-9- (até 40)'));
    } else ids.add(id);
    const valor = item(v, c, erros);
    if (erros.length === 0) itens.push(valor);
  }
  return erros.length > 0 ? { ok: false, erros } : { ok: true, valor: itens };
}
