// Princípios do projeto (ADR-0055): regras da empresa em `specs/principios.md`, uma por linha, com ID `P-n`.
// Equivalente à "constitution" de outras ferramentas de SDD, mas conferível: o arquivo é validado (IDs únicos, texto
// claro, sem pendência), o revisor recebe a lista para conferir cada princípio no diff, e plano/tarefas/spec que citam
// um `P-n` inexistente são recusados pelo `workflow analyze`. Puro, sem I/O.
import { semAcento, VAGO } from './spec.js';

export const CAMINHO_DOS_PRINCIPIOS = 'specs/principios.md';

export interface Principio {
  readonly id: string;
  readonly texto: string;
  readonly linha: number;
}

export interface LeituraDosPrincipios {
  readonly principios: readonly Principio[];
  readonly problemas: readonly string[];
}

const ITEM_DE_PRINCIPIO = /^\s*(?:[-*+]|\d+[.)])\s+(?:\*\*|__)?(P-\d+)(?:\*\*|__)?\s*[:.\-–—)]?\s*(.*)$/;
const PRINCIPIO_CITADO = /\bP-(\d+)\b/g;
// Siglas só em maiúsculas ("todo" em português é palavra comum); expressões de modelo em qualquer caixa.
const PENDENCIA_EM_SIGLA = /\b(?:TODO|TBD|FIXME|XXX)\b/;
const PENDENCIA_EM_TEXTO = /a definir|a preencher|<preencher[^>]*>|\[preencher[^\]]*\]/i;
const MINIMO_DE_CARACTERES = 20;

/** Lê e valida o arquivo de princípios. Cada problema já traz a linha e o conserto. */
export function lerPrincipios(texto: string): LeituraDosPrincipios {
  const principios: Principio[] = [];
  const problemas: string[] = [];
  let emCodigo = false;
  const linhas = texto.split(/\r?\n/);
  linhas.forEach((bruta, i) => {
    const linha = i + 1;
    if (/^\s*(```|~~~)/.test(bruta)) {
      emCodigo = !emCodigo;
      return;
    }
    if (emCodigo) return;
    const m = ITEM_DE_PRINCIPIO.exec(bruta);
    if (m === null) {
      if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(bruta) && !/^\s{2,}/.test(bruta)) {
        problemas.push(`linha ${linha}: item sem ID. Comece com "P-n" (ex.: "- P-1: ...").`);
      }
      return;
    }
    const id = m[1] ?? '';
    let corpo = (m[2] ?? '').trim();
    // Continuação indentada pertence ao mesmo princípio.
    for (let j = i + 1; j < linhas.length && /^\s{2,}\S/.test(linhas[j] ?? ''); j++)
      corpo += ` ${(linhas[j] ?? '').trim()}`;
    if (principios.some((p) => p.id === id)) {
      problemas.push(`linha ${linha}: ${id} repetido. Cada princípio precisa de um ID único.`);
      return;
    }
    if (corpo.length < MINIMO_DE_CARACTERES) {
      problemas.push(`linha ${linha}: ${id} é curto demais. Diga a regra e como conferir que ela foi cumprida.`);
    } else if (PENDENCIA_EM_SIGLA.test(corpo) || PENDENCIA_EM_TEXTO.test(corpo)) {
      problemas.push(`linha ${linha}: ${id} tem marcador de pendência (TODO, TBD, "a definir"). Escreva a regra.`);
    } else if (VAGO.test(semAcento(corpo))) {
      problemas.push(`linha ${linha}: ${id} usa termo vago. Troque por um limite, nome ou comportamento exato.`);
    }
    principios.push({ id, texto: corpo, linha });
  });
  if (principios.length === 0) {
    problemas.push('nenhum princípio encontrado. Escreva uma lista com "- P-1: <regra conferível>".');
  }
  return { principios, problemas };
}

/** IDs `P-n` citados em um texto (spec, plano ou tarefas), sem repetição. */
export function principiosCitados(texto: string): string[] {
  return [...new Set([...texto.matchAll(PRINCIPIO_CITADO)].map((m) => `P-${m[1]}`))];
}
