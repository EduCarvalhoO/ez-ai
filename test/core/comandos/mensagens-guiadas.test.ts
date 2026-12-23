import { describe, expect, it } from 'vitest';
import { verificar as verificarFicha } from '../../../src/core/comandos/verificar.js';
import { conferirFichaDoProjeto, listar } from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

describe('mensagens guiadas no resto da CLI', () => {
  it('sem init, a recusa diz a pasta, o comando e o resultado esperado', async () => {
    const r = await listar({
      arquivos: arquivosEmMemoria({}),
      git: gitEmMemoria({}),
      relogio: relogioFixo(),
      identity: identidadeFixa(),
      harness: '0.0.0',
      tipoDeAtor: 'human',
    });
    const t = r.erros.join('\n');
    expect(r.code).toBe(1);
    expect(t).toMatch(/Passo a passo, no terminal, dentro da pasta do projeto \(\/memoria\)/);
    expect(t).toMatch(/1\. Rode: ezproof init/);
    expect(t).toMatch(/Esperado:/);
  });
});

describe('mensagens guiadas: fichas e propostas', () => {
  const c = () => ({
    arquivos: arquivosEmMemoria({}),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human' as const,
  });
  it('profile check e verify sem ficha dizem o comando e o resultado esperado', async () => {
    for (const r of [await conferirFichaDoProjeto(c()), await verificarFicha(c(), undefined)]) {
      const t = r.erros.join('\n');
      expect(t).toMatch(/1\. Rode: ezproof profile/);
      expect(t).toMatch(/Esperado:/);
    }
  });
});

describe('verify de arquivo inexistente', () => {
  it('diz o que conferir e dá exemplo', async () => {
    const r = await verificarFicha(
      {
        arquivos: arquivosEmMemoria({}),
        git: gitEmMemoria({}),
        relogio: relogioFixo(),
        identity: identidadeFixa(),
        harness: '0.0.0',
        tipoDeAtor: 'human',
      },
      'nao-existe.txt',
    );
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('Confira se o arquivo existe');
  });
});
