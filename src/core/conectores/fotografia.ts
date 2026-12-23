// Fotografia de itens do board ligados a uma mudança (ADR-0064, ADR-0068). O EZProof NÃO acessa o board: a credencial
// fica com a pessoa (ADR-0064 D3). Quem tem acesso (a pessoa, ou o agente pelo conector MCP já configurado) lê os itens e
// grava um JSON; este módulo só valida e filtra esse JSON. Ficam id, link, tipo, título, situação, resumo curto e o
// histórico de situações. Descrição completa, comentários e qualquer outro campo são descartados (dado pessoal).
import { limparTexto } from '../auditoria/ficha.js';
import type { ItemDeBoardDaFicha } from '../auditoria/ficha.js';
import { pareceSegredo } from '../auditoria/segredos.js';
import { BOARDS, type NomeDoBoard } from './boards.js';

export const LIMITE_DE_ITENS = 20;
/** Tamanho máximo dos itens juntos: o resto da linha (128 KiB) fica para arquivos e commits. */
export const BYTES_MAXIMOS_DA_FOTOGRAFIA = 40_000;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const URL_HTTPS = /^https:\/\/[^\s/@]+\/[^\s]{0,250}$/;
const INSTANTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;

type Objeto = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v);

function instante(v: unknown): string | undefined {
  if (typeof v !== 'string' || !INSTANTE.test(v)) return undefined;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

export type ResultadoDaFotografia =
  | { readonly ok: true; readonly itens: readonly ItemDeBoardDaFicha[] }
  | { readonly ok: false; readonly erros: readonly string[] };

/**
 * Valida o JSON de fotografia: `{ "items": [ ... ] }` ou a lista direto. Cada item: `id`, `url` (https), `kind` (ou
 * `type`), `title`, `status`, `summary?`, `history?` (`[{status, at}]`) e `capturedAt?`/`board?`. `padraoDoBoard` vem
 * de `.harness/board.json`; `agora` é a data da captura quando o arquivo não traz.
 */
export function lerFotografiaDoBoard(
  bruto: unknown,
  padraoDoBoard: NomeDoBoard | undefined,
  agora: string,
): ResultadoDaFotografia {
  const lista = Array.isArray(bruto) ? bruto : ehObjeto(bruto) && Array.isArray(bruto.items) ? bruto.items : undefined;
  if (lista === undefined) return { ok: false, erros: ['o arquivo deve ser uma lista de itens ou { "items": [...] }'] };
  if (lista.length === 0) return { ok: false, erros: ['a lista de itens está vazia'] };
  if (lista.length > LIMITE_DE_ITENS) {
    return { ok: false, erros: [`no máximo ${LIMITE_DE_ITENS} itens por mudança (veio ${lista.length})`] };
  }
  const erros: string[] = [];
  const itens: ItemDeBoardDaFicha[] = [];
  const texto = (rotulo: string, v: unknown, max: number, obrigatorio: boolean): string | undefined => {
    if (v === undefined || v === null || v === '') {
      if (obrigatorio) erros.push(`${rotulo}: obrigatório`);
      return undefined;
    }
    if (typeof v !== 'string') {
      erros.push(`${rotulo}: deve ser texto`);
      return undefined;
    }
    // O filtro olha o texto inteiro (até 2000), não só o trecho que fica: segredo cortado ao meio não pode escapar.
    const completo = limparTexto(v, 2000);
    const t = completo.slice(0, max);
    const segredo = pareceSegredo(completo) ?? pareceSegredo(t);
    if (segredo) {
      erros.push(`${rotulo}: o texto parece conter ${segredo}; tire-o do arquivo (a fotografia nunca leva segredo)`);
      return undefined;
    }
    return t === '' ? undefined : t;
  };
  for (const [i, bruta] of lista.entries()) {
    const r = `item ${i + 1}`;
    if (!ehObjeto(bruta)) {
      erros.push(`${r}: deve ser um objeto`);
      continue;
    }
    const id = typeof bruta.id === 'string' || typeof bruta.id === 'number' ? String(bruta.id) : '';
    if (!ID.test(id)) erros.push(`${r}: "id" inválido (letras, números, ponto, hífen e sublinhado, até 64)`);
    const url = typeof bruta.url === 'string' ? bruta.url : '';
    if (!URL_HTTPS.test(url) || url.length > 300)
      erros.push(`${r}: "url" deve ser um link https sem usuário nem senha`);
    else if (pareceSegredo(url)) erros.push(`${r}: "url" parece conter segredo`);
    const board = (bruta.board ?? padraoDoBoard) as string | undefined;
    if (board === undefined || !(BOARDS as readonly string[]).includes(board)) {
      erros.push(`${r}: "board" deve ser azure-devops ou jira (ou rode "ezproof board connect" antes)`);
    }
    const kind = texto(`${r} kind`, bruta.kind ?? bruta.type, 40, true);
    const title = texto(`${r} title`, bruta.title, 200, true);
    const status = texto(`${r} status`, bruta.status, 60, true);
    const summary = texto(`${r} summary`, bruta.summary, 300, false);
    const historico: { status: string; at: string }[] = [];
    if (bruta.history !== undefined) {
      if (!Array.isArray(bruta.history)) erros.push(`${r}: "history" deve ser uma lista`);
      else {
        for (const [j, h] of bruta.history.slice(0, 50).entries()) {
          const at = ehObjeto(h) ? instante(h.at ?? h.date) : undefined;
          const s = ehObjeto(h) ? texto(`${r} history ${j + 1} status`, h.status, 60, true) : undefined;
          if (at === undefined)
            erros.push(`${r} history ${j + 1}: "at" deve ser data e hora ISO (ex.: 2026-12-01T10:00:00Z)`);
          else if (s !== undefined) historico.push({ status: s, at });
        }
        if (bruta.history.length > 50) erros.push(`${r}: "history" tem mais de 50 entradas`);
      }
    }
    const capturado = bruta.capturedAt === undefined ? agora : instante(bruta.capturedAt);
    if (capturado === undefined) erros.push(`${r}: "capturedAt" deve ser data e hora ISO`);
    if (erros.length === 0 && kind && title && status && capturado && board) {
      itens.push({
        id,
        board: board as NomeDoBoard,
        url,
        kind,
        title,
        status,
        ...(summary ? { summary } : {}),
        history: historico.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)),
        capturedAt: capturado,
      });
    }
  }
  if (erros.length === 0 && JSON.stringify(itens).length > BYTES_MAXIMOS_DA_FOTOGRAFIA) {
    erros.push(
      `a fotografia passa de ${BYTES_MAXIMOS_DA_FOTOGRAFIA} bytes; reduza o histórico ou os itens (a linha do log tem limite)`,
    );
  }
  return erros.length > 0 ? { ok: false, erros } : { ok: true, itens };
}
