import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('textos gravados no projeto', () => {
  it('o cabeçalho do ezproof.yaml não vem com acento quebrado (UTF-8 lido como Latin-1)', () => {
    const fonte = readFileSync('src/core/configuracao/yaml-virtual.ts', 'utf8');
    expect(fonte).not.toMatch(/Ã[\u0080-\u00bf]/u);
    expect(fonte).toContain('configuração do projeto');
  });
});
