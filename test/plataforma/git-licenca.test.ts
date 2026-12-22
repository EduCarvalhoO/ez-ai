import { describe, expect, it } from 'vitest';
import { ambienteDaLicenca } from '../../src/plataforma/git.js';

const licenca = { token: 'ezl1.abcdefghijklmnop', servidor: 'https://licencas.ezproof.com.br' };
const busca = ['fetch', '--quiet', '--', 'https://licencas.ezproof.com.br/educarvalhoo/policy-soc2', 'a'.repeat(40)];

describe('ambienteDaLicenca (licença como senha do espelho, ADR-0061)', () => {
  it('manda a licença só pelo ambiente, presa à URL do host do servidor, sem seguir redirecionamento', () => {
    const env = ambienteDaLicenca(busca, licenca);
    expect(env.GIT_CONFIG_KEY_0).toBe('http.https://licencas.ezproof.com.br/.extraHeader');
    expect(env.GIT_CONFIG_VALUE_0).toBe('Authorization: Bearer ezl1.abcdefghijklmnop');
    expect(env.GIT_CONFIG_KEY_1).toBe('http.followRedirects');
    expect(env.GIT_CONFIG_VALUE_1).toBe('false');
    expect(env.GIT_CONFIG_COUNT).toBe('2');
  });

  it('não manda a licença para o github.com nem para outro host', () => {
    expect(ambienteDaLicenca(['ls-remote', '--', 'https://github.com/educarvalhoo/workflow-feature'], licenca)).toEqual(
      {},
    );
    expect(ambienteDaLicenca(['ls-remote', '--', 'https://licencas.evil.com.br/a/b'], licenca)).toEqual({});
    // Prefixo do nome não vale: o host tem de ser exatamente o do servidor.
    expect(ambienteDaLicenca(['ls-remote', '--', 'https://licencas.ezproof.com.br.evil.io/a/b'], licenca)).toEqual({});
  });

  it('sem licença, com servidor sem https ou com token malformado, não manda nada', () => {
    expect(ambienteDaLicenca(busca, undefined)).toEqual({});
    expect(ambienteDaLicenca(busca, { ...licenca, servidor: 'http://licencas.ezproof.com.br' })).toEqual({});
    expect(ambienteDaLicenca(busca, { ...licenca, servidor: 'não é url' })).toEqual({});
    // Quebra de linha no token injetaria outro cabeçalho.
    expect(ambienteDaLicenca(busca, { ...licenca, token: 'ezl1.abcdefghij\r\nX-Evil: 1' })).toEqual({});
  });

  it('comandos sem URL (init, rev-list, cat-file) não recebem a licença', () => {
    expect(ambienteDaLicenca(['init', '--quiet'], licenca)).toEqual({});
  });
});
