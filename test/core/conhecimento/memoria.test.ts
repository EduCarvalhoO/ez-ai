import { describe, expect, it } from 'vitest';
import type { Chunk } from '../../../src/core/conhecimento/chunks.js';
import { catalogoDaMemoria, tipoDaMemoria } from '../../../src/core/conhecimento/memoria.js';

const chunk = (file: string, texto: string): Chunk => ({
  source: 'projeto:docs',
  file,
  linhaInicio: 1,
  linhaFim: 3,
  contexto: file,
  texto,
});

describe('memória em camadas', () => {
  it('classifica pelo caminho', () => {
    expect(tipoDaMemoria('docs/adr/0001-x.md')).toBe('decision');
    expect(tipoDaMemoria('docs/specs/a.md')).toBe('spec');
    expect(tipoDaMemoria('docs/guias/a.md')).toBe('guide');
    expect(tipoDaMemoria('docs/gotchas.md')).toBe('gotcha');
    expect(tipoDaMemoria('docs/encerramento/f1.md')).toBe('closure');
    expect(tipoDaMemoria('src/core/a.ts')).toBe('code');
    expect(tipoDaMemoria('README.md')).toBe('doc');
  });

  it('monta o catálogo com título e data, e filtra por tipo', () => {
    const cs = [
      chunk('docs/adr/0001-x.md', '# ADR 1\n\n> Status: Aceito · Atualizado: 2026-11-02\n'),
      chunk('docs/adr/0001-x.md', 'outro trecho'),
      chunk('src/a.ts', 'export const a = 1;'),
    ];
    expect(catalogoDaMemoria(cs)).toEqual([
      { file: 'docs/adr/0001-x.md', kind: 'decision', updated: '2026-11-02', title: 'ADR 1', source: 'projeto:docs' },
      { file: 'src/a.ts', kind: 'code', title: 'src/a.ts', source: 'projeto:docs' },
    ]);
    expect(catalogoDaMemoria(cs, 'code')).toHaveLength(1);
  });
});
