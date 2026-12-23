// Conectores de board (ADR-0064): núcleo puro e comando `board`, sem rede (nenhum servidor MCP real é chamado).
import { describe, expect, it } from 'vitest';
import {
  conectarBoard,
  perguntasDoBoard,
  salvarPadraoDoBoard,
  statusDoBoard,
} from '../../../src/core/comandos/board.js';
import {
  lerConexao,
  montarConexao,
  permissoesDoBoard,
  servidorMcpDoBoard,
  skillDoPadrao,
  validarPadrao,
  VERSAO_DO_MCP_AZURE_DEVOPS,
} from '../../../src/core/conectores/boards.js';
import type { Contexto } from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

function ctx(inicial: Record<string, string> = {}, ator: 'human' | 'agent' | 'ci' = 'human') {
  return {
    arquivos: arquivosEmMemoria(inicial),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: ator,
  } as Contexto & { arquivos: ReturnType<typeof arquivosEmMemoria> };
}

const PADRAO = {
  board: 'azure-devops',
  name: 'acme-board',
  types: [
    {
      type: 'Task',
      fields: [
        {
          name: 'Title',
          required: true,
          rule: 'Formato [Área] verbo + objeto',
          example: '[Pagamentos] Ajustar limite',
        },
        { name: 'Effort', required: false, rule: 'Horas inteiras' },
      ],
    },
  ],
  notes: ['Todo item liga ao épico pai.'],
};

describe('núcleo dos conectores', () => {
  it('monta conexão válida e recusa organização, site e variável inválidos', () => {
    expect(montarConexao({ board: 'azure-devops', organization: 'acme', tokenEnv: 'ADO_TOKEN' }).ok).toBe(true);
    expect(montarConexao({ board: 'azure-devops', organization: 'https://dev.azure.com/acme' }).ok).toBe(false);
    expect(montarConexao({ board: 'jira', organization: 'https://acme.atlassian.net/' }).ok).toBe(true);
    expect(montarConexao({ board: 'jira', organization: 'https://evil.example.com' }).ok).toBe(false);
    // o valor do token nunca é aceito no lugar do nome da variável
    expect(
      montarConexao({ board: 'jira', organization: 'https://acme.atlassian.net', tokenEnv: 'abc123secret' }).ok,
    ).toBe(false);
  });

  it('lerConexao recusa campo desconhecido e versão errada', () => {
    expect(lerConexao('{"boardVersion":0,"board":"jira","organization":"https://a.atlassian.net","x":1}').ok).toBe(
      false,
    );
    expect(lerConexao('{"boardVersion":1,"board":"jira","organization":"https://a.atlassian.net"}').ok).toBe(false);
    expect(lerConexao('não é json').ok).toBe(false);
  });

  it('Azure DevOps usa o servidor local com versão fixa; token só por variável de ambiente', () => {
    const s = servidorMcpDoBoard({
      boardVersion: 0,
      board: 'azure-devops',
      organization: 'acme',
      tokenEnv: 'ADO_TOKEN',
    });
    expect(s.args).toContain(`@azure-devops/mcp@${VERSAO_DO_MCP_AZURE_DEVOPS}`);
    expect(s.env).toEqual({ PERSONAL_ACCESS_TOKEN: ['$', '{ADO_TOKEN}'].join('') });
    expect(JSON.stringify(s)).not.toContain('@latest');
    expect(servidorMcpDoBoard({ boardVersion: 0, board: 'jira', organization: 'https://a.atlassian.net' }).url).toBe(
      'https://mcp.atlassian.com/v2/mcp',
    );
  });

  it('permissões: leitura livre, escrita pergunta, apagar bloqueia, sem lista repetida', () => {
    const j = permissoesDoBoard('jira');
    expect(j.allow).toContain('mcp__ezproof-jira__getJiraIssue');
    expect(j.ask).toContain('mcp__ezproof-jira__createJiraIssue');
    expect(j.deny).toContain('mcp__ezproof-jira__deleteJiraIssue');
    const a = permissoesDoBoard('azure-devops');
    expect(a.deny).toContain('mcp__ezproof-azure-devops__wit_work_item_unlink');
    for (const p of [j, a]) {
      const todas = [...p.allow, ...p.ask, ...p.deny];
      expect(new Set(todas).size).toBe(todas.length);
    }
  });

  it('padrão válido vira SKILL.md; segredo, campo faltando e board errado são recusados', () => {
    const v = validarPadrao(PADRAO);
    expect(v.ok).toBe(true);
    if (v.ok) {
      const md = skillDoPadrao(v.padrao);
      expect(md).toContain('name: acme-board');
      expect(md).toContain('**Title** (obrigatório)');
    }
    expect(validarPadrao({ ...PADRAO, notes: ['use token: abcd1234'] }).ok).toBe(false);
    expect(validarPadrao({ ...PADRAO, board: 'trello' }).ok).toBe(false);
    expect(validarPadrao({ ...PADRAO, types: [{ type: 'Bug', fields: [{ name: 'x' }] }] }).ok).toBe(false);
    expect(validarPadrao({ ...PADRAO, name: '../x' }).ok).toBe(false);
    expect(validarPadrao(null).ok).toBe(false);
  });
});

describe('ezproof board', () => {
  it('recusa agente e CI: conectar é ato de pessoa', async () => {
    for (const ator of ['agent', 'ci'] as const) {
      const c = ctx({}, ator);
      const r = await conectarBoard(c, { board: 'jira', organization: 'https://a.atlassian.net', dryRun: false });
      expect(r.code).toBe(1);
      expect(await c.arquivos.existe('.harness/board.json')).toBe(false);
    }
  });

  it('conecta, preserva o que a pessoa já tinha e não grava segredo', async () => {
    const c = ctx({
      '.mcp.json': JSON.stringify({ mcpServers: { outro: { type: 'stdio', command: 'x' } } }),
      '.claude/settings.json': JSON.stringify({ permissions: { allow: ['Bash(ls)'] }, model: 'opus' }),
    });
    const r = await conectarBoard(c, {
      board: 'azure-devops',
      organization: 'acme',
      project: 'Loja',
      tokenEnv: 'ADO_TOKEN',
      dryRun: false,
    });
    expect(r.code).toBe(0);
    const mcp = JSON.parse(await c.arquivos.read('.mcp.json'));
    expect(Object.keys(mcp.mcpServers).sort()).toEqual(['ezproof-azure-devops', 'outro']);
    const cfg = JSON.parse(await c.arquivos.read('.claude/settings.json'));
    expect(cfg.model).toBe('opus');
    expect(cfg.permissions.allow).toContain('Bash(ls)');
    expect(cfg.permissions.ask).toContain('mcp__ezproof-azure-devops__wit_update_work_item');
    expect(cfg.permissions.deny).toContain('mcp__ezproof-azure-devops__wit_work_item_unlink');
    const todos = [await c.arquivos.read('.harness/board.json'), JSON.stringify(mcp)].join('\n');
    expect(todos).toContain('ADO_TOKEN');
    expect(todos).not.toMatch(/Bearer|password|secret/i);
    // repetir é idempotente
    expect(
      (
        await conectarBoard(c, {
          board: 'azure-devops',
          organization: 'acme',
          project: 'Loja',
          tokenEnv: 'ADO_TOKEN',
          dryRun: false,
        })
      ).code,
    ).toBe(0);
    const depois = JSON.parse(await c.arquivos.read('.claude/settings.json'));
    expect(depois.permissions.ask.length).toBe(cfg.permissions.ask.length);
  });

  it('dry-run não grava; servidor de mesmo nome diferente e JSON ilegível recusam sem escrever', async () => {
    const seco = ctx();
    expect(
      (await conectarBoard(seco, { board: 'jira', organization: 'https://a.atlassian.net', dryRun: true })).code,
    ).toBe(0);
    expect(await seco.arquivos.existe('.harness/board.json')).toBe(false);
    const igual = ctx({
      '.mcp.json': JSON.stringify({ mcpServers: { 'ezproof-jira': { type: 'http', url: 'https://x' } } }),
    });
    expect(
      (await conectarBoard(igual, { board: 'jira', organization: 'https://a.atlassian.net', dryRun: false })).code,
    ).toBe(1);
    expect(await igual.arquivos.existe('.harness/board.json')).toBe(false);
    const ruim = ctx({ '.claude/settings.json': '{ // comentário\n}' });
    expect(
      (await conectarBoard(ruim, { board: 'jira', organization: 'https://a.atlassian.net', dryRun: false })).code,
    ).toBe(1);
    expect(await ruim.arquivos.existe('.mcp.json')).toBe(false);
  });

  it('padrão: exige conexão, salva só rascunho e recusa board diferente', async () => {
    const sem = ctx();
    expect((await salvarPadraoDoBoard(sem, JSON.stringify(PADRAO), false)).code).toBe(1);
    expect((await statusDoBoard(sem)).code).toBe(1);
    const c = ctx();
    await conectarBoard(c, { board: 'azure-devops', organization: 'acme', dryRun: false });
    expect((await perguntasDoBoard(c)).output.length).toBeGreaterThan(3);
    expect((await salvarPadraoDoBoard(c, JSON.stringify({ ...PADRAO, board: 'jira' }), false)).code).toBe(1);
    expect((await salvarPadraoDoBoard(c, JSON.stringify(PADRAO), true)).code).toBe(0);
    expect(await c.arquivos.existe('.harness/board/rascunho/acme-board/SKILL.md')).toBe(false);
    const r = await salvarPadraoDoBoard(c, JSON.stringify(PADRAO), false);
    expect(r.code).toBe(0);
    expect(await c.arquivos.existe('.harness/board/rascunho/acme-board/SKILL.md')).toBe(true);
    // agente pode salvar rascunho, mas nada foi publicado nem aprovado
    expect(await c.arquivos.existe('.harness/ezproof.lock.json')).toBe(false);
    const st = await statusDoBoard(c);
    expect(st.output.join('\n')).toContain('Rascunhos de padrão: 1');
  });
});
