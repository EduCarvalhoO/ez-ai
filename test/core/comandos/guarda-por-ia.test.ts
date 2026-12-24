// Guarda de ferramentas nas outras IAs (ADR-0073): tradução da entrada de cada IA, saída por IA, evento com a IA de
// origem e falha fechada. Entradas simuladas: ainda não há teste real no Copilot, no Cursor e no Gemini CLI.
import { describe, expect, it } from 'vitest';
import { executarGuarda } from '../../../src/core/comandos/guarda.js';
import { type Contexto, lerAuditoria } from '../../../src/core/index.js';
import { permissoesParaNegar } from '../../../src/core/policy/guarda-de-ferramentas.js';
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
  const t = (ia: Parameters<typeof traduzirChamada>[0], corpo: object) =>
    traduzirChamada(ia, corpo as Record<string, unknown>);
  it('Copilot CLI: toolName bash com toolArgs em texto JSON vira Bash/command', () => {
    expect(t('copilot', { toolName: 'bash', toolArgs: j({ command: 'ls' }), cwd: '/p' })).toContainEqual({
      tool_name: 'Bash',
      tool_input: { command: 'ls' },
      cwd: '/p',
    });
  });
  it('Copilot no VS Code: formato do Claude passa; nomes próprios são traduzidos', () => {
    expect(t('copilot', { tool_name: 'Edit', tool_input: { file_path: 'a' } })).toContainEqual(
      expect.objectContaining({ tool_name: 'Edit', tool_input: { file_path: 'a' } }),
    );
    expect(t('copilot', { tool_name: 'run_in_terminal', tool_input: { command: 'x' } })).toContainEqual(
      expect.objectContaining({ tool_name: 'Bash' }),
    );
    expect(t('copilot', { toolName: 'create', toolArgs: j({ path: '/a/b' }) })).toContainEqual(
      expect.objectContaining({ tool_name: 'Write', tool_input: { file_path: '/a/b' } }),
    );
  });
  it('Cursor: beforeShellExecution vira Bash, beforeReadFile vira Read, preToolUse Write vira Write', () => {
    expect(t('cursor', { hook_event_name: 'beforeShellExecution', command: 'rm -rf /' })).toContainEqual(
      expect.objectContaining({ tool_name: 'Bash', tool_input: { command: 'rm -rf /' } }),
    );
    expect(t('cursor', { hook_event_name: 'beforeReadFile', file_path: '/p/.env' })).toContainEqual(
      expect.objectContaining({ tool_name: 'Read', tool_input: { file_path: '/p/.env' } }),
    );
    expect(
      t('cursor', { hook_event_name: 'preToolUse', tool_name: 'Write', tool_input: { path: '/p/a' } }),
    ).toContainEqual(expect.objectContaining({ tool_name: 'Write', tool_input: { file_path: '/p/a' } }));
  });
  it('Gemini CLI: run_shell_command, write_file, replace e read_file', () => {
    const g = (tool_name: string, tool_input: object) => t('gemini-cli', { tool_name, tool_input });
    expect(g('run_shell_command', { command: 'ls' })).toContainEqual(expect.objectContaining({ tool_name: 'Bash' }));
    expect(g('write_file', { file_path: '/a' })).toContainEqual(
      expect.objectContaining({ tool_name: 'Write', tool_input: { file_path: '/a' } }),
    );
    expect(g('replace', { file_path: '/a' })).toContainEqual(expect.objectContaining({ tool_name: 'Edit' }));
    expect(g('read_file', { absolute_path: '/a' })).toContainEqual(
      expect.objectContaining({ tool_name: 'Read', tool_input: { file_path: '/a' } }),
    );
  });
  it('confere todos os campos de caminho e de comando, não só o primeiro (campo-isca)', () => {
    const r = t('copilot', {
      toolName: 'edit',
      toolArgs: j({ file_path: 'ok.txt', path: '/p/.harness/mcp-policy.json' }),
    });
    const caminhos = r.map((x) => (x.tool_input as { file_path?: string }).file_path);
    expect(caminhos).toContain('ok.txt');
    expect(caminhos).toContain('/p/.harness/mcp-policy.json');
  });
  it('apply_patch: tira os caminhos dos cabeçalhos do patch', () => {
    const patch = '*** Begin Patch\n*** Update File: .harness/mcp-policy.json\n@@\n-x\n+y\n*** End Patch';
    const r = t('copilot', { toolName: 'apply_patch', toolArgs: j({ input: patch }) });
    expect(r.map((x) => (x.tool_input as { file_path?: string }).file_path)).toContain('.harness/mcp-policy.json');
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

describe('guarda por IA: ferramentas e campos que a revisão achou', () => {
  const x = ctx();
  const raiz = x.arquivos.raiz;
  const policy = `${raiz}/.harness/mcp-policy.json`;
  const barra = async (ia: 'copilot' | 'cursor' | 'gemini-cli', corpo: object) =>
    expect((await executarGuarda(x, j(corpo), ia)).code, j(corpo)).toBe(1);
  const passa = async (ia: 'copilot' | 'cursor' | 'gemini-cli', corpo: object) =>
    expect((await executarGuarda(x, j(corpo), ia)).code, j(corpo)).toBe(0);

  it('ferramentas de escrita com outros nomes e campos', async () => {
    await barra('copilot', { toolName: 'insert_edit_into_file', toolArgs: j({ filePath: policy }) });
    await barra('copilot', { toolName: 'delete_file', toolArgs: j({ filePath: policy }) });
    await barra('copilot', {
      toolName: 'multi_replace_string_in_file',
      toolArgs: j({ replacements: [{ filePath: policy }] }),
    });
    await barra('copilot', { toolName: 'edit_notebook_file', toolArgs: j({ filePath: policy }) });
    await barra('gemini-cli', { tool_name: 'edit_file', tool_input: { file_path: policy } });
  });
  it('leitura e busca do .env por outros nomes', async () => {
    await barra('gemini-cli', { tool_name: 'read_many_files', tool_input: { include: ['.env'] } });
    await barra('gemini-cli', { tool_name: 'search_file_content', tool_input: { path: '/p/.env', pattern: 'x' } });
    await barra('copilot', { toolName: 'grep_search', toolArgs: j({ path: '/p/.env' }) });
    await barra('copilot', { toolName: 'grep', toolArgs: j({ path: '/p/.env' }) });
  });
  it('shell com outros nomes e campo input', async () => {
    for (const nome of ['run_terminal_cmd', 'execute_command', 'monitor']) {
      await barra('copilot', { toolName: nome, toolArgs: j({ command: 'rm -rf /' }) });
    }
    await barra('copilot', { toolName: 'write_bash', toolArgs: j({ input: 'rm -rf /' }) });
  });
  it('campo-isca: o campo bom não esconde o campo ruim', async () => {
    await barra('copilot', { toolName: 'edit', toolArgs: j({ file_path: 'ok.txt', path: policy }) });
    await barra('gemini-cli', { tool_name: 'replace', tool_input: { file_path: 'ok.txt', absolute_path: policy } });
    await barra('copilot', { toolName: 'view', toolArgs: j({ path: 'ok.txt', filePath: '/p/.env' }) });
  });
  it('apply_patch com o caminho dentro do patch', async () => {
    const patch = `*** Begin Patch\n*** Update File: ${policy}\n*** End Patch`;
    await barra('copilot', { toolName: 'apply_patch', toolArgs: j({ input: patch }) });
    await passa('copilot', {
      toolName: 'apply_patch',
      toolArgs: j({ input: '*** Begin Patch\n*** Update File: src/a.ts\n*** End Patch' }),
    });
  });
  it('ferramentas sem arquivo nem comando seguem livres (TodoWrite, WebFetch)', async () => {
    await passa('copilot', { tool_name: 'TodoWrite', tool_input: { todos: [] } });
    await passa('gemini-cli', { tool_name: 'web_fetch', tool_input: { url: 'https://exemplo.com' } });
  });
  it('shell: pasta e código parecidos com os de IA seguem livres; apagar a pasta do hook é barrado', async () => {
    await passa('gemini-cli', { tool_name: 'run_shell_command', tool_input: { command: 'python -c "conn.cursor()"' } });
    await passa('gemini-cli', {
      tool_name: 'run_shell_command',
      tool_input: { command: 'sed -i s/a/b/ src/db.cursor.ts' },
    });
    await passa('gemini-cli', {
      tool_name: 'run_shell_command',
      tool_input: { command: 'npx vitest run test/api.gemini.test.ts' },
    });
    await passa('gemini-cli', { tool_name: 'run_shell_command', tool_input: { command: 'mkdir .cursor/rules' } });
    await barra('gemini-cli', { tool_name: 'run_shell_command', tool_input: { command: 'rm -rf .cursor' } });
    await barra('gemini-cli', { tool_name: 'run_shell_command', tool_input: { command: 'rm .gemini/settings.json' } });
    await barra('gemini-cli', { tool_name: 'run_shell_command', tool_input: { command: 'rm .harness/guard.cjs' } });
  });
});

describe('guarda por IA: achados do ciclo 2 da revisão', () => {
  const x = ctx();
  const raiz = x.arquivos.raiz;
  const policy = `${raiz}/.harness/mcp-policy.json`;
  const code = async (ia: 'copilot' | 'cursor' | 'gemini-cli', corpo: object) =>
    (await executarGuarda(x, j(corpo), ia)).code;
  const sh = (command: string, extra: object = {}) => ({
    tool_name: 'run_shell_command',
    tool_input: { command, ...extra },
  });

  it('apagar a pasta do hook com barra, glob ou volta (..) é barrado; criar subpasta segue livre', async () => {
    for (const cmd of [
      'rm -rf .cursor/',
      'rm -rf .gemini/',
      'rm .cursor/*',
      'rm .cursor/h*.json',
      'Remove-Item -Recurse .\\.cursor\\',
      'rm .cursor/rules/../hooks.json',
      'cd .cursor && rm hooks.json',
    ])
      expect(await code('gemini-cli', sh(cmd)), cmd).toBe(1);
    expect(await code('gemini-cli', sh('mkdir .cursor/rules')), 'mkdir').toBe(0);
  });
  it('o dir_path do Gemini entra como cd do comando', async () => {
    expect(await code('gemini-cli', sh('rm hooks.json', { dir_path: '.cursor' }))).toBe(1);
  });
  it('patch: cabeçalho com espaço e exclusão em diff unificado não escondem o alvo', async () => {
    const mk = (input: string) => ({ toolName: 'apply_patch', toolArgs: j({ input }) });
    expect(await code('copilot', mk(`*** Begin Patch\n*** Update File: a.ts\n  *** Update File: ${policy}\n`))).toBe(1);
    expect(await code('copilot', mk(`--- a/.harness/mcp-policy.json\n+++ /dev/null\n`))).toBe(1);
  });
  it('escrita sem caminho reconhecido é barrada (fail-closed); lista de tarefas segue livre', async () => {
    expect(await code('copilot', { toolName: 'replace_string_in_file', toolArgs: j({}) })).toBe(1);
    expect(
      await code('copilot', {
        toolName: 'replace_string_in_file',
        toolArgs: j({ target_path: '.harness/mcp-policy.json' }),
      }),
    ).toBe(1);
    expect(await code('copilot', { toolName: 'insert_edit_into_file', toolArgs: 'não é json' })).toBe(1);
    expect(await code('copilot', { tool_name: 'TodoWrite', tool_input: { todos: [] } })).toBe(0);
  });
  it('apagar ou mover a pasta inteira por ferramenta de arquivo é barrado', async () => {
    expect(await code('copilot', { toolName: 'delete_file', toolArgs: j({ path: '.cursor' }) })).toBe(1);
    expect(
      await code('gemini-cli', { tool_name: 'move_file', tool_input: { source: '.harness', destination: 'x' } }),
    ).toBe(1);
  });
  it('MCP com campos to/from/source não vira falso positivo; profundidade demais é barrada', async () => {
    expect(
      await code('copilot', { toolName: 'mcp_chat_send', toolArgs: j({ to: 'user:123', from: '2026-12-24T10:00' }) }),
    ).toBe(0);
    expect(await code('copilot', { toolName: 'mcp_x', toolArgs: j({ source: 'https://a.com' }) })).toBe(0);
    const fundo = { a: { b: { c: { d: { e: { f: { path: '.env' } } } } } } };
    expect(await code('copilot', { toolName: 'edit_file', toolArgs: j(fundo) })).toBe(1);
  });
});

describe('guarda por IA: regressões do ciclo 3 e separadores de shell', () => {
  const x = ctx();
  const code = async (ia: 'claude-code' | 'copilot' | 'cursor' | 'gemini-cli', corpo: object) =>
    (await executarGuarda(x, j(corpo), ia)).code;
  const sh = (command: string) => ({ tool_name: 'run_shell_command', tool_input: { command } });

  it('ferramentas sem arquivo seguem livres mesmo com nome de escrita ou de execução', async () => {
    const livres: [string, object][] = [
      ['write_todos', { todos: [{ text: 'a' }] }],
      ['save_memory', { fact: 'gosto de café' }],
      ['create_issue', { title: 'bug', to: 'user:123' }],
      ['create_pull_request', { title: 'x', source: 'feat/a', target: 'main' }],
      ['createJiraIssue', { summary: 'x' }],
      ['wit_work_item_write', { id: 1, from: '2026-12-24T10:00' }],
      ['execute_sql', { query: 'select 1' }],
    ];
    for (const [nome, args] of livres) {
      expect(await code('gemini-cli', { tool_name: nome, tool_input: args }), nome).toBe(0);
      expect(await code('copilot', { toolName: nome, toolArgs: j(args) }), nome).toBe(0);
    }
  });
  it('profundidade demais só barra ferramenta de arquivo ou de shell, não MCP', async () => {
    const fundo = { a: { b: { c: { d: { e: { f: 'x' } } } } } };
    expect(await code('copilot', { toolName: 'notion_create_page', toolArgs: j(fundo) })).toBe(0);
  });
  it('Claude Code: cd para dentro de .claude ou .harness e comando comum segue livre', async () => {
    expect(
      await code('claude-code', { tool_name: 'Bash', tool_input: { command: 'cd .claude/worktrees/x && npm test' } }),
    ).toBe(0);
    expect(
      await code('claude-code', { tool_name: 'Bash', tool_input: { command: 'cd .harness/audit && node x.mjs' } }),
    ).toBe(0);
  });
  it('as pastas-mãe não entram no permissions.deny do Claude Code', () => {
    const p = permissoesParaNegar([]);
    for (const d of ['.claude', '.harness', '.cursor', '.gemini', '.github', '.github/hooks'])
      expect(
        p.some((e) => e === `Edit(/${d})` || e === `Edit(${d})`),
        d,
      ).toBe(false);
  });
  it('.github inteira é protegida; workflows seguem livres', async () => {
    expect(await code('gemini-cli', sh('rm -rf .github'))).toBe(1);
    expect(await code('gemini-cli', sh('rm -rf .github/'))).toBe(1);
    expect(await code('copilot', { toolName: 'delete_file', toolArgs: j({ path: '.github' }) })).toBe(1);
    expect(await code('gemini-cli', sh('mkdir -p .github/workflows'))).toBe(0);
  });
  it('separadores ( ) , > { } e curingas não escondem o alvo', async () => {
    for (const cmd of [
      '(rm -rf .cursor)',
      '$(rm -rf .cursor)',
      'Remove-Item .cursor,x',
      'Remove-Item x,.cursor',
      'rm -rf .cursor>log',
      'rm .cursor/ho*',
      'rm .cursor/[h]ooks.json',
      'rm .cursor/{hooks,x}.json',
      'rm .gemini/se*',
      'rm -rf .curs*',
      '(cd .cursor && rm hooks.json)',
      'cd /d .cursor && del hooks.json',
      'cd -- .cursor && rm hooks.json',
      'Set-Location -Path .cursor; ri hooks.json',
      'cd "D:/Meu Proj/.cursor" && rm hooks.json',
    ])
      expect(await code('gemini-cli', sh(cmd)), cmd).toBe(1);
  });
});
