// Ficha de mudança (ADR-0068): gravação, relatório, mudança após aprovação, --redact-paths, conciliação e entrada hostil.
import { describe, expect, it } from 'vitest';
import { verificarCadeia } from '../../../src/core/auditoria/cadeia.js';
import { validarEvento } from '../../../src/core/auditoria/evento.js';
import { montarDadosDaFicha, type ArquivoBruto, type MudancaDoGit } from '../../../src/core/auditoria/ficha.js';
import {
  type Contexto,
  gerarEvidencia,
  gravarFicha,
  init,
  lerAuditoria,
  registrarEvento,
} from '../../../src/core/index.js';
import { lerFotografiaDoBoard } from '../../../src/core/conectores/fotografia.js';
import {
  conferirEvidencia,
  montarArquivos,
  montarRelatorio,
  renderizarMarkdown,
} from '../../../src/core/evidencia/relatorio.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa } from '../../helpers/memoria.js';

const C1 = 'a'.repeat(40);
const C2 = 'b'.repeat(40);
const C3 = 'c'.repeat(40);
const BASE = '1'.repeat(40);
const TREE = '2'.repeat(40);
const BLOB = (n: string) => n.repeat(40).slice(0, 40);

const SPEC = '# Spec\n## Critérios de aceitação\n- AC-1: exporta CSV\n';
const PLANO = '- AC-1: implementar em `src/csv.ts` e testar em `test/csv.test.ts`\n';
const TAREFAS = '- [x] AC-1 `src/csv.ts`\n';

function arquivosDaMudanca(extra: ArquivoBruto[] = []): ArquivoBruto[] {
  return [
    { path: 'src/csv.ts', status: 'A', added: 148, deleted: 0, binary: false, blob: BLOB('3') },
    { path: 'test/csv.test.ts', status: 'A', added: 51, deleted: 0, binary: false, blob: BLOB('4') },
    { path: 'src/pagamentos/conciliacao.ts', status: 'M', added: 5, deleted: 1, binary: false, blob: BLOB('5') },
    ...extra,
  ];
}

function mudanca(head: string, arquivos: ArquivoBruto[], commits: string[] = [head]): MudancaDoGit {
  return {
    baseRef: 'origin/develop',
    baseCommit: BASE,
    headCommit: head,
    headTree: TREE,
    dirtyFiles: 0,
    commits: {
      total: commits.length,
      items: commits.map((h) => ({ hash: h, author: 'Carlos Lima', at: '2026-11-10T10:00:00.000Z' })),
    },
    arquivos,
  };
}

function projeto(estado: { m: MudancaDoGit }, extras: Record<string, string> = {}) {
  let instante = '2026-11-12T10:00:00.000Z';
  const arquivos = arquivosEmMemoria({
    'specs/csv/spec.md': SPEC,
    'specs/csv/plan.md': PLANO,
    'specs/csv/tasks.md': TAREFAS,
    ...extras,
  });
  const ctx: Contexto = {
    arquivos,
    git: gitEmMemoria({}),
    relogio: { agora: () => new Date(instante) },
    identity: identidadeFixa('Marina Souza'),
    harness: '0.0.0',
    tipoDeAtor: 'human',
    leitorDeGit: {
      mudanca: async () => estado.m,
      cabeca: async () => ({ commit: estado.m.headCommit, tree: estado.m.headTree }),
      commitsDaPrincipal: async () => ({ commits: [], raso: false, truncado: false, refCommit: 'a'.repeat(40) }),
    },
  };
  return {
    ctx,
    arquivos,
    em: (iso: string) => {
      instante = iso;
    },
  };
}

async function passo(ctx: Contexto, step: string, extra: Record<string, unknown> = {}, result = 'verified') {
  const agora = ctx.relogio.agora().toISOString();
  return registrarEvento(ctx, {
    type: 'step',
    result: result as 'verified',
    data: { item: 'csv', step, agent: 'human', cycle: 0, round: 0, start: agora, end: agora, ...extra },
  });
}

const ficha = async (ctx: Contexto, extra: Record<string, unknown> = {}) => {
  const r = await gravarFicha(ctx, { item: 'csv', trigger: 'analyze', ...extra });
  expect(r.erros.filter((e) => !e.startsWith('aviso'))).toEqual([]);
  return r;
};

const gerar = async (
  ctx: Contexto,
  opcoes: {
    redactPaths?: boolean;
    conciliacao?: NonNullable<Parameters<typeof montarRelatorio>[0]['conciliacao']>;
  } = {},
) => {
  const log = await lerAuditoria(ctx.arquivos);
  if (!log.ok) throw new Error(log.mensagem);
  return montarRelatorio({
    eventos: log.eventos,
    lockfile: { lockfileVersion: 0, packages: [] } as never,
    regras: [],
    geradoEm: '2026-12-01T00:00:00.000Z',
    harness: '0.0.0',
    ...opcoes,
  });
};

describe('gravar a ficha', () => {
  it('grava o evento change com commit, arquivos, achados e hashes, sem código nem mensagem de commit', async () => {
    const e = { m: mudanca(C1, arquivosDaMudanca()) };
    const p = projeto(e);
    await ficha(p.ctx);
    const log = await lerAuditoria(p.arquivos);
    if (!log.ok) throw new Error('log');
    const ev = log.eventos.find((x) => x.type === 'change');
    const d = ev?.data as never as ReturnType<typeof montarDadosDaFicha>;
    expect(d.headCommit).toBe(C1);
    expect(d.files.total).toBe(3);
    expect(d.files.added).toBe(204);
    expect(d.files.items.find((a) => a.path === 'src/csv.ts')?.inPlan).toBe(true);
    expect(d.files.items.find((a) => a.path === 'src/pagamentos/conciliacao.ts')?.inPlan).toBe(false);
    expect(
      d.findings.some((f) => f.rule === 'arquivo-fora-do-plano' && f.paths.includes('src/pagamentos/conciliacao.ts')),
    ).toBe(true);
    expect(d.spec?.spec).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(d.planned).toContain('src/csv.ts');
    // nada de mensagem de commit, e-mail ou conteúdo: só as chaves do contrato
    expect(Object.keys(d.commits.items[0] ?? {}).sort()).toEqual(['at', 'author', 'hash']);
  });

  it('exige o git e recusa PR com segredo, sem gravar nada', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    const semGit = await gravarFicha(
      { ...p.ctx, leitorDeGit: undefined as never },
      { item: 'csv', trigger: 'analyze' },
    );
    expect(semGit.code).toBe(1);
    const r = await gravarFicha(p.ctx, {
      item: 'csv',
      trigger: 'analyze',
      pr: 'https://exemplo.com/pull/9?token=abc123',
    });
    expect(r.code).toBe(1);
    const log = await lerAuditoria(p.arquivos);
    expect(log.ok && log.eventos.filter((x) => x.type === 'change')).toEqual([]);
  });

  it('o PR informado vira url e número', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await ficha(p.ctx, { pr: 'https://github.com/exemplo/pagamentos-api/pull/142' });
    const log = await lerAuditoria(p.arquivos);
    const d = log.ok ? (log.eventos.at(-1)?.data as { pr?: { number?: number } }) : undefined;
    expect(d?.pr?.number).toBe(142);
  });

  it('item de board com segredo no título é recusado e nada é gravado', async () => {
    const p = projeto(
      { m: mudanca(C1, arquivosDaMudanca()) },
      {
        'board.json': JSON.stringify([
          {
            id: 'PAY-1',
            board: 'jira',
            url: 'https://x.atlassian.net/browse/PAY-1',
            kind: 'Story',
            title: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
            status: 'Done',
          },
        ]),
      },
    );
    const r = await gravarFicha(p.ctx, { item: 'csv', trigger: 'analyze', itensDoBoard: 'board.json' });
    expect(r.code).toBe(1);
    expect(r.erros.join(' ')).toMatch(/parece conter/);
  });

  it('fotografia do board descarta descrição e comentários e guarda o histórico em ordem', () => {
    const r = lerFotografiaDoBoard(
      {
        items: [
          {
            id: 4521,
            board: 'azure-devops',
            url: 'https://dev.azure.com/org/proj/_workitems/edit/4521',
            type: 'User Story',
            title: 'Exportar CSV',
            status: 'Done',
            description: 'texto longo com dado pessoal',
            comments: ['oi'],
            history: [
              { status: 'Done', at: '2026-11-10T10:00:00Z' },
              { status: 'Active', at: '2026-11-01T10:00:00Z' },
            ],
          },
        ],
      },
      undefined,
      '2026-11-12T10:00:00.000Z',
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const item = r.itens[0] as unknown as Record<string, unknown>;
    expect(item).not.toHaveProperty('description');
    expect(item).not.toHaveProperty('comments');
    expect(r.itens[0]?.history.map((h) => h.status)).toEqual(['Active', 'Done']);
    expect(r.itens[0]?.capturedAt).toBe('2026-11-12T10:00:00.000Z');
  });
});

describe('relatório: seção Mudanças', () => {
  it('log antigo, sem ficha: mostra a aprovação como anterior à ficha', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await passo(p.ctx, 'G3');
    const { relatorio } = await gerar(p.ctx);
    expect(relatorio.changes.items).toEqual([]);
    expect(relatorio.changes.approvalsWithoutChange).toHaveLength(1);
    const md = renderizarMarkdown(relatorio);
    expect(md).toContain('Aprovações sem ficha');
    const arquivos = montarArquivos(relatorio, (await gerar(p.ctx)).eventos);
    expect(conferirEvidencia(arquivos).ok).toBe(true);
  });

  it('mudança sem item de board aparece como "sem item vinculado"', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await ficha(p.ctx);
    const { relatorio } = await gerar(p.ctx);
    expect(relatorio.changes.summary.withoutBoardItem).toBe(1);
    expect(renderizarMarkdown(relatorio)).toContain('Sem item vinculado');
  });

  it('com item de board: mostra a fotografia e avisa que é cópia do momento', async () => {
    const p = projeto(
      { m: mudanca(C1, arquivosDaMudanca()) },
      {
        'b.json': JSON.stringify([
          {
            id: 'PAY-7',
            board: 'jira',
            url: 'https://x.atlassian.net/browse/PAY-7',
            kind: 'Story',
            title: 'Exportar CSV',
            status: 'Done',
            history: [{ status: 'In Progress', at: '2026-11-02T10:00:00Z' }],
          },
        ]),
      },
    );
    await ficha(p.ctx, { itensDoBoard: 'b.json' });
    const md = renderizarMarkdown((await gerar(p.ctx)).relatorio);
    expect(md).toContain('PAY-7');
    expect(md).toContain('cópia do momento');
  });

  it('aprovada em um commit e hoje em outro, sem novo G3: alerta e lista o arquivo tocado depois', async () => {
    const e = { m: mudanca(C1, arquivosDaMudanca()) };
    const p = projeto(e);
    await passo(p.ctx, 'G3', { headCommit: C1 });
    await ficha(p.ctx, { itensDoBoard: undefined });
    p.em('2026-11-14T10:00:00.000Z');
    e.m = mudanca(
      C2,
      arquivosDaMudanca().map((a) => (a.path === 'src/csv.ts' ? { ...a, added: 152, blob: BLOB('9') } : a)),
      [C1, C2],
    );
    await ficha(p.ctx);
    const { relatorio } = await gerar(p.ctx);
    const primeira = relatorio.changes.items[0];
    expect(primeira?.state.approval.status).toBe('approved');
    expect(primeira?.state.changedAfterApproval?.currentCommit).toBe(C2);
    expect(primeira?.state.changedAfterApproval?.files.map((f) => f.path)).toEqual(['src/csv.ts']);
    expect(primeira?.state.changedAfterApproval?.commits).toBe(1);
    expect(relatorio.changes.summary.changedAfterApproval).toBeGreaterThanOrEqual(1);
    expect(renderizarMarkdown(relatorio)).toContain('hoje está em');
    // novo G3 no commit novo: o alerta some
    await passo(p.ctx, 'G3', { headCommit: C2 });
    const depois = (await gerar(p.ctx)).relatorio.changes.items[0];
    expect(depois?.state.changedAfterApproval).toBeNull();
  });

  it('achado fora do plano conta no resumo e sai na ficha', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await ficha(p.ctx);
    const { relatorio } = await gerar(p.ctx);
    expect(relatorio.changes.summary.withFindingsOutsidePlan).toBe(1);
    expect(renderizarMarkdown(relatorio)).toContain('arquivo-fora-do-plano');
  });

  it('revisor é o mesmo nome do autor declarado: não conta como independente', async () => {
    const e = { m: mudanca(C1, arquivosDaMudanca()) };
    const p = projeto(e);
    e.m = {
      ...e.m,
      commits: { total: 1, items: [{ hash: C1, author: 'Marina Souza', at: '2026-11-10T10:00:00.000Z' }] },
    };
    await passo(p.ctx, 'G3', { headCommit: C1 });
    await ficha(p.ctx);
    expect((await gerar(p.ctx)).relatorio.changes.items[0]?.state.distinctReviewer).toBe(false);
  });

  it('ligações: verificação e revisão G2 do mesmo commit entram, e a ficha fica "toda ligada"', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await registrarEvento(p.ctx, {
      type: 'verification',
      result: 'verified',
      data: {
        name: 'testes',
        level: 'requested-only',
        exitCode: 0,
        outputHash: `sha256:${'d'.repeat(64)}`,
        commit: C1,
      },
    });
    await passo(p.ctx, 'G2', { headCommit: C1 });
    await passo(p.ctx, 'G3', { headCommit: C1 });
    await ficha(p.ctx);
    const f = (await gerar(p.ctx)).relatorio.changes.items[0];
    expect(f?.links.verifications).toHaveLength(1);
    expect(f?.links.reviews.length).toBeGreaterThanOrEqual(1);
    expect(f?.state.fullyLinked).toBe(true);
  });

  it('o mapa de controles conta fichas para A.8.32, CC8.1, LGPD art. 49 e Banco Central art. 3º, § 3º, I', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await ficha(p.ctx);
    const { relatorio } = await gerar(p.ctx);
    const doControle = relatorio.controls.filter((c) => c.section === 'changes');
    expect(doControle.map((c) => c.control).sort()).toEqual(['A.8.32', 'CC8.1', 'art. 3º, § 3º, I', 'art. 49']);
    expect(doControle.every((c) => c.count === 1 && c.status === 'evidenced')).toBe(true);
  });
});

describe('--redact-paths', () => {
  it('nenhum caminho claro no relatório nem no trecho do log, e a conferência offline passa', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await ficha(p.ctx);
    const { relatorio, eventos } = await gerar(p.ctx, { redactPaths: true });
    const arquivos = montarArquivos(relatorio, eventos);
    for (const [nome, conteudo] of arquivos) {
      if (nome === 'manifest.json') continue;
      expect(conteudo, nome).not.toContain('src/csv.ts');
      expect(conteudo, nome).not.toContain('conciliacao.ts');
    }
    const r = conferirEvidencia(arquivos);
    expect(r.problemas).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('o hash do evento é o mesmo com o caminho claro ou oculto', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await ficha(p.ctx);
    const claro = montarArquivos(...((r) => [r.relatorio, r.eventos] as const)(await gerar(p.ctx)));
    const oculto = montarArquivos(
      ...((r) => [r.relatorio, r.eventos] as const)(await gerar(p.ctx, { redactPaths: true })),
    );
    const hashes = (a: Map<string, string>) =>
      (a.get('audit-excerpt.jsonl') ?? '')
        .split('\n')
        .filter(Boolean)
        .map((l) => (JSON.parse(l) as { hash: string }).hash);
    expect(hashes(oculto)).toEqual(hashes(claro));
    expect(verificarCadeia((oculto.get('audit-excerpt.jsonl') ?? '').split('\n').filter(Boolean)).ok).toBe(true);
  });

  it('relatório que diz ter ocultado mas traz caminho claro no log é recusado', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await ficha(p.ctx);
    const { relatorio, eventos } = await gerar(p.ctx, { redactPaths: true });
    const claro = montarArquivos({ ...relatorio, changes: { ...relatorio.changes, redactedPaths: false } }, eventos);
    const adulterado = new Map(montarArquivos(relatorio, eventos));
    adulterado.set('audit-excerpt.jsonl', claro.get('audit-excerpt.jsonl') ?? '');
    // refaz o manifesto para isolar a regra nova
    const m = JSON.parse(adulterado.get('manifest.json') ?? '{}') as {
      files: { path: string; sha256: string; bytes: number }[];
    };
    const { createHash } = await import('node:crypto');
    for (const f of m.files) {
      const c = adulterado.get(f.path) ?? '';
      f.sha256 = createHash('sha256').update(c, 'utf8').digest('hex');
      f.bytes = Buffer.byteLength(c, 'utf8');
    }
    adulterado.set('manifest.json', JSON.stringify(m));
    expect(conferirEvidencia(adulterado).problemas.join(' ')).toMatch(/caminho claro/);
  });
});

describe('conciliação com o Git', () => {
  it('commit sem ficha é órfão; cobertos por hash, árvore, PR e merge não são', async () => {
    const e = { m: mudanca(C1, arquivosDaMudanca(), [C1]) };
    const p = projeto(e);
    await ficha(p.ctx, { pr: 'https://github.com/o/r/pull/142' });
    const commit = (hash: string, extra: object = {}) => ({
      hash,
      parents: [] as string[],
      tree: '9'.repeat(40),
      author: 'X',
      at: '2026-11-11T10:00:00.000Z',
      committedAt: '2026-11-11T10:00:00.000Z',
      ...extra,
    });
    const { relatorio } = await gerar(p.ctx, {
      conciliacao: {
        ref: 'origin/main',
        raso: false,
        truncado: false,
        commits: [
          commit(C1),
          commit('d'.repeat(40), { tree: TREE }),
          commit('e'.repeat(40), { prNumber: 142 }),
          commit('f'.repeat(40), { parents: ['0'.repeat(40), C1] }),
          commit(C3),
        ],
      },
    });
    const r = relatorio.reconciliation;
    expect(r?.population).toBe(5);
    expect(r?.covered).toBe(4);
    expect(r?.orphans.map((o) => o.hash)).toEqual([C3]);
    expect(r?.coveredBy.map((c) => c.via).sort()).toEqual(['commit', 'merge', 'pr', 'tree']);
    expect(renderizarMarkdown(relatorio)).toContain('sem ficha');
  });

  it('clone raso e lista truncada são avisados no relatório', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    const { relatorio } = await gerar(p.ctx, { conciliacao: { ref: 'main', commits: [], raso: true, truncado: true } });
    const md = renderizarMarkdown(relatorio);
    expect(md).toContain('Clone raso');
    expect(md).toContain('Lista truncada');
  });
});

describe('entrada hostil', () => {
  const evento = async (arquivos: ArquivoBruto[]) => {
    const p = projeto({ m: mudanca(C1, arquivos) });
    const r = await gravarFicha(p.ctx, { item: 'csv', trigger: 'analyze' });
    const log = await lerAuditoria(p.arquivos);
    return { r, log };
  };

  it('caractere invisível é escapado; caminho gigante, com cara de segredo ou de hash vira marcador; a ficha é gravada', async () => {
    const { r, log } = await evento([
      { path: 'src/\u202Eevil.ts', status: 'M', added: 1, deleted: 0, binary: false },
      { path: `src/${'a'.repeat(5000)}.ts`, status: 'M', added: 1, deleted: 0, binary: false },
      { path: 'src/ghp_abcdefghijklmnopqrstuvwxyz0123456789.ts', status: 'M', added: 1, deleted: 0, binary: false },
      { path: `sha256:${'0'.repeat(64)}`, status: 'M', added: 1, deleted: 0, binary: false },
      { path: 'src/ok.ts', status: 'M', added: 1, deleted: 0, binary: false },
    ]);
    expect(r.code).toBe(0);
    expect(log.ok).toBe(true);
    const d = log.ok ? (log.eventos.at(-1)?.data as { files: { items: { path: string }[] } }) : undefined;
    const caminhos = d?.files.items.map((a) => a.path) ?? [];
    expect(caminhos.filter((c) => c.startsWith('[ocultado:'))).toHaveLength(3);
    expect(caminhos).toContain('src/<U+202E>evil.ts');
    expect(caminhos).toContain('src/ok.ts');
  });

  it('mil arquivos: guarda 400, o total real e o hash da lista inteira, e a linha cabe no limite', async () => {
    const muitos: ArquivoBruto[] = Array.from({ length: 1000 }, (_, i) => ({
      path: `src/gerado/arquivo-${String(i).padStart(4, '0')}-com-nome-bem-comprido-para-pesar-na-linha.ts`,
      status: 'A',
      added: 10,
      deleted: 0,
      binary: false,
      blob: BLOB('7'),
    }));
    const { r, log } = await evento(muitos);
    expect(r.code).toBe(0);
    expect(r.erros.join(' ')).toMatch(/1000 arquivos/);
    const d = log.ok
      ? (log.eventos.at(-1)?.data as { files: { total: number; items: unknown[]; added: number } })
      : undefined;
    expect(d?.files.total).toBe(1000);
    expect(d?.files.items).toHaveLength(400);
    expect(d?.files.added).toBe(10000);
  });

  it('autor com caractere de controle é limpo; evento com segredo em campo novo é recusado pelo validador', async () => {
    const dados = montarDadosDaFicha({
      item: 'csv',
      trigger: 'analyze',
      baseRef: 'main',
      baseCommit: BASE,
      headCommit: C1,
      headTree: TREE,
      dirtyFiles: 0,
      commits: { total: 1, items: [{ hash: C1, author: 'Joao\u202E\n', at: '2026-11-10T10:00:00.000Z' }] },
      arquivos: [],
      planejados: [],
      achados: [],
      noPlano: () => true,
      spec: {
        spec: `sha256:${'a'.repeat(64)}`,
        plan: `sha256:${'a'.repeat(64)}`,
        tasks: `sha256:${'a'.repeat(64)}`,
        criteria: 1,
      },
      links: { verifications: [], reviews: [] },
    });
    expect(dados.commits.items[0]?.author).not.toMatch(/[\u202E\n]/);
    const linha = (data: object) =>
      JSON.stringify({
        eventVersion: 0,
        seq: 1,
        at: '2026-11-10T10:00:00.000Z',
        type: 'change',
        actor: { type: 'human', id: 'x' },
        harness: '0.0.0',
        result: 'executed',
        data,
        previous: null,
        hash: `sha256:${'0'.repeat(64)}`,
      });
    const comSegredo = { ...dados, pr: { url: 'https://x.com/pull/1?access_token=abc' } };
    const r = validarEvento(linha(comSegredo));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(JSON.stringify(r.erros)).toMatch(/parece-segredo|pattern/);
  });
});

describe('comando evidence com ficha', () => {
  it('--reconcile e --redact-paths: grava a pasta, avisa órfãos e a conferência offline passa', async () => {
    const p = projeto({ m: mudanca(C1, arquivosDaMudanca()) });
    await init(p.ctx, { dryRun: false });
    await ficha(p.ctx);
    const ctx: Contexto = {
      ...p.ctx,
      leitorDeGit: {
        ...(p.ctx.leitorDeGit as NonNullable<Contexto['leitorDeGit']>),
        commitsDaPrincipal: async (ref) => ({
          commits: [
            {
              hash: C3,
              parents: [],
              tree: '9'.repeat(40),
              author: 'Fora',
              at: '2026-11-11T10:00:00.000Z',
              committedAt: '2026-11-11T10:00:00.000Z',
            },
            {
              hash: C1,
              parents: [],
              tree: '9'.repeat(40),
              author: 'Dev',
              at: '2026-11-11T10:00:00.000Z',
              committedAt: '2026-11-11T10:00:00.000Z',
            },
          ],
          raso: ref === 'inexistente',
          refCommit: 'a'.repeat(40),
          truncado: false,
        }),
      },
    };
    const r = await gerarEvidencia(ctx, { dryRun: false, reconcile: true, redactPaths: true, output: 'saida' });
    expect(r.code).toBe(0);
    const md = p.arquivos.mapa.get('saida/evidence-report.md') ?? '';
    expect(md).toContain('1 sem ficha');
    expect(md).not.toContain('src/csv.ts');
    const pasta = new Map(
      [...p.arquivos.mapa].filter(([k]) => k.startsWith('saida/')).map(([k, v]) => [k.slice(6), v]),
    );
    expect(conferirEvidencia(pasta).problemas).toEqual([]);
    const semGit = await gerarEvidencia(
      { ...p.ctx, leitorDeGit: undefined as never },
      { dryRun: true, reconcile: true },
    );
    expect(semGit.code).toBe(1);
  });
});
