// Instalação da guarda nas outras IAs (ADR-0073): arquivos de hook por IA, idempotência, preservação do que é de
// outros donos, uninstall e o lançador de verdade (sai com 2 em qualquer falha).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { adapterAgentsMd } from '../../../src/adapters/agents-md/index.js';
import { adapterClaudeCode } from '../../../src/adapters/claude-code/index.js';
import { adapterCopilot } from '../../../src/adapters/copilot/index.js';
import { adapterCursor } from '../../../src/adapters/cursor/index.js';
import { adapterGeminiCli } from '../../../src/adapters/gemini-cli/index.js';
import {
  LANCADOR_DA_GUARDA,
  comGuardaDoCursor,
  comGuardaDoGemini,
  hookDoCopilot,
  semGuardaDoCursor,
  semGuardaDoGemini,
  textoDoLancador,
  tirarGuardaDeOutrasIAs,
} from '../../../src/core/comandos/arranque-de-outras-ias.js';
import { type Contexto, init, manterArranque } from '../../../src/core/index.js';
import { comArquivosYaml } from '../../../src/core/configuracao/yaml-virtual.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

async function projeto(ambientes: string[]): Promise<Contexto> {
  const ctx: Contexto = {
    arquivos: comArquivosYaml(arquivosEmMemoria({})),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
    adapters: [adapterClaudeCode, adapterCopilot, adapterAgentsMd, adapterGeminiCli, adapterCursor],
  };
  expect((await init(ctx, { dryRun: false, environments: ambientes })).erros).toEqual([]);
  return ctx;
}

describe('manterArranque: guarda das outras IAs', () => {
  it('instala só o que está ligado: Copilot, Cursor e Gemini, e o lançador', async () => {
    const ctx = await projeto(['copilot', 'cursor', 'gemini-cli']);
    const saida = await manterArranque(ctx);
    expect(saida.join('\n')).toContain(LANCADOR_DA_GUARDA);
    expect(await ctx.arquivos.read(LANCADOR_DA_GUARDA)).toBe(textoDoLancador());
    expect(await ctx.arquivos.read('.github/hooks/ezproof.json')).toBe(hookDoCopilot());
    const cursor = JSON.parse(await ctx.arquivos.read('.cursor/hooks.json'));
    expect(cursor.hooks.beforeShellExecution[0]).toMatchObject({
      failClosed: true,
      command: 'node .harness/guard.cjs cursor',
    });
    expect(Object.keys(cursor.hooks).sort()).toEqual(['beforeReadFile', 'beforeShellExecution', 'preToolUse']);
    const gemini = JSON.parse(await ctx.arquivos.read('.gemini/settings.json'));
    expect(gemini.hooks.BeforeTool[0].hooks[0].command).toBe('node .harness/guard.cjs gemini');
    expect(await ctx.arquivos.existe('.claude/settings.json')).toBe(false);
  });

  it('IA desligada não ganha arquivo; só Claude Code não cria o lançador', async () => {
    const ctx = await projeto(['claude-code']);
    await manterArranque(ctx);
    for (const f of [LANCADOR_DA_GUARDA, '.github/hooks/ezproof.json', '.cursor/hooks.json', '.gemini/settings.json'])
      expect(await ctx.arquivos.existe(f), f).toBe(false);
  });

  it('é idempotente e refaz hook enfraquecido', async () => {
    const ctx = await projeto(['cursor', 'gemini-cli', 'copilot']);
    await manterArranque(ctx);
    expect((await manterArranque(ctx)).join('\n')).not.toContain('hooks.json');
    const c = JSON.parse(await ctx.arquivos.read('.cursor/hooks.json'));
    c.hooks.beforeShellExecution[0].failClosed = false;
    await ctx.arquivos.gravar('.cursor/hooks.json', JSON.stringify(c));
    await ctx.arquivos.gravar('.github/hooks/ezproof.json', '{}');
    await manterArranque(ctx);
    expect(JSON.parse(await ctx.arquivos.read('.cursor/hooks.json')).hooks.beforeShellExecution[0].failClosed).toBe(
      true,
    );
    expect(await ctx.arquivos.read('.github/hooks/ezproof.json')).toBe(hookDoCopilot());
  });
});

describe('mesclas de arquivos compartilhados', () => {
  it('Cursor e Gemini preservam o que é de outros donos e o uninstall tira só o nosso', () => {
    const cursor = JSON.stringify({
      version: 1,
      hooks: { beforeShellExecution: [{ command: './meu.sh' }], stop: [{ command: 'x' }] },
    });
    const c = comGuardaDoCursor(cursor);
    if ('erro' in c) throw new Error(c.erro);
    const lista = JSON.parse(c.texto).hooks.beforeShellExecution as { command: string }[];
    expect(lista.map((h) => h.command)).toEqual(['node .harness/guard.cjs cursor', './meu.sh']);
    const volta = semGuardaDoCursor(c.texto);
    if ('erro' in volta) throw new Error(volta.erro);
    expect(JSON.parse(volta.texto)).toEqual(JSON.parse(cursor));

    const gem = JSON.stringify({
      theme: 'x',
      hooks: { BeforeTool: [{ matcher: 'a', hooks: [{ type: 'command', command: 'meu' }] }] },
    });
    const g = comGuardaDoGemini(gem);
    if ('erro' in g) throw new Error(g.erro);
    expect(JSON.parse(g.texto).theme).toBe('x');
    expect(JSON.parse(g.texto).hooks.BeforeTool).toHaveLength(2);
    const gv = semGuardaDoGemini(g.texto);
    if ('erro' in gv) throw new Error(gv.erro);
    expect(JSON.parse(gv.texto)).toEqual(JSON.parse(gem));
  });

  it('JSON inválido ou de forma errada não é tocado (erro, nada gravado)', () => {
    expect('erro' in comGuardaDoCursor('{')).toBe(true);
    expect('erro' in comGuardaDoCursor('[]')).toBe(true);
    expect('erro' in comGuardaDoCursor(JSON.stringify({ hooks: { preToolUse: 'x' } }))).toBe(true);
    expect('erro' in comGuardaDoGemini(JSON.stringify({ hooks: { BeforeTool: {} } }))).toBe(true);
  });

  it('uninstall apaga o arquivo do Copilot e limpa os outros dois', async () => {
    const ctx = await projeto(['copilot', 'cursor', 'gemini-cli']);
    await manterArranque(ctx);
    await ctx.arquivos.gravar(
      '.gemini/settings.json',
      JSON.stringify({ ...JSON.parse(await ctx.arquivos.read('.gemini/settings.json')), tema: 'a' }),
    );
    const saida = await tirarGuardaDeOutrasIAs(ctx, false);
    expect(saida.length).toBe(3);
    expect(await ctx.arquivos.existe('.github/hooks/ezproof.json')).toBe(false);
    expect(JSON.parse(await ctx.arquivos.read('.gemini/settings.json'))).toEqual({ tema: 'a' });
  });
});

describe('lançador (processo de verdade)', () => {
  // No macOS a pasta temporária é um atalho (/var -> /private/var) e o Node devolve o caminho real do lançador.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'ezproof-lancador-')));
  const rodar = (entrada: string, ia: string) =>
    spawnSync(process.execPath, [join(dir, '.harness', 'guard.cjs'), ia], {
      input: entrada,
      encoding: 'utf8',
      cwd: tmpdir(),
      env: { ...process.env, PATH: '' },
    });

  it('sem o ezproof instalado sai com 2 (barra); com um ezproof que falha, também; com um que passa, sai 0', () => {
    mkdirSync(join(dir, '.harness'), { recursive: true });
    writeFileSync(join(dir, '.harness', 'guard.cjs'), textoDoLancador());
    const sem = rodar('{}', 'cursor');
    expect(sem.status).toBe(2);
    expect(sem.stderr).toContain('nao encontrado');
    const cli = join(dir, 'node_modules', 'ezproof', 'dist', 'cli');
    mkdirSync(cli, { recursive: true });
    writeFileSync(
      join(cli, 'index.js'),
      "const a=process.argv.slice(2);process.stdout.write(JSON.stringify(a));process.exit(process.argv[4]==='falha'?1:0)",
    );
    const ok = rodar('{}', 'copilot');
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout)).toEqual(['hook', 'guard', 'copilot', '--project', dir]);
    expect(rodar('{}', 'falha').status).toBe(2);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('correções da revisão (ADR-0073)', () => {
  it('Gemini: hook de outro dono no mesmo grupo do nosso fica, na instalação e na saída', () => {
    const terceiro = { type: 'command', command: 'meu-hook' };
    const gem = JSON.stringify({
      hooks: {
        BeforeTool: [
          { matcher: '.*', hooks: [terceiro, { type: 'command', command: 'node .harness/guard.cjs gemini' }] },
        ],
      },
    });
    const g = comGuardaDoGemini(gem);
    if ('erro' in g) throw new Error(g.erro);
    expect(g.texto).toContain('meu-hook');
    expect(JSON.parse(g.texto).hooks.BeforeTool).toHaveLength(2);
    const v = semGuardaDoGemini(g.texto);
    if ('erro' in v) throw new Error(v.erro);
    expect(JSON.parse(v.texto).hooks.BeforeTool).toEqual([{ matcher: '.*', hooks: [terceiro] }]);
  });

  it('"hooks" de forma errada é recusado, não sobrescrito', () => {
    for (const ruim of [JSON.stringify({ hooks: ['TERCEIRO'] }), JSON.stringify({ hooks: 'x' })]) {
      expect('erro' in comGuardaDoCursor(ruim)).toBe(true);
      expect('erro' in comGuardaDoGemini(ruim)).toBe(true);
      expect('erro' in semGuardaDoCursor(ruim)).toBe(true);
      expect('erro' in semGuardaDoGemini(ruim)).toBe(true);
    }
  });

  it('IA tirada de environments perde o hook; sem nenhuma IA o lançador também sai', async () => {
    const ctx = await projeto(['copilot', 'cursor']);
    await manterArranque(ctx);
    expect(await ctx.arquivos.existe('.cursor/hooks.json')).toBe(true);
    const cfg = await ctx.arquivos.read('.harness/ezproof.yaml');
    await ctx.arquivos.gravar('.harness/ezproof.yaml', cfg.replace(/ *- cursor\n/u, ''));
    const saida = await manterArranque(ctx);
    expect(saida.join('\n')).toContain('guarda do ezproof tirada');
    expect(JSON.parse(await ctx.arquivos.read('.cursor/hooks.json')).hooks).toEqual({});
    expect(await ctx.arquivos.existe('.github/hooks/ezproof.json')).toBe(true);
  });

  it('uninstall apaga o arquivo do Copilot mesmo editado à mão', async () => {
    const ctx = await projeto(['copilot']);
    await manterArranque(ctx);
    const atual = await ctx.arquivos.read('.github/hooks/ezproof.json');
    await ctx.arquivos.gravar('.github/hooks/ezproof.json', atual.replace('"timeoutSec": 30', '"timeoutSec": 99'));
    await tirarGuardaDeOutrasIAs(ctx, false);
    expect(await ctx.arquivos.existe('.github/hooks/ezproof.json')).toBe(false);
  });
});
