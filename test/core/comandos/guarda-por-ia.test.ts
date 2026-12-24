// Guarda de ferramentas nas outras IAs (ADR-0072): tradução da entrada de cada IA, saída por IA, evento com a IA de
// origem e falha fechada. Entradas simuladas: ainda não há teste real no Copilot, no Cursor e no Gemini CLI.
import { describe, expect, it } from 'vitest';
import { executarGuarda } from '../../../src/core/comandos/guarda.js';
import { type Contexto, lerAuditoria } from '../../../src/core/index.js';
import { ambienteDaGuarda, traduzirChamada } from '../../../src/core/policy/guarda-por-ambiente.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const POLICY = JSON.stringify({
  mcpPolicyVersion: 0,
  rules: [
    { id: 'sem-env', effect: 'deny', tool: 'Read', param: 'file_path', patterns: ['*.env'], reason: 'segredos' },
    { id: 'sem-rm-rf', effect: 'deny', tool: 'Bash', param: 'command', patterns: ['*rm -rf*'], reason: 'apaga tudo' },
  ],
});
const COM_PROJETO = { '.harness/config.json': '{}', '.harness/mcp-policy.json': POLICY };

function ctx(inicial: Record<string, string> = COM_PROJETO): Contexto {
  return {
    arquivos: arquivosEmMemoria(inicial),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'agent',
  };
}
const j = (o: object) => JSON.stringify(o);

describe('nome da IA na CLI', () => {
  it('sem nome é o Claude Code; nomes conhecidos valem; desconhecido é recusado', () => {
    expect(ambienteDaGuarda(undefined)).toBe('claude-code');
    expect(ambienteDaGuarda('gemini')).toBe('gemini-cli');
    expect(ambienteDaGuarda('cursor')).toBe('cursor');
    expect(ambienteDaGuarda('copilot')).toBe('copilot');
    expect(ambienteDaGuarda('__proto__')).toBeUndefined();
    expect(ambienteDaGuarda('vscode')).toBeUndefined();
  });
});

describe('tradução da chamada', () => {
  it('Copilot CLI: toolName bash com toolArgs em texto JSON vira Bash/command', () => {
    const t = traduzirChamada('copilot', { toolName: 'bash', toolArgs: j({ command: 'ls' }), cwd: '/p' });
    expect(t).toMatchObject({ tool_name: 'Bash', tool_input: { command: 'ls' }, cwd: '/p' });
  });
  it('Copilot no VS Code: formato do Claude passa; nomes próprios são traduzidos', () => {
    expect(traduzirChamada('copilot', { tool_name: 'Edit', tool_input: { file_path: 'a' } })).toMatchObject({
      tool_name: 'Edit',
      tool_input: { file_path: 'a' },
    });
    expect(traduzirChamada('copilot', { tool_name: 'run_in_terminal', tool_input: { command: 'x' } })).toMatchObject({
      tool_name: 'Bash',
    });
    expect(traduzirChamada('copilot', { toolName: 'create', toolArgs: j({ path: '/a/b' }) })).toMatchObject({
      tool_name: 'Write',
      tool_input: { file_path: '/a/b' },
    });
  });
  it('Cursor: beforeShellExecution vira Bash, beforeReadFile vira Read, preToolUse Write vira Write', () => {
    expect(traduzirChamada('cursor', { hook_event_name: 'beforeShellExecution', command: 'rm -rf /' })).toMatchObject({
      tool_name: 'Bash',
      tool_input: { command: 'rm -rf /' },
    });
    expect(traduzirChamada('cursor', { hook_event_name: 'beforeReadFile', file_path: '/p/.env' })).toMatchObject({
      tool_name: 'Read',
      tool_input: { file_path: '/p/.env' },
    });
    expect(
      traduzirChamada('cursor', { hook_event_name: 'preToolUse', tool_name: 'Write', tool_input: { path: '/p/a' } }),
    ).toMatchObject({ tool_name: 'Write', tool_input: { file_path: '/p/a' } });
  });
  it('Gemini CLI: run_shell_command, write_file, replace e read_file', () => {
    const g = (tool_name: string, tool_input: object) => traduzirChamada('gemini-cli', { tool_name, tool_input });
    expect(g('run_shell_command', { command: 'ls' })).toMatchObject({ tool_name: 'Bash' });
    expect(g('write_file', { file_path: '/a' })).toMatchObject({ tool_name: 'Write', tool_input: { file_path: '/a' } });
    expect(g('replace', { file_path: '/a' })).toMatchObject({ tool_name: 'Edit' });
    expect(g('read_file', { absolute_path: '/a' })).toMatchObject({
      tool_name: 'Read',
      tool_input: { file_path: '/a' },
    });
  });
});

describe('guarda por IA', () => {
  const casos: { ia: 'copilot' | 'cursor' | 'gemini-cli'; proibida: object; livre: object; leitura: object }[] = [
    {
      ia: 'copilot',
      proibida: { toolName: 'bash', toolArgs: j({ command: 'rm -rf /' }) },
      livre: { toolName: 'bash', toolArgs: j({ command: 'npm test' }) },
      leitura: { toolName: 'view', toolArgs: j({ path: '/p/.env' }) },
    },
    {
      ia: 'cursor',
      proibida: { hook_event_name: 'beforeShellExecution', command: 'rm -rf /' },
      livre: { hook_event_name: 'beforeShellExecution', command: 'npm test' },
      leitura: { hook_event_name: 'beforeReadFile', file_path: '/p/.env' },
    },
    {
      ia: 'gemini-cli',
      proibida: { tool_name: 'run_shell_command', tool_input: { command: 'rm -rf /' } },
      livre: { tool_name: 'run_shell_command', tool_input: { command: 'npm test' } },
      leitura: { tool_name: 'read_file', tool_input: { file_path: '/p/.env' } },
    },
  ];
  for (const c of casos) {
    it(`${c.ia}: barra o proibido (código 1, motivo no erro), deixa passar o livre e barra o .env`, async () => {
      const x = ctx();
      const barrado = await executarGuarda(x, j(c.proibida), c.ia);
      expect(barrado.code).toBe(1);
      expect(barrado.erros.join('\n')).toContain('sem-rm-rf');
      expect((await executarGuarda(x, j(c.livre), c.ia)).code).toBe(0);
      expect((await executarGuarda(x, j(c.leitura), c.ia)).code).toBe(1);
    });
    it(`${c.ia}: o evento tool-denied traz a IA e nunca o comando`, async () => {
      const x = ctx();
      await executarGuarda(x, j(c.proibida), c.ia);
      const eventos = await lerAuditoria(x.arquivos);
      const ev = JSON.stringify(eventos);
      expect(ev).toContain('tool-denied');
      expect(ev).toContain(`"environment":"${c.ia}"`);
      expect(ev).not.toContain('rm -rf');
    });
  }

  it('Copilot e Cursor recebem a decisão em JSON na saída padrão', async () => {
    const x = ctx();
    const cp = await executarGuarda(x, j(casos[0]?.proibida ?? {}), 'copilot');
    expect(JSON.parse(cp.output[0] ?? '{}')).toMatchObject({ permissionDecision: 'deny' });
    const cu = await executarGuarda(x, j(casos[1]?.proibida ?? {}), 'cursor');
    expect(JSON.parse(cu.output[0] ?? '{}')).toMatchObject({ permission: 'deny' });
    const ok = await executarGuarda(x, j(casos[1]?.livre ?? {}), 'cursor');
    expect(JSON.parse(ok.output[0] ?? '{}')).toEqual({ permission: 'allow' });
    expect((await executarGuarda(x, j(casos[2]?.proibida ?? {}), 'gemini-cli')).output).toEqual([]);
  });

  it('falha fechada: entrada ilegível, sem ferramenta, ferramenta sem o campo e policy inválida barram em todas as IAs', async () => {
    for (const ia of ['copilot', 'cursor', 'gemini-cli'] as const) {
      expect((await executarGuarda(ctx(), 'não é json', ia)).code, ia).toBe(1);
      expect((await executarGuarda(ctx(), '', ia)).code, ia).toBe(1);
      expect((await executarGuarda(ctx(), j({ cwd: '/p' }), ia)).code, ia).toBe(1);
      const torta =
        ia === 'copilot'
          ? { toolName: 'bash', toolArgs: 'texto solto' }
          : ia === 'cursor'
            ? { hook_event_name: 'beforeShellExecution' }
            : { tool_name: 'run_shell_command', tool_input: {} };
      expect((await executarGuarda(ctx(), j(torta), ia)).code, ia).toBe(1);
      const ruim = ctx({ '.harness/config.json': '{}', '.harness/mcp-policy.json': '{' });
      expect(
        (
          await executarGuarda(
            ruim,
            j({
              toolName: 'bash',
              toolArgs: j({ command: 'ls' }),
              tool_name: 'Bash',
              tool_input: { command: 'ls' },
              hook_event_name: 'beforeShellExecution',
              command: 'ls',
            }),
            ia,
          )
        ).code,
        ia,
      ).toBe(1);
    }
  });

  it('as regras fixas valem nas outras IAs: escrever na policy e no lançador é barrado', async () => {
    const x = ctx();
    const g = await executarGuarda(
      x,
      j({ tool_name: 'write_file', tool_input: { file_path: `${x.arquivos.raiz}/.harness/mcp-policy.json` } }),
      'gemini-cli',
    );
    expect(g.code).toBe(1);
    const c = await executarGuarda(
      x,
      j({
        hook_event_name: 'preToolUse',
        tool_name: 'Write',
        tool_input: { path: `${x.arquivos.raiz}/.cursor/hooks.json` },
      }),
      'cursor',
    );
    expect(c.code).toBe(1);
    const l = await executarGuarda(
      x,
      j({ toolName: 'bash', toolArgs: j({ command: 'rm .harness/guard.cjs' }) }),
      'copilot',
    );
    expect(l.code).toBe(1);
  });

  it('Claude Code segue igual: sem nome de IA o formato antigo funciona e o evento ganha a IA', async () => {
    const x = ctx();
    const r = await executarGuarda(x, j({ tool_name: 'Bash', tool_input: { command: 'rm -rf /' } }));
    expect(r.code).toBe(1);
    expect(r.output).toEqual([]);
    expect(JSON.stringify(await lerAuditoria(x.arquivos))).toContain('"environment":"claude-code"');
  });
});
