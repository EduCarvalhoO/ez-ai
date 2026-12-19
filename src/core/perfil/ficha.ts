// Ficha do projeto (Sprint 23, passo 3): `.harness/project-profile.json`. Cada afirmação cita o arquivo que a prova;
// o que o código não responde (escala, desempenho, disponibilidade) fica `pending` até uma pessoa responder.
import type { StackDetectada } from './stacks.js';

export const SECOES_OBRIGATORIAS = [
  'stacks',
  'modules',
  'features',
  'reusables',
  'nonFunctional',
  'architecture',
] as const;
export const PERGUNTAS_NAO_FUNCIONAIS = ['scale', 'performance', 'availability'] as const;

export interface FichaDoProjeto {
  readonly profileVersion: 0;
  readonly stacks: readonly StackDetectada[];
  readonly modules: readonly { readonly name: string; readonly source: string }[];
  readonly features: readonly { readonly name: string; readonly source: string }[];
  readonly reusables: readonly { readonly name: string; readonly source: string }[];
  readonly nonFunctional: Readonly<Record<(typeof PERGUNTAS_NAO_FUNCIONAIS)[number], string | null>>;
  readonly architecture: { readonly summary: string | null; readonly source: string | null };
}

export function montarFicha(
  stacks: readonly StackDetectada[],
  modulos: readonly string[],
  arquitetura: { readonly summary: string; readonly source: string } | undefined,
): FichaDoProjeto {
  return {
    profileVersion: 0,
    stacks,
    modules: modulos.map((name) => ({ name, source: name })),
    features: [],
    reusables: [],
    nonFunctional: { scale: null, performance: null, availability: null },
    architecture: arquitetura ?? { summary: null, source: null },
  };
}

/** Problemas que o gate G0 recusa: seção ausente, afirmação sem fonte e pergunta não funcional sem resposta. */
export function conferirFicha(texto: string): { readonly erros: string[]; readonly pendentes: string[] } {
  const erros: string[] = [];
  const pendentes: string[] = [];
  let f: Record<string, unknown>;
  try {
    const lido: unknown = JSON.parse(texto);
    if (typeof lido !== 'object' || lido === null || Array.isArray(lido)) throw new Error('não é objeto');
    f = lido as Record<string, unknown>;
  } catch {
    return { erros: ['project-profile.json não é um objeto JSON válido'], pendentes };
  }
  for (const s of SECOES_OBRIGATORIAS) if (!(s in f)) erros.push(`falta a seção "${s}"`);
  if (Array.isArray(f.stacks) && f.stacks.length === 0) erros.push('"stacks" está vazia: nenhuma stack detectada');
  for (const s of ['stacks', 'modules', 'features', 'reusables'] as const) {
    const lista = f[s];
    if (!Array.isArray(lista)) continue;
    lista.forEach((item: unknown, i) => {
      const fonte = typeof item === 'object' && item !== null ? (item as { source?: unknown }).source : undefined;
      if (typeof fonte !== 'string' || fonte.length === 0) erros.push(`${s}[${i}] sem "source" (arquivo que prova)`);
    });
  }
  const nf = f.nonFunctional;
  for (const p of PERGUNTAS_NAO_FUNCIONAIS) {
    const v = typeof nf === 'object' && nf !== null ? (nf as Record<string, unknown>)[p] : undefined;
    if (typeof v !== 'string' || v.trim().length === 0) pendentes.push(`nonFunctional.${p}`);
  }
  const arq = f.architecture;
  const resumo = typeof arq === 'object' && arq !== null ? (arq as { summary?: unknown }).summary : undefined;
  if (typeof resumo !== 'string' || resumo.trim().length === 0) pendentes.push('architecture.summary');
  return { erros, pendentes };
}
