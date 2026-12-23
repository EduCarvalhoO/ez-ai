import { describe, expect, it } from 'vitest';
import { comHookDeArranque, comPermissoesDeNegar } from '../../../src/core/comandos/arranque-do-projeto.js';
import { executarGuarda } from '../../../src/core/comandos/guarda.js';
import { type Contexto, lerAuditoria, responderMcp } from '../../../src/core/index.js';
import { decidirFerramentaNativa, permissoesParaNegar } from '../../../src/core/policy/guarda-de-ferramentas.js';
import { validarPolicyDeMcp } from '../../../src/core/policy/mcp-parametros.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const POLICY = JSON.stringify({
  mcpPolicyVersion: 0,
  rules: [
    {
      id: 'sem-env',
      effect: 'deny',
      tool: 'Read',
      param: 'file_path',
      patterns: ['*.env', '*/.env.*'],
      reason: 'segredos',
    },
    { id: 'sem-env-edit', effect: 'deny', tool: 'Edit', param: 'file_path', patterns: ['*.env'], reason: 'segredos' },
    { id: 'sem-rm-rf', effect: 'deny', tool: 'Bash', param: 'command', patterns: ['*rm -rf*'], reason: 'apaga tudo' },
    {
      id: 'push',
      effect: 'require-approval',
      tool: 'Bash',
      param: 'command',
      patterns: ['git push*'],
      reason: 'publica',
    },
  ],
});

function ctx(inicial: Record<string, string>): Contexto {
  return {
    arquivos: arquivosEmMemoria(inicial),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'agent',
  };
}
const chamada = (tool_name: string, tool_input: object) => JSON.stringify({ tool_name, tool_input });
const COM_PROJETO = { '.harness/config.json': '{}', '.harness/mcp-policy.json': POLICY };

describe('guarda das ferramentas nativas (hook guard)', () => {
  it('deixa passar o que a policy não proíbe', async () => {
    const r = await executarGuarda(ctx(COM_PROJETO), chamada('Bash', { command: 'npm test' }));
    expect(r.code).toBe(0);
    expect((await executarGuarda(ctx(COM_PROJETO), chamada('Edit', { file_path: '/memoria/src/a.ts' }))).code).toBe(0);
  });

  it('barra desvincular item no Azure DevOps pelo parâmetro action e deixa vincular passar (ADR-0064)', async () => {
    const ferramenta = 'mcp__ezproof-azure-devops__wit_work_item_link_write';
    const r = await executarGuarda(ctx(COM_PROJETO), chamada(ferramenta, { action: 'unlink', id: 7, type: 'child' }));
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('ezproof-board-nao-desvincula');
    for (const action of ['link', 'link_to_pull_request', 'add_artifact_link']) {
      expect((await executarGuarda(ctx(COM_PROJETO), chamada(ferramenta, { action, id: 7 }))).code, action).toBe(0);
    }
    // entrada que não é objeto não passa (falha fechada)
    expect((await executarGuarda(ctx(COM_PROJETO), chamada(ferramenta, [] as unknown as object))).code).toBe(1);
  });

  it('barra comandos proibidos, também com espaço extra, aspas, caixa e crase', async () => {
    for (const command of ['rm -rf /', 'rm   -rf   x', 'RM -RF x', 'r""m -rf x', "r'm' -rf x", 'echo oi && rm -rf .']) {
      const r = await executarGuarda(ctx(COM_PROJETO), chamada('Bash', { command }));
      expect(r.code, command).toBe(1);
      expect(r.erros.join('\n')).toContain('sem-rm-rf');
    }
  });

  it('barra Read de .env por caminho absoluto, relativo, com .. e com barra invertida', async () => {
    for (const file_path of ['/memoria/.env', '.env', 'src/../.env', 'C:\\proj\\.env', '/memoria/SRC/..\\.ENV']) {
      const r = await executarGuarda(ctx(COM_PROJETO), chamada('Read', { file_path }));
      expect(r.code, file_path).toBe(1);
    }
    expect((await executarGuarda(ctx(COM_PROJETO), chamada('Read', { file_path: '/memoria/README.md' }))).code).toBe(0);
  });

  it('require-approval também barra e manda a pessoa rodar no terminal', async () => {
    const r = await executarGuarda(ctx(COM_PROJETO), chamada('Bash', { command: 'git push origin main' }));
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('terminal');
  });

  it('protege os arquivos de governança contra Edit, Write e MultiEdit, sem policy nenhuma', async () => {
    const sem = ctx({ '.harness/config.json': '{}' });
    for (const [tool, file_path] of [
      ['Edit', '.harness/ezproof.policy.yaml'],
      ['Write', '/memoria/.harness/ezproof.lock.json'],
      ['MultiEdit', '.claude/settings.json'],
      ['Write', '.harness/audit/2026-12.jsonl'],
      ['Edit', 'sub/.claude/settings.local.json'],
      ['Edit', '.HARNESS\\EZPROOF.YAML'],
    ] as const) {
      const r = await executarGuarda(sem, chamada(tool, { file_path }));
      expect(r.code, `${tool} ${file_path}`).toBe(1);
    }
    expect((await executarGuarda(sem, chamada('NotebookEdit', { notebook_path: '.claude/settings.json' }))).code).toBe(
      1,
    );
  });

  it('barra o shell que escreve nos arquivos de governança, mas deixa ler', async () => {
    const sem = ctx({ '.harness/config.json': '{}' });
    for (const command of [
      'echo {} > .claude/settings.json',
      'sed -i s/a/b/ .harness/ezproof.policy.yaml',
      'rm .harness/audit/2026-12.jsonl',
      'Set-Content .claude/settings.json x',
      'git checkout -- .harness/ezproof.lock.json',
    ]) {
      expect((await executarGuarda(sem, chamada('Bash', { command }))).code, command).toBe(1);
    }
    for (const command of [
      'cat .claude/settings.json',
      'cat .claude/settings.json 2>&1',
      'type .harness/ezproof.yaml > nul',
    ]) {
      expect((await executarGuarda(sem, chamada('Bash', { command }))).code, command).toBe(0);
    }
  });

  it('falha fechada: entrada vazia, não JSON, sem ferramenta, grande demais ou policy inválida', async () => {
    const c = ctx(COM_PROJETO);
    expect((await executarGuarda(c, '')).code).toBe(1);
    expect((await executarGuarda(c, '{quebrado')).code).toBe(1);
    expect((await executarGuarda(c, '{"tool_input":{}}')).code).toBe(1);
    expect((await executarGuarda(c, '[]')).code).toBe(1);
    expect((await executarGuarda(c, 'x'.repeat(8 * 1024 * 1024 + 1))).code).toBe(1);
    const quebrada = ctx({ ...COM_PROJETO, '.harness/mcp-policy.json': '{"mcpPolicyVersion":0,"rules":[{"id":"x"}]}' });
    const r = await executarGuarda(quebrada, chamada('Bash', { command: 'ls' }));
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('falha fechada');
  });

  it('grava cada recusa no log encadeado, sem o valor do parâmetro', async () => {
    const c = ctx(COM_PROJETO);
    await executarGuarda(c, chamada('Bash', { command: 'rm -rf /segredo-do-cliente' }));
    await executarGuarda(c, chamada('Bash', { command: 'git push' }));
    await executarGuarda(c, chamada('Bash', { command: 'ls' }));
    const log = await lerAuditoria(c.arquivos);
    if (!log.ok) throw new Error(log.mensagem);
    expect(log.eventos.map((e) => [e.type, e.result, e.reasonCode, e.data.effect, e.data.rules])).toEqual([
      ['tool-denied', 'skipped', 'policy-denied', 'deny', ['sem-rm-rf']],
      ['tool-denied', 'skipped', 'policy-denied', 'require-approval', ['push']],
    ]);
    expect(JSON.stringify(log.eventos)).not.toContain('segredo-do-cliente');
  });

  it('sem projeto do EZProof ainda barra, mas não cria log', async () => {
    const c = ctx({ '.harness/mcp-policy.json': POLICY });
    expect((await executarGuarda(c, chamada('Bash', { command: 'rm -rf x' }))).code).toBe(1);
    expect(await c.arquivos.existe('.harness/audit')).toBe(false);
  });
});

describe('hook da guarda no settings.json', () => {
  const guardas = (texto: string) =>
    (
      JSON.parse(texto) as {
        hooks: Record<string, { matcher?: string; hooks: { args?: string[]; onFailure?: string }[] }[]>;
      }
    ).hooks.PreToolUse ?? [];

  it('instala a guarda com matcher, falha fechada e sem duplicar; os hooks dos pacotes ficam depois', () => {
    const cliente = JSON.stringify({
      hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'meu-hook' }] }] },
    });
    const r1 = comHookDeArranque(cliente);
    if (!('texto' in r1)) throw new Error(r1.erro);
    const g = guardas(r1.texto);
    expect(g).toHaveLength(2);
    expect(g[0]?.matcher).toBe(
      'Bash|PowerShell|Monitor|Edit|MultiEdit|Write|NotebookEdit|Read|Grep|Glob|mcp__ezproof-azure-devops__wit_work_item_link_write',
    );
    expect(g[0]?.hooks[0]?.onFailure).toBe('block');
    expect(g[0]?.hooks[0]?.args?.[1]).toContain('ezproof-guarda');
    expect(g[0]?.hooks[0]?.args?.[1]).toContain("'hook','guard'");
    expect(g[1]?.hooks[0]).toMatchObject({ command: 'meu-hook' });
    const r2 = comHookDeArranque(r1.texto);
    expect(r2).toMatchObject({ mudou: false });
  });

  it('refaz a guarda enfraquecida e a que ficou num grupo com matcher menor', () => {
    const r1 = comHookDeArranque(undefined);
    if (!('texto' in r1)) throw new Error(r1.erro);
    const obj = JSON.parse(r1.texto) as { hooks: { PreToolUse: { matcher: string; hooks: object[] }[] } };
    const nossa = obj.hooks.PreToolUse[0]?.hooks[0];
    obj.hooks.PreToolUse = [{ matcher: 'Bash', hooks: [nossa as object] }];
    const r2 = comHookDeArranque(JSON.stringify(obj));
    if (!('texto' in r2)) throw new Error(r2.erro);
    expect(r2.mudou).toBe(true);
    const g = guardas(r2.texto);
    expect(g).toHaveLength(1);
    expect(g[0]?.matcher).toContain('Write');
    const fraca = JSON.parse(r2.texto) as { hooks: { PreToolUse: { hooks: { onFailure?: string }[] }[] } };
    delete fraca.hooks.PreToolUse[0]?.hooks[0]?.onFailure;
    const r3 = comHookDeArranque(JSON.stringify(fraca));
    if (!('texto' in r3)) throw new Error(r3.erro);
    expect(r3.mudou).toBe(true);
    expect(guardas(r3.texto)[0]?.hooks[0]?.onFailure).toBe('block');
  });
});

describe('recusas do MCP no log encadeado', () => {
  it('registra a recusa por policy de parâmetro e não registra warn nem chamada liberada', async () => {
    const policy = JSON.stringify({
      mcpPolicyVersion: 0,
      rules: [
        { id: 'sem-segredo', effect: 'deny', tool: 'open', param: 'file', patterns: ['segredo/*'], reason: 'segredo' },
        { id: 'aviso', effect: 'warn', tool: 'search', param: 'query', patterns: ['*'], reason: 'aviso' },
      ],
    });
    const c = ctx({ '.harness/config.json': '{}', '.harness/mcp-policy.json': policy, 'docs/a.md': '# A\n' });
    const chamar = (name: string, args: object) =>
      responderMcp(
        c,
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
      );
    await chamar('open', { file: 'segredo/x.md' });
    await chamar('open', { file: 'docs/a.md' });
    await chamar('search', { query: 'a' });
    const log = await lerAuditoria(c.arquivos);
    if (!log.ok) throw new Error(log.mensagem);
    expect(log.eventos).toHaveLength(1);
    expect(log.eventos[0]).toMatchObject({
      type: 'tool-denied',
      data: { origin: 'mcp', tool: 'open', effect: 'deny', rules: ['sem-segredo'] },
    });
  });
});

describe('revisão Opus: desvios que a guarda precisa fechar', () => {
  const c = () => ctx({ '.harness/config.json': '{}', '.harness/mcp-policy.json': POLICY });
  const barrado = async (tool: string, input: unknown, extra: object = {}) =>
    (await executarGuarda(c(), JSON.stringify({ tool_name: tool, tool_input: input, ...extra }))).code;

  it('PowerShell e Monitor seguem as regras de Bash e as fixas', async () => {
    expect(await barrado('PowerShell', { command: 'rm -rf x' })).toBe(1);
    expect(await barrado('Monitor', { command: 'rm -rf x' })).toBe(1);
    expect(await barrado('PowerShell', { command: 'Set-Content .claude/settings.json x' })).toBe(1);
    expect(await barrado('PowerShell', { command: 'Get-Content .claude/settings.json' })).toBe(0);
  });

  it('shell no Windows e variações de grafia não escapam da governança', async () => {
    for (const command of [
      'echo x > ".claude\\settings.json"',
      'cmd /c del .harness\\ezproof.yaml',
      'rm -rf .harness',
      'rm -rf .claude',
      'cd .claude && echo {} > settings.json',
      'echo x > .claude/./settings.json',
      'echo x > .claude//settings.json',
      'rm .claude/settings*',
      'ln -sf /tmp/x .claude/settings.json',
      "node -e \"require('fs').writeFileSync('.claude/settings.json','{}')\"",
      'rm node_modules/ezproof/dist/cli/index.js',
      'rm \\\n-rf x',
      'rm "" -rf x',
      'cd x && git push',
      ' git push',
    ]) {
      expect(await barrado('Bash', { command }), command).toBe(1);
    }
    for (const command of [
      'ezproof workflow step x E1 executado --agent a --document .harness/x.json',
      'git status',
      'ls .harness',
    ]) {
      expect(await barrado('Bash', { command }), command).toBe(0);
    }
  });

  it('o executável da guarda e o layout antigo estão protegidos', async () => {
    for (const file_path of [
      'node_modules/ezproof/dist/cli/index.js',
      '.harness/mcp-policy.json',
      '.harness/config.json',
      '.harness/approver-keys.json',
      '.harness/roles.json',
      '.harness/packages/x/AGENTS.md',
    ]) {
      expect(await barrado('Write', { file_path }), file_path).toBe(1);
    }
  });

  it('entrada torta falha fechada', async () => {
    expect(await barrado('Bash', undefined)).toBe(1);
    expect(await barrado('Write', 'x')).toBe(1);
    expect(await barrado('Write', { file_path: ['.claude/settings.json'] })).toBe(1);
    expect(await barrado('Bash', { command: 42 })).toBe(1);
    expect(await barrado('Grep', { path: ['.env'] })).toBe(1);
  });

  it('Grep e Glob seguem as regras de Read; caminho relativo vale contra o cwd; fluxo NTFS e nome 8.3 barram', async () => {
    expect(await barrado('Grep', { pattern: 'x', path: '/memoria/.env' })).toBe(1);
    expect(await barrado('Read', { file_path: 'settings.json' }, { cwd: '/memoria/.claude' })).toBe(0);
    expect(await barrado('Edit', { file_path: 'settings.json' }, { cwd: '/memoria/.claude' })).toBe(1);
    expect(await barrado('Edit', { file_path: '.claude\\settings.json::$DATA' })).toBe(1);
    expect(await barrado('Read', { file_path: 'EZPROO~1.YAM' })).toBe(1);
  });

  it('comando acima de 4096 caracteres não é barrado só pelo tamanho', async () => {
    expect(await barrado('Bash', { command: `echo ${'a'.repeat(10_000)}` })).toBe(0);
  });

  it('except salva o caminho excepcionado, com caminho absoluto e barra invertida', async () => {
    const policy = JSON.stringify({
      mcpPolicyVersion: 0,
      rules: [
        {
          id: 'sem-env',
          effect: 'deny',
          tool: 'Read',
          param: 'file_path',
          patterns: ['*.env'],
          except: ['exemplo/.env'],
          reason: 'x',
        },
      ],
    });
    const cc = ctx({ '.harness/config.json': '{}', '.harness/mcp-policy.json': policy });
    const r = (file_path: string) => executarGuarda(cc, chamada('Read', { file_path })).then((x) => x.code);
    expect(await r('/memoria/exemplo/.env')).toBe(0);
    expect(await r('/memoria\\exemplo\\.env')).toBe(0);
    expect(await r('/memoria/outro/.env')).toBe(1);
  });
});

describe('decisão e permissions.deny', () => {
  it('o efeito mais forte vence e a policy nunca afrouxa as regras fixas', () => {
    const v = validarPolicyDeMcp(POLICY);
    if (!v.ok) throw new Error('policy de teste inválida');
    expect(decidirFerramentaNativa(v.policy, 'Bash', { command: 'git push && rm -rf .' }).efeito).toBe('deny');
    expect(decidirFerramentaNativa(v.policy, 'Edit', { file_path: '.claude/settings.json' }).efeito).toBe('deny');
    expect(decidirFerramentaNativa(v.policy, 'Glob', { pattern: '*' }).efeito).toBe('allow');
  });

  it('gera permissions.deny: fixos mais as regras deny que o Claude Code sabe dizer', () => {
    const v = validarPolicyDeMcp(POLICY);
    if (!v.ok) throw new Error('policy de teste inválida');
    const p = permissoesParaNegar(v.policy);
    expect(p).toContain('Edit(/.claude/settings.json)');
    expect(p).toContain('Edit(/.harness/audit/**)');
    expect(p).toContain('Read(**/*.env)');
    expect(p).toContain('Bash(*rm -rf*)');
    expect(p).toContain('PowerShell(*rm -rf*)');
    expect(p).toContain('Edit(/node_modules/ezproof/**)');
    expect(p).toContain('Edit(/.harness/**/*.json)');
    expect(p.some((e) => e.includes('git push'))).toBe(false);
  });

  it('só acrescenta ao deny existente, sem duplicar, e recusa settings malformado', () => {
    const atual = JSON.stringify({ permissions: { deny: ['Bash(curl:*)'], allow: ['Bash(ls)'] }, outro: 1 });
    const r = comPermissoesDeNegar(atual, ['Edit(/x)', 'Bash(curl:*)']);
    if (!('texto' in r)) throw new Error(r.erro);
    const novo = JSON.parse(r.texto) as { permissions: { deny: string[]; allow: string[] }; outro: number };
    expect(novo.permissions.deny).toEqual(['Bash(curl:*)', 'Edit(/x)']);
    expect(novo.permissions.allow).toEqual(['Bash(ls)']);
    expect(novo.outro).toBe(1);
    expect(comPermissoesDeNegar(r.texto, ['Edit(/x)'])).toMatchObject({ mudou: false });
    expect('erro' in comPermissoesDeNegar('{"permissions":[]}', ['a'])).toBe(true);
    expect('erro' in comPermissoesDeNegar('{"permissions":{"deny":"x"}}', ['a'])).toBe(true);
    expect('erro' in comPermissoesDeNegar('{ruim', ['a'])).toBe(true);
  });
});
