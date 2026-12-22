import { describe, expect, it } from 'vitest';
import { ambienteDaLicenca, mensagemDoEspelho } from '../../src/plataforma/git.js';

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

describe('mensagemDoEspelho: o texto certo para cada resposta do servidor (ADR-0061)', () => {
  const tem = { comLicenca: true, doEspelho: true };
  const sem = { comLicenca: false, doEspelho: true };
  const git401 = "fatal: could not read Username for 'https://licencas.ezproof.com.br': terminal prompts disabled";

  it('401 com licença: licença recusada; sem licença: pede para ativar', () => {
    expect(mensagemDoEspelho(git401, tem)).toContain('recusou a licença');
    expect(mensagemDoEspelho(git401, sem)).toContain('ezproof license activate');
  });

  it('402, 403, 429 e 5xx têm texto próprio', () => {
    const erro = (n: number) => `fatal: unable to access 'https://x/': The requested URL returned error: ${n}`;
    expect(mensagemDoEspelho(erro(402), tem)).toContain('suspensa ou sem pagamento');
    expect(mensagemDoEspelho(erro(403), tem)).toContain('plano sem as regras');
    expect(mensagemDoEspelho(erro(429), tem)).toContain('pedidos demais');
    expect(mensagemDoEspelho(erro(500), tem)).toContain('erro do servidor');
    expect(mensagemDoEspelho(erro(503), tem)).toContain('erro do servidor');
  });

  it('fora do espelho, ou erro de rede, cai na mensagem geral do git', () => {
    expect(mensagemDoEspelho(git401, { comLicenca: true, doEspelho: false })).toBeUndefined();
    expect(mensagemDoEspelho('fatal: Could not resolve host: licencas.ezproof.com.br', tem)).toBeUndefined();
  });
});
