import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('mensagens do doctor', () => {
  it('nenhuma mensagem de aviso traz ${...} sem interpolar', () => {
    const fonte = readFileSync('src/core/comandos/leitura.ts', 'utf8');
    const linhasComAspasSimples = fonte.split('\n').filter((l) => /'aviso\s.*\$\{/u.test(l));
    expect(linhasComAspasSimples).toEqual([]);
  });
});
