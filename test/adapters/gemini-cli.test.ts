// Gemini CLI, Codex e Cursor (ADR-0055, AC-4). Item de spec: sprint-37-sdd. Mesmo desenho do teste do AGENTS.md.
import { describe, expect, it } from 'vitest';
import { adapterAgentsMd } from '../../src/adapters/agents-md/index.js';
import { adapterGeminiCli } from '../../src/adapters/gemini-cli/index.js';
import { lerArgumentos } from '../../src/cli/args.js';
import { adicionar, aplicar, type Contexto, importar, init, remover } from '../../src/core/index.js';
import { AMBIENTES, APELIDOS_DE_AMBIENTE } from '../../src/core/manifesto/schema.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';
import { arquivosDoStarter } from '../helpers/starter.js';

const SEM_OPCOES = { nomes: [], approve: [], force: false, acceptPermissions: false, dryRun: false };
const PASTA = 'local-packages/starter';
const BLOCO = 'eduardo-starter-convencoes';

async function projeto(ambientes: string[]) {
  const arquivos = arquivosEmMemoria({});
  const ctx: Contexto & { arquivos: typeof arquivos } = {
    arquivos,
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
    adapters: [adapterAgentsMd, adapterGeminiCli],
  };
  const i = await init(ctx, { dryRun: false, environments: ambientes });
  expect(i.erros).toEqual([]);
  for (const [caminho, conteudo] of Object.entries(arquivosDoStarter())) {
    await arquivos.gravar(`${PASTA}/${caminho}`, conteudo);
  }
  expect((await adicionar(ctx, { source: `local:${PASTA}`, dryRun: false })).erros).toEqual([]);
  return ctx;
}

describe('AC-4 Gemini CLI: GEMINI.md em blocos', () => {
  it('AC-4 apply escreve só as instruções em blocos do GEMINI.md, preserva o texto da pessoa e avisa o resto', async () => {
    const ctx = await projeto(['gemini-cli']);
    await ctx.arquivos.gravar('GEMINI.md', '# Meu projeto\n\nRegra minha.\n');
    const r = await aplicar(ctx, SEM_OPCOES);
    expect(r.erros).toEqual([]);
    const texto = await ctx.arquivos.read('GEMINI.md');
    expect(texto.startsWith('# Meu projeto\n\nRegra minha.\n')).toBe(true);
    expect(texto).toContain(`<!-- ezproof:inicio ${BLOCO} -->`);
    expect(texto).toContain('Conventional Commits');
    expect(r.output.join('\n')).toMatch(/agent "revisor" não se aplica a gemini-cli/u);
    expect(await ctx.arquivos.existe('AGENTS.md')).toBe(false);
    expect(await ctx.arquivos.existe('.claude/rules/eduardo-starter-convencoes.md')).toBe(false);
  });

  it('AC-4 segundo apply não muda nada e remove tira só o bloco', async () => {
    const ctx = await projeto(['gemini-cli']);
    await ctx.arquivos.gravar('GEMINI.md', '# Meu projeto\n');
    await aplicar(ctx, SEM_OPCOES);
    const depois = await ctx.arquivos.read('GEMINI.md');
    expect((await aplicar(ctx, SEM_OPCOES)).erros).toEqual([]);
    expect(await ctx.arquivos.read('GEMINI.md')).toBe(depois);
    expect((await remover(ctx, { name: 'eduardo/starter', force: false, dryRun: false })).erros).toEqual([]);
    expect((await ctx.arquivos.read('GEMINI.md')).trim()).toBe('# Meu projeto');
  });

  it('AC-4 bloco do GEMINI.md editado à mão trava o apply seguinte, e marcador torto também', async () => {
    const ctx = await projeto(['gemini-cli']);
    await aplicar(ctx, SEM_OPCOES);
    await ctx.arquivos.gravar(
      'GEMINI.md',
      (await ctx.arquivos.read('GEMINI.md')).replace('Conventional Commits', 'Outra coisa'),
    );
    await ctx.arquivos.gravar(`${PASTA}/instrucoes/convencoes.md`, '# Convenções\n\n- Mudou no pacote.\n');
    const r = await aplicar(ctx, SEM_OPCOES);
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toMatch(/editad/u);
    const torto = await projeto(['gemini-cli']);
    await torto.arquivos.gravar('GEMINI.md', '<!-- ezproof:inicio x -->\nsem fim\n');
    expect((await aplicar(torto, SEM_OPCOES)).erros.join('\n')).toContain('não foi fechado');
  });

  it('AC-4 com os dois ambientes, cada arquivo recebe o seu bloco', async () => {
    const ctx = await projeto(['agents-md', 'gemini-cli']);
    expect((await aplicar(ctx, SEM_OPCOES)).erros).toEqual([]);
    expect(await ctx.arquivos.read('AGENTS.md')).toContain(`<!-- ezproof:inicio ${BLOCO} -->`);
    expect(await ctx.arquivos.read('GEMINI.md')).toContain(`<!-- ezproof:inicio ${BLOCO} -->`);
  });

  it('AC-4 import lê o GEMINI.md sem trazer de volta os blocos do próprio ezproof', async () => {
    const ctx = await projeto(['gemini-cli']);
    await ctx.arquivos.gravar('GEMINI.md', '# Regras\n\nUse tabs.\n');
    await aplicar(ctx, SEM_OPCOES);
    const r = await importar(ctx, { dryRun: false, output: 'saida/meu' });
    expect(r.erros).toEqual([]);
    const importado = await ctx.arquivos.read('saida/meu/instrucoes/gemini-md.md');
    expect(importado).toContain('Use tabs.');
    expect(importado).not.toContain('ezproof:inicio');
  });
});

describe('AC-4 nomes de ambiente: Codex e Cursor', () => {
  it('AC-4 gemini-cli é ambiente válido e opt-in; codex e cursor viram agents-md', () => {
    expect(AMBIENTES).toContain('gemini-cli');
    expect(APELIDOS_DE_AMBIENTE).toMatchObject({
      codex: ['agents-md'],
      cursor: ['agents-md', 'cursor'],
      gemini: ['gemini-cli'],
    });
    const a = lerArgumentos(['init', '--environments', 'claude-code,codex,cursor,gemini']);
    expect(typeof a).toBe('object');
    if (typeof a === 'object') expect(a.environments).toEqual(['claude-code', 'agents-md', 'cursor', 'gemini-cli']);
  });

  it('AC-4 nome desconhecido passa intacto para o init recusá-lo', async () => {
    const a = lerArgumentos(['init', '--environments', 'vim']);
    expect(typeof a === 'object' && a.environments).toEqual(['vim']);
    const ctx: Contexto = {
      arquivos: arquivosEmMemoria({}),
      git: gitEmMemoria({}),
      relogio: relogioFixo(),
      identity: identidadeFixa(),
      harness: '0.0.0',
      tipoDeAtor: 'human',
    };
    const r = await init(ctx, { dryRun: false, environments: ['vim'] });
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toMatch(/gemini-cli/);
  });
});
