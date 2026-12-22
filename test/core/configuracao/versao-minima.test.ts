import { describe, expect, it } from 'vitest';
import { tagsPermitidas, versaoMinimaDe } from '../../../src/core/configuracao/origem.js';

const OFICIAL = 'https://github.com/EduCarvalhoO/workflow-feature';

describe('vers?o m?nima dos pacotes oficiais (ADR-0059)', () => {
  it('o workflow-feature s? aceita tags a partir da 0.12.0, sem diferenciar caixa da URL', () => {
    expect(versaoMinimaDe(OFICIAL)).toBe('0.12.0');
    expect(tagsPermitidas(OFICIAL, ['v0.10.0', 'v0.11.0', 'v0.12.0', 'v0.13.1', 'v1.0.0'])).toEqual([
      'v0.12.0',
      'v0.13.1',
      'v1.0.0',
    ]);
  });

  it('a 0.11.0 (comando ez-ai nos hooks) fica de fora; origem de terceiros passa inteira', () => {
    expect(tagsPermitidas(OFICIAL, ['v0.11.0'])).toEqual([]);
    expect(versaoMinimaDe('https://github.com/acme/pacote')).toBeUndefined();
    expect(tagsPermitidas('https://github.com/acme/pacote', ['v0.1.0'])).toEqual(['v0.1.0']);
  });
});
