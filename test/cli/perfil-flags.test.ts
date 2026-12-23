import { describe, expect, it } from 'vitest';
import { lerArgumentos } from '../../src/cli/args.js';

describe('profile: flags da ficha', () => {
  it('lê as quatro flags com texto com espaços', () => {
    const r = lerArgumentos(['profile', '--scale', 'mil por dia', '--architecture', 'monolito em camadas']);
    expect(r).toMatchObject({
      respostasDaFicha: { 'nonFunctional.scale': 'mil por dia', 'architecture.summary': 'monolito em camadas' },
    });
  });
  it('flag sem texto ou em outro comando é recusada', () => {
    expect(JSON.stringify(lerArgumentos(['profile', '--scale']))).toContain('precisa de um texto');
    expect(JSON.stringify(lerArgumentos(['list', '--scale', 'x']))).toMatch(/n(ã|\\u00e3)o reconhecido/);
  });
});
