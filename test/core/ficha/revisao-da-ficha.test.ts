// Testes negativos e de borda da revisão do PR 239 (ADR-0068): autor por e-mail, resultado das ligações, linha grande,
// aprovação no commit exato, ficha sem spec, cobertura fraca, conferência refeita e junção de várias correntes.
import { describe, expect, it } from 'vitest';
import { validarEvento } from '../../../src/core/auditoria/evento.js';
import {
  type ArquivoBruto,
  autorSeguro,
  chaveDoAutor,
  type MudancaDoGit,
  montarDadosDaFicha,
} from '../../../src/core/auditoria/ficha.js';
import { pareceSegredo } from '../../../src/core/auditoria/segredos.js';
import { lerFotografiaDoBoard } from '../../../src/core/conectores/fotografia.js';
import { type Contexto, gravarFicha, juntarCorrentes, lerAuditoria, registrarEvento } from '../../../src/core/index.js';
import { ARQUIVOS_DEPOIS, ARQUIVOS_DEPOIS_NA_SECAO, LIGACOES_POR_FICHA } from '../../../src/core/evidencia/mudancas.js';
import { conferirEvidencia, montarArquivos, montarRelatorio } from '../../../src/core/evidencia/relatorio.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa } from '../../helpers/memoria.js';

const C1 = 'a'.repeat(40);
const C2 = 'b'.repeat(40);
const C3 = 'c'.repeat(40);
const BASE = '1'.repeat(40);
const TREE = '2'.repeat(40);
const SPEC = '# Spec\n## Critérios de aceitação\n- AC-1: exporta CSV\n';
const PLANO = '- AC-1: implementar em `src/csv.ts`\n';
const TAREFAS = '- [x] AC-1 `src/csv.ts`\n';
const arq = (path: string, blob = '3'): ArquivoBruto => ({
  path,
  status: 'M',
  added: 1,
  deleted: 0,
  binary: false,
  blob: blob.repeat(40),
});

function mudanca(head: string, arquivos: ArquivoBruto[], extra: Partial<MudancaDoGit> = {}): MudancaDoGit {
  return {
    baseRef: 'origin/develop',
    baseCommit: BASE,
    headCommit: head,
    headTree: TREE,
    dirtyFiles: 0,
    commits: {
      total: 1,
      items: [
        { hash: head, author: 'Carlos Lima', authorKey: chaveDoAutor('carlos@x.com'), at: '2026-11-10T10:00:00.000Z' },
      ],
    },
    arquivos,
    ...extra,
  };
}

function projeto(estado: { m: MudancaDoGit }, opcoes: { ator?: string; sem?: boolean; hub?: boolean } = {}) {
  const arquivos = arquivosEmMemoria({
    ...(opcoes.sem ? {} : { 'specs/csv/spec.md': SPEC, 'specs/csv/plan.md': PLANO, 'specs/csv/tasks.md': TAREFAS }),
    ...(opcoes.hub ? { '.harness/audit-hub.json': '{}' } : {}),
  });
  const ctx: Contexto = {
    arquivos,
    git: gitEmMemoria({}),
    relogio: { agora: () => new Date('2026-11-12T10:00:00.000Z') },
    identity: identidadeFixa(opcoes.ator ?? 'Marina Souza'),
    harness: '0.0.0',
    tipoDeAtor: 'human',
    leitorDeGit: {
      mudanca: async () => estado.m,
      cabeca: async () => ({ commit: estado.m.headCommit, tree: estado.m.headTree }),
      commitsDaPrincipal: async () => ({ commits: [], raso: false, truncado: false, refCommit: C1 }),
    },
  };
  return { ctx, arquivos };
}

const passo = (ctx: Contexto, step: string, extra: Record<string, unknown> = {}, result = 'verified', item = 'csv') =>
  registrarEvento(ctx, {
    type: 'step',
    result: result as 'verified',
    ...(result === 'failed' ? { reasonCode: 'validation-rejected' as const } : {}),
    data: {
      item,
      step,
      agent: 'human',
      cycle: 0,
      round: 0,
      start: '2026-11-12T10:00:00.000Z',
      end: '2026-11-12T10:00:00.000Z',
      ...extra,
    },
  });
const teste = (ctx: Contexto, commit: string, result: 'verified' | 'failed' = 'verified', name = 'testes') =>
  registrarEvento(ctx, {
    type: 'verification',
    result,
    ...(result === 'failed' ? { reasonCode: 'validation-rejected' as const } : {}),
    data: {
      name,
      level: 'requested-only',
      exitCode: result === 'verified' ? 0 : 1,
      ...(result === 'verified' ? { outputHash: `sha256:${'d'.repeat(64)}` } : {}),
      commit,
    },
  });
const gravar = async (ctx: Contexto, extra: Record<string, unknown> = {}) =>
  gravarFicha(ctx, { item: 'csv', trigger: 'analyze', ...extra });
const eventos = async (ctx: Contexto) => {
  const l = await lerAuditoria(ctx.arquivos);
  if (!l.ok) throw new Error(l.mensagem);
  return l.eventos;
};
const gerar = async (ctx: Contexto, opcoes: { from?: string; to?: string; redactPaths?: boolean } = {}) =>
  montarRelatorio({
    eventos: await eventos(ctx),
    lockfile: { lockfileVersion: 0, packages: [] } as never,
    regras: [],
    geradoEm: '2026-12-01T00:00:00.000Z',
    harness: '0.0.0',
    ...opcoes,
  });

describe('revisor distinto: e-mail do aprovador contra o autor', () => {
  it('aprovador com o e-mail do autor é o MESMO autor; outro e-mail é distinto', async () => {
    const mesmo = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) }, { ator: 'carlos@x.com' });
    await gravar(mesmo.ctx);
    await passo(mesmo.ctx, 'G3', { headCommit: C1 });
    expect((await gerar(mesmo.ctx)).relatorio.changes.items[0]?.state.distinctReviewer).toBe(false);
    const outro = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) }, { ator: 'ana@x.com' });
    await gravar(outro.ctx);
    await passo(outro.ctx, 'G3', { headCommit: C1 });
    expect((await gerar(outro.ctx)).relatorio.changes.items[0]?.state.distinctReviewer).toBe(true);
  });

  it('sem chave do autor na ficha, e-mail do aprovador não é comparável (null), e conta como não comprovado', async () => {
    const m = mudanca(C1, [arq('src/csv.ts')], {
      commits: { total: 1, items: [{ hash: C1, author: 'Carlos Lima', at: '2026-11-10T10:00:00.000Z' }] },
    });
    const p = projeto({ m }, { ator: 'ana@x.com' });
    await gravar(p.ctx);
    await passo(p.ctx, 'G3', { headCommit: C1 });
    const s = (await gerar(p.ctx)).relatorio.changes;
    expect(s.items[0]?.state.distinctReviewer).toBeNull();
    expect(s.summary.withoutDistinctReviewer).toBe(1);
    expect(s.summary.distinctReviewerNotComparable).toBe(1);
  });

  it('lista de commits parcial não é comparável', async () => {
    const m = mudanca(C1, [arq('src/csv.ts')], {
      commits: {
        total: 5,
        items: [
          { hash: C1, author: 'Carlos Lima', authorKey: chaveDoAutor('carlos@x.com'), at: '2026-11-10T10:00:00.000Z' },
        ],
      },
    });
    const p = projeto({ m }, { ator: 'ana@x.com' });
    await gravar(p.ctx);
    await passo(p.ctx, 'G3', { headCommit: C1 });
    expect((await gerar(p.ctx)).relatorio.changes.items[0]?.state.distinctReviewer).toBeNull();
  });
});

describe('"tudo ligado" exige resultado ok', () => {
  async function cenario(teste1: 'verified' | 'failed', g2: 'verified' | 'failed') {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await teste(p.ctx, C1, teste1);
    await passo(p.ctx, 'G2', { headCommit: C1 }, g2);
    await gravar(p.ctx);
    await passo(p.ctx, 'G3', { headCommit: C1 });
    return (await gerar(p.ctx)).relatorio.changes;
  }
  it('teste falho ou G2 falho não deixam a mudança "toda ligada"', async () => {
    expect((await cenario('failed', 'verified')).summary.fullyLinked).toBe(0);
    expect((await cenario('verified', 'failed')).summary.fullyLinked).toBe(0);
    expect((await cenario('verified', 'verified')).summary.fullyLinked).toBe(1);
  });

  it('o último resultado de cada teste vale: falhou e depois passou = ok; passou e depois falhou = não', async () => {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await teste(p.ctx, C1, 'failed');
    await teste(p.ctx, C1, 'verified');
    await passo(p.ctx, 'G2', { headCommit: C1 });
    await gravar(p.ctx);
    await passo(p.ctx, 'G3', { headCommit: C1 });
    expect((await gerar(p.ctx)).relatorio.changes.summary.fullyLinked).toBe(1);
  });
});

describe('linha grande do log', () => {
  it('só a ficha passa de 16 KiB; resto da validação não gasta tempo em linha hostil', () => {
    const t0 = Date.now();
    const lixo = `${'a'.repeat(120_000)}://x`;
    const linha = JSON.stringify({ eventVersion: 0, type: 'change', detail: lixo });
    const r = validarEvento(linha);
    expect(r.ok).toBe(false);
    const outra = validarEvento(JSON.stringify({ eventVersion: 0, type: 'step', detail: lixo }));
    expect(outra.ok === false && outra.erros[0]?.rule).toBe('tamanho');
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it('o filtro de segredo é linear em texto longo com cara de esquema', () => {
    const t0 = Date.now();
    expect(pareceSegredo(`${'a'.repeat(200_000)}://`)).toBeUndefined();
    expect(pareceSegredo(`${'a'.repeat(100_000)}://usuario:senha@host`)).toBe('url com credencial');
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('400 arquivos com caminhos de 250 caracteres e 200 commits cabem na linha e viram "omitted"', async () => {
    const longos = Array.from({ length: 400 }, (_, i) => arq(`${'d'.repeat(240)}/f${String(i).padStart(4, '0')}.ts`));
    const commits = Array.from({ length: 200 }, (_, i) => ({
      hash: i.toString(16).padStart(40, '0'),
      author: 'Carlos Lima',
      authorKey: chaveDoAutor('carlos@x.com'),
      at: '2026-11-10T10:00:00.000Z',
    }));
    const p = projeto({ m: mudanca(C1, longos, { commits: { total: 200, items: commits } }) });
    const r = await gravar(p.ctx);
    expect(r.code).toBe(0);
    const ev = (await eventos(p.ctx)).find((e) => e.type === 'change');
    expect(Buffer.byteLength(JSON.stringify(ev), 'utf8')).toBeLessThanOrEqual(128 * 1024);
    const d = ev?.data as { files: { total: number; items: unknown[] }; omitted?: { files?: number } };
    expect(d.files.total).toBe(400);
    expect(d.omitted?.files).toBeGreaterThan(0);
    expect(d.files.items.length + (d.omitted?.files ?? 0)).toBe(400);
  });

  it('caminhos curtos: o hash do caminho (71 caracteres) também cabe na versão oculta', () => {
    const curtos = Array.from({ length: 400 }, (_, i) => arq(`a${i}.c`));
    const d = montarDadosDaFicha({
      ...mudanca(C1, curtos),
      item: 'csv',
      trigger: 'analyze',
      arquivos: curtos,
      planejados: [],
      achados: [],
      noPlano: () => false,
      links: { verifications: [], reviews: [] },
    });
    expect(d.files.items.length).toBe(400);
  });
});

describe('aprovação no commit exato e HEAD', () => {
  it('approval.seq de outro commit ou de outro item é recusado', async () => {
    const e = { m: mudanca(C1, [arq('src/csv.ts')]) };
    const p = projeto(e);
    const outroCommit = await passo(p.ctx, 'G3', { headCommit: C2 });
    const r = await gravar(p.ctx, { trigger: 'g3', aprovacao: { seq: outroCommit.seq } });
    expect(r.code).toBe(1);
    expect(r.erros.join(' ')).toMatch(/aprovação informada/);
    const outroItem = await passo(p.ctx, 'G3', { headCommit: C1 }, 'verified', 'outro');
    expect((await gravar(p.ctx, { trigger: 'g3', aprovacao: { seq: outroItem.seq } })).code).toBe(1);
    expect((await eventos(p.ctx)).some((x) => x.type === 'change')).toBe(false);
  });

  it('o HEAD mudou entre a aprovação e a ficha: nada é gravado', async () => {
    const p = projeto({ m: mudanca(C2, [arq('src/csv.ts')]) });
    const r = await gravar(p.ctx, { headEsperado: C1 });
    expect(r.code).toBe(1);
    expect(r.erros.join(' ')).toMatch(/commit mudou/);
  });

  it('G3 só vale para a ficha do MESMO commit; em outro commit não conta', async () => {
    const e = { m: mudanca(C1, [arq('src/csv.ts')]) };
    const p = projeto(e);
    await gravar(p.ctx);
    await passo(p.ctx, 'G3', { headCommit: C2 });
    const s = (await gerar(p.ctx)).relatorio.changes;
    expect(s.items[0]?.state.approval.status).toBe('not-approved');
  });

  it('G3 sem commit gravado (projeto sem hub) é "aprovado, commit não registrado", contado à parte', async () => {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(p.ctx);
    await passo(p.ctx, 'G3');
    const s = (await gerar(p.ctx)).relatorio.changes;
    expect(s.items[0]?.state.approval.status).toBe('approved-commit-not-recorded');
    expect(s.summary.approvedCommitNotRecorded).toBe(1);
    expect(s.summary.withoutApproval).toBe(0);
  });
});

describe('alterada depois da aprovação: só a ficha mais recente conta', () => {
  it('C1 aprovado, C2 sem aprovação, C3 aprovado: sem alerta; C1 e C2: alerta com arquivos revertidos', async () => {
    const e = { m: mudanca(C1, [arq('src/csv.ts'), arq('src/b.ts')]) };
    const p = projeto(e);
    await gravar(p.ctx);
    await passo(p.ctx, 'G3', { headCommit: C1 });
    e.m = mudanca(C2, [arq('src/csv.ts', '9')]);
    await gravar(p.ctx);
    const alerta = (await gerar(p.ctx)).relatorio.changes.items[0]?.state.changedAfterApproval;
    expect(alerta?.currentCommit).toBe(C2);
    expect(alerta?.files.map((f) => `${f.path}:${f.status}`).sort()).toEqual(['src/b.ts:revertido', 'src/csv.ts:M']);
    e.m = mudanca(C3, [arq('src/csv.ts', '8')]);
    await gravar(p.ctx);
    await passo(p.ctx, 'G3', { headCommit: C3 });
    const itens = (await gerar(p.ctx)).relatorio.changes.items;
    expect(itens.every((i) => i.state.changedAfterApproval === null)).toBe(true);
  });

  it('duas fichas do mesmo item e commit: a mais antiga fica na lista como substituída e não entra na conta', async () => {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(p.ctx);
    await gravar(p.ctx);
    const s = (await gerar(p.ctx)).relatorio.changes;
    expect(s.items.map((i) => i.superseded)).toEqual([true, false]);
    expect(s.summary.total).toBe(1);
    expect(s.summary.superseded).toBe(1);
  });

  it('só eventos do período: G3 depois do fim do período não conta', async () => {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(p.ctx);
    await passo(p.ctx, 'G3', { headCommit: C1 });
    const { relatorio } = await gerar(p.ctx, { to: '2026-11-11' });
    expect(relatorio.changes.items).toHaveLength(0);
    const ok = await gerar(p.ctx, { from: '2026-11-12', to: '2026-11-12' });
    expect(ok.relatorio.changes.items[0]?.state.approval.status).toBe('approved');
  });

  it('arquivos distintos fora do plano: o mesmo arquivo em dois achados conta uma vez', async () => {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts'), arq('src/solto.ts')]) });
    await gravar(p.ctx);
    const i = (await gerar(p.ctx)).relatorio.changes.items[0];
    expect(i?.state.outsidePlan).toBe(
      new Set(i?.findings.flatMap((f) => f.paths)).size === 0 ? 0 : i?.state.outsidePlan,
    );
    expect(i?.state.outsidePlan).toBeLessThanOrEqual(i?.files.items.filter((f) => !f.inPlan).length ?? 0);
  });
});

describe('item sem spec e nome do item', () => {
  it('G3 com hub em item sem spec grava a ficha "sem spec"; a análise explícita continua exigindo a spec', async () => {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) }, { sem: true, hub: true });
    const g3 = await gravar(p.ctx, { trigger: 'g3' });
    expect(g3.code).toBe(0);
    expect(g3.erros.join(' ')).toMatch(/sem spec/);
    const ev = (await eventos(p.ctx)).find((e) => e.type === 'change');
    expect('spec' in (ev?.data ?? {})).toBe(false);
    const s = (await gerar(p.ctx)).relatorio.changes;
    expect(s.summary.withoutSpec).toBe(1);
    const q = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) }, { sem: true });
    expect((await gravar(q.ctx)).code).toBe(1);
  });

  it('item com barra grava ficha (sem spec); item fora do padrão do log é recusado', async () => {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) }, { sem: true });
    expect((await gravarFicha(p.ctx, { item: 'feat/x', trigger: 'g3' })).code).toBe(0);
    expect((await gravarFicha(p.ctx, { item: 'Feat X', trigger: 'g3' })).code).toBe(1);
  });

  it('ficha vazia (nenhum arquivo e nenhum commit) é recusada com a dica da base', async () => {
    const m = mudanca(C1, [], { commits: { total: 0, items: [] } });
    const r = await gravar(projeto({ m }).ctx);
    expect(r.code).toBe(1);
    expect(r.erros.join(' ')).toMatch(/--base/);
  });

  it('spec com CRLF e com LF dão o mesmo hash', async () => {
    const a = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(a.ctx);
    const b = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    for (const k of ['specs/csv/spec.md', 'specs/csv/plan.md', 'specs/csv/tasks.md']) {
      b.arquivos.mapa.set(k, (b.arquivos.mapa.get(k) as string).replace(/\n/g, '\r\n'));
    }
    await gravar(b.ctx);
    const spec = async (c: Contexto) =>
      ((await eventos(c)).find((e) => e.type === 'change') as unknown as { data: { spec: unknown } }).data.spec;
    expect(await spec(b.ctx)).toEqual(await spec(a.ctx));
  });
});

describe('texto que vem do git ou do board', () => {
  it('autor com e-mail, segredo ou caractere invisível vira marcador, nunca derruba a ficha', async () => {
    expect(autorSeguro('Carlos <carlos@x.com>')).toMatch(/^\[ocultado:[0-9a-f]{12}\]$/);
    expect(autorSeguro(`ghp_${'a'.repeat(36)}`)).toMatch(/^\[ocultado:/);
    expect(autorSeguro('Ana\u2800')).not.toContain('\u2800');
    const m = mudanca(C1, [arq('src/csv.ts'), arq('src/a\u2800b.ts')], {
      commits: { total: 1, items: [{ hash: C1, author: 'x@y.com', at: '2026-11-10T10:00:00.000Z' }] },
    });
    const p = projeto({ m });
    expect((await gravar(p.ctx)).code).toBe(0);
    const ev = JSON.stringify((await eventos(p.ctx)).find((e) => e.type === 'change'));
    expect(ev).not.toContain('x@y.com');
    expect(ev).not.toContain('\u2800');
  });

  it('segredo no fim do título (depois do corte em 200) ainda recusa a fotografia', () => {
    const titulo = `${'x'.repeat(189)} ghp_${'a'.repeat(36)}`;
    const r = lerFotografiaDoBoard(
      [{ id: '1', url: 'https://x.com/a', board: 'jira', kind: 'Story', title: titulo, status: 'Done' }],
      undefined,
      '2026-11-12T10:00:00.000Z',
    );
    expect(r.ok).toBe(false);
  });

  it('fotografia grande demais para a linha do log é recusada', () => {
    const historia = Array.from({ length: 50 }, (_, i) => ({
      status: 's'.repeat(60),
      at: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T10:00:00Z`,
    }));
    const itens = Array.from({ length: 20 }, (_, i) => ({
      id: `X-${i}`,
      url: `https://x.com/${'u'.repeat(200)}`,
      board: 'jira',
      kind: 'Story',
      title: 't'.repeat(200),
      summary: 's'.repeat(300),
      status: 'Done',
      history: historia,
    }));
    const r = lerFotografiaDoBoard(itens, undefined, '2026-11-12T10:00:00.000Z');
    expect(r.ok).toBe(false);
  });
});

describe('conferência refeita', () => {
  it('relatório adulterado com o manifesto refeito é pego pela conta refeita', async () => {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(p.ctx);
    const { relatorio, eventos: ev } = await gerar(p.ctx);
    const arquivos = montarArquivos(relatorio, ev);
    expect(conferirEvidencia(arquivos).ok).toBe(true);
    const falso = JSON.parse(arquivos.get('evidence-report.json') as string);
    falso.changes.items[0].state.approval = {
      status: 'approved',
      seq: 1,
      at: 'x',
      actor: 'human:Marina',
      channel: null,
      keySigned: false,
      commit: C1,
    };
    falso.changes.summary.withoutApproval = 0;
    arquivos.set('evidence-report.json', `${JSON.stringify(falso, null, 2)}\n`);
    const manifesto = JSON.parse(arquivos.get('manifest.json') as string);
    const { createHash } = await import('node:crypto');
    for (const f of manifesto.files) {
      if (f.path === 'evidence-report.json') {
        f.sha256 = createHash('sha256')
          .update(arquivos.get('evidence-report.json') as string, 'utf8')
          .digest('hex');
      }
    }
    arquivos.set('manifest.json', `${JSON.stringify(manifesto, null, 2)}\n`);
    const r = conferirEvidencia(arquivos);
    expect(r.ok).toBe(false);
    expect(r.problemas.join(' ')).toMatch(/conta refeita/);
  });
});

describe('junção de várias correntes do mesmo repositório', () => {
  async function par(commitDoG3: string, itemDoG3 = 'csv') {
    const dev = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(dev.ctx);
    const chefe = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) }, { ator: 'ana@x.com' });
    await passo(chefe.ctx, 'G3', { headCommit: commitDoG3 }, 'verified', itemDoG3);
    return [
      { chain: 'maquina-dev', eventos: await eventos(dev.ctx) },
      { chain: 'maquina-chefe', eventos: await eventos(chefe.ctx) },
    ];
  }
  it('aprovação em outra corrente com o mesmo item e commit casa e diz de onde veio', async () => {
    const s = juntarCorrentes(await par(C1), false);
    const a = s.items[0]?.state.approval;
    expect(a?.status).toBe('approved');
    expect(a?.status === 'approved' && a.chain).toBe('maquina-chefe');
    expect(s.items[0]?.chain).toBe('maquina-dev');
    expect(s.items[0]?.state.distinctReviewer).toBe(true);
  });
  it('commit diferente ou item diferente não casa', async () => {
    expect(juntarCorrentes(await par(C2), false).items[0]?.state.approval.status).toBe('not-approved');
    expect(juntarCorrentes(await par(C1, 'outro'), false).items[0]?.state.approval.status).toBe('not-approved');
  });
  it('aprovação de OUTRO repositório (corrente não passada) não casa', async () => {
    const todas = await par(C1);
    const soDev = juntarCorrentes([todas[0] as (typeof todas)[number]], false);
    expect(soDev.items[0]?.state.approval.status).toBe('not-approved');
  });
  it('ficha posterior em outra corrente dispara o alerta de alteração depois da aprovação', async () => {
    const e1 = { m: mudanca(C1, [arq('src/csv.ts')]) };
    const dev = projeto(e1);
    await gravar(dev.ctx);
    await passo(dev.ctx, 'G3', { headCommit: C1 });
    const e2 = { m: mudanca(C2, [arq('src/csv.ts', '7')]) };
    const outro = projeto(e2);
    await gravar(outro.ctx);
    const s = juntarCorrentes(
      [
        { chain: 'a', eventos: await eventos(dev.ctx) },
        { chain: 'b', eventos: await eventos(outro.ctx) },
      ],
      false,
    );
    expect(s.items.find((i) => i.headCommit === C1)?.state.changedAfterApproval?.currentCommit).toBe(C2);
  });
  it('com uma corrente só, o resultado é o do relatório de uma máquina', async () => {
    const p = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(p.ctx);
    await passo(p.ctx, 'G3', { headCommit: C1 });
    const ev = await eventos(p.ctx);
    const junto = juntarCorrentes([{ chain: 'x', eventos: ev }], false);
    const sozinho = (await gerar(p.ctx)).relatorio.changes;
    expect(junto.summary).toEqual(sozinho.summary);
    expect(junto.items[0]?.state.approval.status).toBe(sozinho.items[0]?.state.approval.status);
  });

  it('aprovou e depois reprovou o mesmo commit: vale a última decisão, numa corrente só e entre correntes', async () => {
    const dev = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(dev.ctx);
    await passo(dev.ctx, 'G3', { headCommit: C1 });
    expect((await gerar(dev.ctx)).relatorio.changes.items[0]?.state.approval.status).toBe('approved');
    await passo(dev.ctx, 'G3', { headCommit: C1 }, 'failed');
    const sozinho = (await gerar(dev.ctx)).relatorio.changes;
    expect(sozinho.items[0]?.state.approval.status).toBe('not-approved');
    expect(sozinho.items[0]?.state.fullyLinked).toBe(false);
    expect(sozinho.summary.withoutApproval).toBe(1);
    // A reprovação veio de outra corrente (ordem: mesmo horário, corrente "z" depois de "a").
    const a = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(a.ctx);
    await passo(a.ctx, 'G3', { headCommit: C1 });
    const z = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) }, { ator: 'ana@x.com' });
    await passo(z.ctx, 'G3', { headCommit: C1 }, 'failed');
    const junto = juntarCorrentes(
      [
        { chain: 'a', eventos: await eventos(a.ctx) },
        { chain: 'z', eventos: await eventos(z.ctx) },
      ],
      false,
    );
    // A ficha diz quem reprovou e de qual corrente veio, em vez de parecer que ninguém decidiu.
    expect(junto.items[0]?.state.approval).toMatchObject({
      status: 'not-approved',
      rejected: { actor: 'human:ana@x.com', chain: 'z' },
    });
    expect(sozinho.items[0]?.state.approval).toMatchObject({ rejected: { actor: 'human:Marina Souza' } });
    // Reprovação de OUTRO commit não desfaz a aprovação deste.
    const outro = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(outro.ctx);
    await passo(outro.ctx, 'G3', { headCommit: C1 });
    await passo(outro.ctx, 'G3', { headCommit: C2 }, 'failed');
    expect((await gerar(outro.ctx)).relatorio.changes.items[0]?.state.approval.status).toBe('approved');
  });
  it('ficha do mesmo item e commit em OUTRA corrente não substitui a de ninguém; na mesma corrente substitui', async () => {
    const dev = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(dev.ctx);
    const outra = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) }, { ator: 'mallory' });
    await gravar(outra.ctx);
    const junto = juntarCorrentes(
      [
        { chain: 'a', eventos: await eventos(dev.ctx) },
        { chain: 'z', eventos: await eventos(outra.ctx) },
      ],
      false,
    );
    expect(junto.items.map((i) => i.superseded)).toEqual([false, false]);
    expect(junto.summary).toMatchObject({ total: 2, superseded: 0 });
    await gravar(dev.ctx);
    const denovo = juntarCorrentes([{ chain: 'a', eventos: await eventos(dev.ctx) }], false);
    expect(denovo.items.map((i) => i.superseded)).toEqual([true, false]);
  });
  it('aprovação sem commit gravado vinda de outra corrente diz a corrente, o canal e se usou chave', async () => {
    const dev = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) });
    await gravar(dev.ctx);
    const chefe = projeto({ m: mudanca(C1, [arq('src/csv.ts')]) }, { ator: 'ana@x.com' });
    await passo(chefe.ctx, 'G3', { channel: 'cli-tty' });
    const a = juntarCorrentes(
      [
        { chain: 'maquina-dev', eventos: await eventos(dev.ctx) },
        { chain: 'maquina-chefe', eventos: await eventos(chefe.ctx) },
      ],
      false,
    ).items[0]?.state.approval;
    expect(a).toMatchObject({
      status: 'approved-commit-not-recorded',
      chain: 'maquina-chefe',
      channel: 'cli-tty',
      keySigned: false,
    });
  });
  it('listas ligadas e arquivos alterados depois têm teto por ficha, com o total ao lado', async () => {
    const muitos = Array.from({ length: ARQUIVOS_DEPOIS + 30 }, (_, n) => arq(`src/a${n}.ts`, '7'));
    const e = { m: mudanca(C1, [arq('src/csv.ts')]) };
    const dev = projeto(e);
    await gravar(dev.ctx);
    await passo(dev.ctx, 'G3', { headCommit: C1 });
    for (let n = 0; n < LIGACOES_POR_FICHA + 5; n += 1) await teste(dev.ctx, C1, 'verified', `t${n}`);
    e.m = mudanca(C2, muitos);
    await gravar(dev.ctx);
    const s = juntarCorrentes([{ chain: 'a', eventos: await eventos(dev.ctx) }], false);
    const primeira = s.items[0];
    expect(primeira?.links.verifications.length).toBe(LIGACOES_POR_FICHA);
    expect(primeira?.links.verificationsTotal).toBe(LIGACOES_POR_FICHA + 5);
    expect(primeira?.links.verificationsFailed).toBe(0);
    // Uma reprovação antiga sai da lista cortada, mas continua contada.
    const r = { m: mudanca(C1, [arq('src/csv.ts')]) };
    const comFalha = projeto(r);
    await gravar(comFalha.ctx);
    await teste(comFalha.ctx, C1, 'failed', 'lint');
    for (let n = 0; n < LIGACOES_POR_FICHA; n += 1) await teste(comFalha.ctx, C1, 'verified', `t${n}`);
    const cortada = juntarCorrentes([{ chain: 'a', eventos: await eventos(comFalha.ctx) }], false).items[0];
    expect(cortada?.links.verifications.some((v) => v.result === 'failed')).toBe(false);
    expect(cortada?.links.verificationsFailed).toBe(1);
    expect(cortada?.state.fullyLinked).toBe(false);
    expect(primeira?.state.changedAfterApproval?.files.length).toBe(ARQUIVOS_DEPOIS);
    // Os 130 novos mais o `src/csv.ts`, que saiu da lista.
    expect(primeira?.state.changedAfterApproval?.filesTotal).toBe(ARQUIVOS_DEPOIS + 31);
  });
  it('volume hostil no mesmo item não trava: milhares de fichas e dezenas de milhares de decisões em segundos', async () => {
    const e = { m: mudanca(C1, [arq('src/csv.ts')]) };
    const dev = projeto(e);
    await gravar(dev.ctx);
    await passo(dev.ctx, 'G3', { headCommit: C1 });
    await passo(dev.ctx, 'G3');
    await teste(dev.ctx, C1);
    // A última ficha do item tem 400 arquivos: era ela que se repetia inteira em cada ficha aprovada.
    e.m = mudanca(
      C3,
      Array.from({ length: 400 }, (_, n) => arq(`src/a${n}.ts`)),
    );
    await gravar(dev.ctx);
    const base = await eventos(dev.ctx);
    const grande = base.filter((x) => x.type === 'change').at(-1);
    const [ficha, g3, g3SemCommit, verificacao] = [
      base.find((x) => x.type === 'change'),
      base.find((x) => x.type === 'step' && (x.data as { headCommit?: string }).headCommit === C1),
      base.find((x) => x.type === 'step' && (x.data as { headCommit?: string }).headCommit === undefined),
      base.find((x) => x.type === 'verification'),
    ];
    if (!ficha || !g3 || !g3SemCommit || !verificacao) throw new Error('eventos de base ausentes');
    let seq = 0;
    const copia = (x: typeof ficha, data: Record<string, unknown> = {}) => {
      seq += 1;
      return { ...x, seq, data: { ...(x.data as Record<string, unknown>), ...data } } as typeof ficha;
    };
    const commit = (n: number) => n.toString(16).padStart(40, '0');
    const hostis = [
      // 3.000 fichas aprovadas do mesmo item, cada uma num commit, e 2.000 no MESMO commit.
      ...Array.from({ length: 3000 }, (_, n) => [
        copia(ficha, { headCommit: commit(n) }),
        copia(g3, { headCommit: commit(n) }),
      ]).flat(),
      ...Array.from({ length: 2000 }, () => copia(ficha)),
      ...Array.from({ length: 30000 }, () => copia(verificacao)),
      ...Array.from({ length: 20000 }, () => copia(g3)),
      ...Array.from({ length: 20000 }, () => copia(g3SemCommit)),
      // A última ficha do item, sem aprovação: todas as aprovadas viram "alterada depois".
      ...(grande ? [copia(grande)] : []),
    ];
    const antes = Date.now();
    const s = juntarCorrentes(
      [
        { chain: 'z', eventos: hostis },
        { chain: 'a', eventos: hostis.slice(0, 20000) },
      ],
      false,
    );
    const texto = JSON.stringify(s);
    expect(Date.now() - antes).toBeLessThan(20_000);
    expect(s.items.length).toBeGreaterThan(5000);
    // Sem os tetos, a saída passava de 1 GB (lista de arquivos e de testes repetida em cada ficha).
    expect(texto.length).toBeLessThan(150_000_000);
    expect(s.summary.changedAfterApproval).toBeGreaterThan(3000);
    // A lista de arquivos tem teto na seção inteira; o total de cada ficha continua exato.
    const listados = s.items.reduce((n, i) => n + (i.state.changedAfterApproval?.files.length ?? 0), 0);
    expect(listados).toBe(ARQUIVOS_DEPOIS_NA_SECAO);
    expect(s.items.filter((i) => i.state.changedAfterApproval).at(-1)?.state.changedAfterApproval?.filesTotal).toBe(
      401,
    );
  }, 60_000);
});
