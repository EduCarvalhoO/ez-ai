import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { adapterAgentsMd } from '../../../src/adapters/agents-md/index.js';
import { adapterGeminiCli } from '../../../src/adapters/gemini-cli/index.js';
import { adapterCursor } from '../../../src/adapters/cursor/index.js';
import { adapterClaudeCode } from '../../../src/adapters/claude-code/index.js';
import { adapterCopilot } from '../../../src/adapters/copilot/index.js';
import {
  type Contexto,
  contextoDoWorkspace,
  evidenciaDoWorkspace,
  gerarMatrizPublica,
  incluirNoWorkspace,
  iniciarWorkspace,
  init,
  listarWorkspace,
  matrizPublica,
  registrarEvento,
  statusDoWorkspace,
  validarWorkspaceInteiro,
} from '../../../src/core/index.js';
import { validarWorkspace } from '../../../src/core/workspace/workspace.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const novoCtx = (inicial: Record<string, string> = {}): Contexto => ({
  arquivos: arquivosEmMemoria(inicial),
  git: gitEmMemoria({}),
  relogio: relogioFixo(),
  identity: identidadeFixa(),
  harness: '0.0.0',
  tipoDeAtor: 'human',
  adapters: [adapterClaudeCode, adapterCopilot, adapterAgentsMd],
});

async function cenario() {
  const api = novoCtx();
  const mobile = novoCtx();
  const solto = novoCtx();
  await init(api, { dryRun: false });
  await init(mobile, { dryRun: false });
  const hub = novoCtx();
  const repos: Record<string, Contexto> = { '../api': api, '../mobile': mobile, '../solto': solto };
  const contextoDe = async (rel: string): Promise<Contexto> => {
    const c = repos[rel];
    if (!c) throw new Error('pasta inexistente');
    return c;
  };
  await iniciarWorkspace(hub, 'loja', false);
  await incluirNoWorkspace(hub, {
    name: 'api',
    path: '../api',
    role: 'backend',
    description: 'API REST',
    dryRun: false,
  });
  await incluirNoWorkspace(hub, { name: 'mobile', path: '../mobile', role: 'mobile', dryRun: false });
  return { hub, contextoDe, api, mobile };
}

describe('workspace de vários repositórios', () => {
  it('init cria o arquivo uma vez; add valida e recusa duplicado e caminho absoluto', async () => {
    const hub = novoCtx();
    expect((await iniciarWorkspace(hub, 'loja', true)).output.join()).toContain('dry-run');
    expect((await iniciarWorkspace(hub, 'Nome Inválido', false)).code).toBe(1);
    expect((await iniciarWorkspace(hub, 'loja', false)).code).toBe(0);
    expect((await iniciarWorkspace(hub, 'loja', false)).code).toBe(1);
    expect((await incluirNoWorkspace(hub, { name: 'api', path: '../api', dryRun: true })).output.join()).toContain(
      'dry-run',
    );
    expect((await incluirNoWorkspace(hub, { name: 'api', path: '../api', dryRun: false })).code).toBe(0);
    expect((await incluirNoWorkspace(hub, { name: 'api', path: '../outro', dryRun: false })).code).toBe(1);
    expect((await incluirNoWorkspace(hub, { name: 'b', path: '../api', dryRun: false })).code).toBe(1);
    for (const ruim of ['/etc', 'C:\\x', '~/x', 'a\\b', '', '.', '../../x', 'a/../b', '../a/..']) {
      expect((await incluirNoWorkspace(hub, { name: 'c', path: ruim, dryRun: false })).code).toBe(1);
    }
  });

  it('sem arquivo de workspace, todo comando manda criar com passo a passo', async () => {
    const hub = novoCtx();
    const cd = async () => novoCtx();
    for (const f of [listarWorkspace, statusDoWorkspace, validarWorkspaceInteiro, contextoDoWorkspace]) {
      const r = await f(hub, cd);
      expect(r.code).toBe(1);
      expect(r.erros.join()).toContain('workspace init');
    }
    expect((await evidenciaDoWorkspace(hub, cd, { dryRun: false })).code).toBe(1);
    expect((await incluirNoWorkspace(hub, { name: 'a', path: '../a', dryRun: false })).code).toBe(1);
  });

  it('list, status, validate e context enxergam cada repositório e apontam o que falta', async () => {
    const { hub, contextoDe } = await cenario();
    const lista = await listarWorkspace(hub, contextoDe);
    expect(lista.output.join('\n')).toContain('api  ../api  (backend)');
    const st = await statusDoWorkspace(hub, contextoDe);
    expect(st.code).toBe(0);
    expect(st.output.join('\n')).toContain('corrente íntegra');
    const ctxTexto = (await contextoDoWorkspace(hub, contextoDe)).output.join('\n');
    expect(ctxTexto).toContain('## api (backend)');
    expect(ctxTexto).toContain('API REST');
    expect((await validarWorkspaceInteiro(hub, contextoDe)).code).toBe(0);

    await incluirNoWorkspace(hub, { name: 'solto', path: '../solto', dryRun: false });
    await incluirNoWorkspace(hub, { name: 'sumido', path: '../sumido', dryRun: false });
    expect((await listarWorkspace(hub, contextoDe)).output.join('\n')).toContain('sem ezproof');
    expect((await listarWorkspace(hub, contextoDe)).output.join('\n')).toContain('inacessível');
    expect((await statusDoWorkspace(hub, contextoDe)).code).toBe(1);
    expect((await validarWorkspaceInteiro(hub, contextoDe)).code).toBe(1);
    expect((await contextoDoWorkspace(hub, contextoDe)).output.join('\n')).toContain('sem ezproof');
  });

  it('status acusa log quebrado e evidence gera a pasta em cada repositório', async () => {
    const { hub, contextoDe, api, mobile } = await cenario();
    const r = await evidenciaDoWorkspace(hub, contextoDe, { dryRun: false });
    expect(r.code).toBe(0);
    for (const c of [api, mobile]) {
      expect(
        [...(c.arquivos as unknown as { mapa: Map<string, string> }).mapa.keys()].some((k) =>
          k.endsWith('manifest.json'),
        ),
      ).toBe(true);
    }
    await registrarEvento(api, {
      type: 'verification',
      result: 'requested',
      data: { name: 'testes', level: 'requested-only' },
    });
    const mapa = (api.arquivos as unknown as { mapa: Map<string, string> }).mapa;
    const log = [...mapa.keys()].find((k) => k.startsWith('.harness/audit/') && k.endsWith('.jsonl')) as string;
    mapa.set(log, `${mapa.get(log)}lixo\n`);
    const st = await statusDoWorkspace(hub, contextoDe);
    expect(st.code).toBe(1);
    expect(st.output.join('\n')).toContain('QUEBRADO');
  });

  it('arquivo de workspace malformado é recusado campo a campo', () => {
    const ok = { workspaceVersion: 0, name: 'loja', repositories: [{ name: 'api', path: '../api' }] };
    expect(validarWorkspace(JSON.stringify(ok)).ok).toBe(true);
    const ruins: unknown[] = [
      { ...ok, workspaceVersion: 1 },
      { ...ok, extra: 1 },
      { ...ok, name: 'X Y' },
      { ...ok, repositories: 'x' },
      { ...ok, repositories: [1] },
      { ...ok, repositories: [{ name: 'api', path: '../api', extra: 1 }] },
      { ...ok, repositories: [{ name: 'API', path: '../api' }] },
      { ...ok, repositories: [{ name: 'api' }] },
      { ...ok, repositories: [{ name: 'api', path: '../api', role: '' }] },
      {
        ...ok,
        repositories: [
          { name: 'api', path: '../api/' },
          { name: 'b', path: '../api' },
        ],
      },
      { ...ok, repositories: [{ name: 'api', path: '../api\u202e' }] },
      { ...ok, repositories: Array.from({ length: 51 }, (_, i) => ({ name: `r${i}`, path: `../r${i}` })) },
    ];
    for (const r of ruins) expect(validarWorkspace(JSON.stringify(r)).ok, JSON.stringify(r).slice(0, 80)).toBe(false);
    expect(validarWorkspace('[]').ok).toBe(false);
    expect(validarWorkspace('{').ok).toBe(false);
  });
});

describe('matriz pública', () => {
  const adapters = [adapterClaudeCode, adapterCopilot, adapterAgentsMd, adapterGeminiCli, adapterCursor];
  it('docs/matriz-publica.md é exatamente o que os adapters geram (rode `npm run matrix` se falhar)', () => {
    const doc = readFileSync('docs/matriz-publica.md', 'utf8').replace(/\r\n/g, '\n');
    expect(doc).toBe(`${gerarMatrizPublica(adapters).trimEnd()}\n`);
  });

  it('cobre todos os tipos de componente e o aviso de prova manual pendente', () => {
    const md = gerarMatrizPublica(adapters);
    for (const t of ['instruction', 'agent', 'skill', 'hook', 'mcp', 'policy']) expect(md).toContain(`| ${t} |`);
    expect(md).toContain('**pendente**');
  });

  it('o comando devolve a matriz; sem adapter, recusa', async () => {
    expect((await matrizPublica(novoCtx())).output.join('\n')).toContain('o que cada ambiente bloqueia');
    expect((await matrizPublica({ ...novoCtx(), adapters: [] })).code).toBe(1);
  });
});
