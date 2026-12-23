import { describe, expect, it } from 'vitest';
import { comArquivosYaml } from '../../../src/core/configuracao/yaml-virtual.js';
import {
  comBlocoDoGitignore,
  comHookDeArranque,
  semBlocoDoGitignore,
  semHookDeArranque,
} from '../../../src/core/comandos/arranque-do-projeto.js';
import { type Contexto, desinstalar, init } from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

function projeto(ator: Contexto['tipoDeAtor'] = 'human') {
  const base = arquivosEmMemoria({});
  const ctx: Contexto = {
    arquivos: comArquivosYaml(base),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: ator,
  };
  return { ctx, base };
}

async function iniciado(ator: Contexto['tipoDeAtor'] = 'human') {
  const p = projeto(ator);
  await init(p.ctx, { dryRun: false });
  const hook = comHookDeArranque(
    JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'outro' }] }] } }),
  );
  if ('erro' in hook) throw new Error(hook.erro);
  await p.ctx.arquivos.gravar('.claude/settings.json', hook.texto);
  await p.ctx.arquivos.gravar('.gitignore', comBlocoDoGitignore('node_modules/\n', ['.harness/cache/']));
  await p.ctx.arquivos.gravar('.harness/local/minha-regra.md', 'minha customização');
  await p.ctx.arquivos.gravar('.harness/cache/x.txt', 'cache');
  return p;
}

const SIM = async () => 'Desinstalar';
const NAO = async () => 'talvez';

describe('uninstall', () => {
  it('recusa agente, CI e terminal ausente sem alterar nada', async () => {
    for (const [ator, perguntar] of [
      ['agent', SIM],
      ['ci', SIM],
      ['human', undefined],
    ] as const) {
      const p = await iniciado(ator);
      const antes = [...p.base.mapa.keys()].sort();
      const r = await desinstalar(p.ctx, { dryRun: false }, perguntar);
      expect(r.code, ator).toBe(1);
      expect(r.erros.join('\n')).toContain('decisão de pessoa');
      expect([...p.base.mapa.keys()].sort()).toEqual(antes);
    }
  });

  it('confirmação errada não altera nada', async () => {
    const p = await iniciado();
    const antes = [...p.base.mapa.keys()].sort();
    const r = await desinstalar(p.ctx, { dryRun: false }, NAO);
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('não confirmada');
    expect([...p.base.mapa.keys()].sort()).toEqual(antes);
  });

  it('--dry-run mostra o plano, não pergunta e não altera (inclusive para agente)', async () => {
    const p = await iniciado('agent');
    const antes = [...p.base.mapa.keys()].sort();
    const r = await desinstalar(p.ctx, { dryRun: true }, undefined);
    expect(r.code).toBe(0);
    expect(r.output.join('\n')).toContain('dry-run: nada foi alterado');
    expect(r.output.join('\n')).toContain('Fica intacto');
    expect([...p.base.mapa.keys()].sort()).toEqual(antes);
  });

  it('com confirmação: guarda cópia, tira hooks e bloco, apaga .harness e preserva log e customização', async () => {
    const p = await iniciado();
    const r = await desinstalar(p.ctx, { dryRun: false }, SIM);
    expect(r.code, r.erros.join()).toBe(0);
    const chaves = [...p.base.mapa.keys()];
    // cópia
    expect(
      chaves.some((c) => c.startsWith('.ezproof-backup/desinstalar-') && c.endsWith('/.claude/settings.json')),
    ).toBe(true);
    expect(chaves.some((c) => c.startsWith('.ezproof-backup/') && c.includes('/.harness/'))).toBe(true);
    // preservados
    expect(chaves).toContain('.harness/local/minha-regra.md');
    expect(chaves.some((c) => c.startsWith('.harness/audit/'))).toBe(true);
    // removidos
    expect(chaves).not.toContain('.harness/cache/x.txt');
    expect(chaves.some((c) => c === '.harness/config.json' || c === '.harness/ezproof.yaml')).toBe(false);
    // hooks nossos fora, o de outro dono fica; .gitignore sem o bloco e com o resto
    const settings = JSON.parse(p.base.mapa.get('.claude/settings.json') ?? '{}');
    expect(JSON.stringify(settings)).toContain('"outro"');
    expect(JSON.stringify(settings)).not.toContain('ezproof-arranque');
    expect(p.base.mapa.get('.gitignore')).toBe('node_modules/\n');
    expect(r.output.join('\n')).toContain('npm rm ezproof');
  });

  it('projeto sem configuração: nada a desinstalar', async () => {
    const r = await desinstalar(projeto().ctx, { dryRun: false }, SIM);
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('Não há o que desinstalar');
  });

  it('config com erro: mostra o erro, não diz só "não há o que desinstalar"', async () => {
    const a = await iniciado();
    await a.base.gravar('.harness/ezproof.yaml', 'packages: [');
    const r = await desinstalar(a.ctx, { dryRun: false }, SIM);
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('Nada foi alterado');
    expect(r.erros.length).toBeGreaterThan(2);
  });

  it('settings.json inválido ou marcas do .gitignore fora de par: recusa antes de mexer', async () => {
    const a = await iniciado();
    await a.ctx.arquivos.gravar('.claude/settings.json', '{ não é json');
    expect((await desinstalar(a.ctx, { dryRun: false }, SIM)).erros.join('\n')).toContain('Nada foi alterado');
    const b = await iniciado();
    await b.ctx.arquivos.gravar(
      '.gitignore',
      '# >>> ezproof (gerenciado pelo ezproof; não edite à mão) >>>\nsó o início\n',
    );
    const r = await desinstalar(b.ctx, { dryRun: false }, SIM);
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('fora de par');
    expect(b.base.mapa.has('.harness/local/minha-regra.md')).toBe(true);
  });
});

describe('semHookDeArranque e semBlocoDoGitignore', () => {
  it('são o inverso dos que instalam, e idempotentes', () => {
    const com = comHookDeArranque(undefined);
    if ('erro' in com) throw new Error(com.erro);
    const sem = semHookDeArranque(com.texto);
    expect('texto' in sem && JSON.parse(sem.texto)).toEqual({});
    if ('erro' in sem) throw new Error(sem.erro);
    expect(semHookDeArranque(sem.texto)).toEqual({ texto: sem.texto, mudou: false });
    const g = comBlocoDoGitignore('a\n', ['.harness/cache/']);
    expect(semBlocoDoGitignore(g)).toEqual({ texto: 'a\n', mudou: true });
    expect(semBlocoDoGitignore('a\n')).toEqual({ texto: 'a\n', mudou: false });
  });
  it('JSON inválido ou não objeto devolve erro', () => {
    expect(semHookDeArranque('{')).toHaveProperty('erro');
    expect(semHookDeArranque('[]')).toHaveProperty('erro');
  });
});
