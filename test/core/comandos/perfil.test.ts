import { describe, expect, it } from 'vitest';
import { type Contexto, conferirFichaDoProjeto, gerarFicha } from '../../../src/core/index.js';
import { comandosDoNode } from '../../../src/core/perfil/stacks.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

function ctx(inicial: Record<string, string>): Contexto {
  return {
    arquivos: arquivosEmMemoria(inicial),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  };
}
const NODE = JSON.stringify({ scripts: { test: 'vitest', lint: 'biome lint', 'test:coverage': 'vitest --coverage' } });

describe('ficha do projeto e perfis de stack', () => {
  it('usa só os scripts que o package.json tem', () => {
    expect(comandosDoNode(NODE)).toEqual({ test: 'npm test', lint: 'npm run lint', coverage: 'npm run test:coverage' });
    expect(comandosDoNode('não é json')).toEqual({});
  });

  it('detecta stacks na raiz e em subpastas, citando o arquivo que prova', async () => {
    const c = ctx({ 'package.json': NODE, 'backend/go.mod': 'module x', 'src/a/b.ts': '' });
    const r = await gerarFicha(c, { dryRun: false });
    expect(r.code).toBe(0);
    const ficha = JSON.parse(await c.arquivos.read('.harness/project-profile.json'));
    expect(ficha.stacks.map((s: { id: string; source: string }) => [s.id, s.source])).toEqual([
      ['node', 'package.json'],
      ['go', 'backend/go.mod'],
    ]);
    expect(ficha.modules).toEqual([{ name: 'src/a', source: 'src/a' }]);
  });

  it('dry-run não grava, e o passo a passo diz o que preencher', async () => {
    const c = ctx({ 'package.json': NODE });
    const r = await gerarFicha(c, { dryRun: true });
    expect(await c.arquivos.existe('.harness/project-profile.json')).toBe(false);
    expect(r.output.join('\n')).toContain('Abra no seu editor o arquivo .harness/project-profile.json');
  });

  it('check recusa ficha ausente, com pendências e aceita a completa; regerar mantém as respostas', async () => {
    const c = ctx({ 'package.json': NODE });
    expect((await conferirFichaDoProjeto(c)).code).toBe(1);
    await gerarFicha(c, { dryRun: false });
    const incompleta = await conferirFichaDoProjeto(c);
    expect(incompleta.code).toBe(1);
    expect(incompleta.erros.join('\n')).toContain('nonFunctional.scale');
    const f = JSON.parse(await c.arquivos.read('.harness/project-profile.json'));
    f.nonFunctional = { scale: '100 usuários', performance: '200 ms', availability: '99%' };
    f.architecture = { summary: 'monolito', source: 'README.md' };
    await c.arquivos.gravar('.harness/project-profile.json', JSON.stringify(f));
    await gerarFicha(c, { dryRun: false });
    expect(await conferirFichaDoProjeto(c)).toMatchObject({ code: 0, output: ['ficha completa'] });
  });

  it('recusa stacks vazias e itens sem fonte', async () => {
    const c = ctx({
      '.harness/project-profile.json': JSON.stringify({
        stacks: [],
        modules: [{ name: 'x' }],
        features: [],
        reusables: [],
        nonFunctional: {},
        architecture: {},
      }),
    });
    const r = await conferirFichaDoProjeto(c);
    expect(r.erros.join('\n')).toContain('nenhuma stack detectada');
    expect(r.erros.join('\n')).toContain('modules[0] sem "source"');
  });
});
