// Memória em camadas (Sprint 23, passo 7): cada arquivo da base ganha tipo, data e fonte, para o agente carregar
// primeiro um índice curto e só abrir o que precisa. Puro: recebe caminhos e chunks, não lê disco.
import type { Chunk } from './chunks.js';

export const TIPOS_DE_MEMORIA = [
  'decision',
  'spec',
  'guide',
  'gotcha',
  'closure',
  'architecture',
  'code',
  'doc',
] as const;
export type TipoDeMemoria = (typeof TIPOS_DE_MEMORIA)[number];

export function tipoDaMemoria(arquivo: string): TipoDeMemoria {
  const a = arquivo.toLowerCase();
  if (a.includes('gotcha')) return 'gotcha';
  if (a.includes('encerramento') || a.includes('closure')) return 'closure';
  if (a.startsWith('docs/adr/')) return 'decision';
  if (a.startsWith('docs/specs/')) return 'spec';
  if (a.startsWith('docs/arquitetura/')) return 'architecture';
  if (a.startsWith('docs/guias/')) return 'guide';
  if (a.startsWith('src/')) return 'code';
  return 'doc';
}

const DATA = /(?:Atualizado|Data):\s*(\d{4}-\d{2}-\d{2})/;

export interface EntradaDaMemoria {
  readonly file: string;
  readonly kind: TipoDeMemoria;
  /** Data do cabeçalho `Atualizado:`; ausente quando o arquivo não tem. */
  readonly updated?: string;
  readonly title: string;
  readonly source: string;
}

/** Uma entrada por arquivo, em ordem de caminho. O título é o do primeiro chunk (primeira linha de título ou o arquivo). */
export function catalogoDaMemoria(chunks: readonly Chunk[], tipo?: TipoDeMemoria): EntradaDaMemoria[] {
  const porArquivo = new Map<string, Chunk[]>();
  for (const c of chunks) porArquivo.set(c.file, [...(porArquivo.get(c.file) ?? []), c]);
  const saida: EntradaDaMemoria[] = [];
  for (const [file, lista] of [...porArquivo].sort((a, b) => a[0].localeCompare(b[0]))) {
    const kind = tipoDaMemoria(file);
    if (tipo !== undefined && kind !== tipo) continue;
    const primeiro = lista[0];
    const titulo = /^#\s+(.+)$/m.exec(primeiro?.texto ?? '')?.[1]?.trim() ?? primeiro?.contexto.split(' > ')[0] ?? file;
    const data = lista.map((c) => DATA.exec(c.texto)?.[1]).find((d) => d !== undefined);
    saida.push({
      file,
      kind,
      ...(data ? { updated: data } : {}),
      title: titulo.slice(0, 120),
      source: primeiro?.source ?? '',
    });
  }
  return saida;
}
