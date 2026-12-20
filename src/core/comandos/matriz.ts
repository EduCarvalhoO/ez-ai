// Comando `matrix` (ADR-0047): imprime a matriz pública do que cada ambiente bloqueia, gerada dos adapters.
import { gerarMatrizPublica } from '../matriz/matriz.js';
import type { Contexto, ResultadoDoComando } from './base.js';

export function matrizPublica(ctx: Contexto): Promise<ResultadoDoComando> {
  const adapters = ctx.adapters ?? [];
  if (adapters.length === 0) {
    return Promise.resolve({
      code: 1,
      output: [],
      erros: ['nenhum adapter carregado; a matriz sai dos adapters da CLI'],
    });
  }
  return Promise.resolve({ code: 0, output: gerarMatrizPublica(adapters).split('\n'), erros: [] });
}
