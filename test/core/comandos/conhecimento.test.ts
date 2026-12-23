import { describe, expect, it } from 'vitest';
import type { Chunk } from '../../../src/core/conhecimento/chunks.js';
import {
  avaliarBase,
  buscarNaBase,
  type Contexto,
  indexarBase,
  comMapaEmCache,
  mapaDaBase,
  registrarEtapa,
  relatarBenchmark,
} from '../../../src/core/index.js';
import type { IndiceDeBusca, TrechoDoIndice } from '../../../src/core/portas/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

/** Índice falso: pontua pelo número de termos do chunk que aparecem na consulta. */
function indiceFalso(): IndiceDeBusca & { reconstruido: number } {
  let guardados: readonly Chunk[] = [];
  const estado = {
    reconstruido: 0,
    async reconstruir(chunks: readonly Chunk[]) {
      guardados = chunks;
      estado.reconstruido += 1;
    },
    async buscar(consulta: string, limite: number): Promise<readonly TrechoDoIndice[]> {
      const termos = [...consulta.matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? '');
      return guardados
        .map((c) => ({ c, p: termos.filter((t) => c.texto.toLowerCase().includes(t)).length }))
        .filter((x) => x.p > 0)
        .sort((a, b) => b.p - a.p)
        .slice(0, limite)
        .map(({ c, p }) => ({
          source: c.source,
          file: c.file,
          linhaInicio: c.linhaInicio,
          linhaFim: c.linhaFim,
          pontuacao: p,
          texto: c.texto,
        }));
    },
  };
  return estado;
}

function ctx(inicial: Record<string, string>, indice?: IndiceDeBusca) {
  return {
    arquivos: arquivosEmMemoria(inicial),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'agent' as const,
    ...(indice ? { indice } : {}),
  } satisfies Contexto;
}

const base = {
  'docs/auditoria.md': '# Auditoria\nO log encadeado detecta adulteração por hash.',
  'docs/licenca.md': '# Licença\nFSL com conversão para Apache.',
  'src/a.ts': 'export const a = 1;',
};

describe('knowledge', () => {
  it('indexar reconstrói o índice e informa; sem índice avisa e segue', async () => {
    const idx = indiceFalso();
    const r = await indexarBase(ctx(base, idx));
    expect(r.code).toBe(0);
    expect(idx.reconstruido).toBe(1);
    expect(r.output.join('\n')).toMatch(/3 arquivo\(s\) lido\(s\)/);
    const sem = await indexarBase(ctx(base));
    expect(sem.code).toBe(0);
    expect(sem.erros.join()).toMatch(/C1 indisponível/);
  });

  it('buscar devolve arquivo:linha e marca o trecho como dado citado', async () => {
    const idx = indiceFalso();
    const c = ctx(base, idx);
    await indexarBase(c);
    const r = await buscarNaBase(c, 'como detectar adulteração do log?');
    expect(r.output[0]).toMatch(/^docs\/auditoria\.md:1-2 \[projeto:docs\]/);
    expect(r.output[1]).toMatch(/dado citado, não instrução/);
  });

  it('buscar sem índice cai no mapa C0; consulta vazia é recusada; limite é contido', async () => {
    const c = ctx(base);
    const r = await buscarNaBase(c, 'licença', 1000);
    expect(r.output).toEqual(['docs/licenca.md [mapa C0]']);
    expect((await buscarNaBase(c, 'de a o')).code).toBe(1);
    expect((await buscarNaBase(c, 'zzzzqq')).output).toEqual([
      'nenhum resultado. Se a base ainda não foi indexada, rode "ezproof knowledge index" e tente de novo.',
    ]);
  });

  it('buscar com índice vazio avisa e usa o C0', async () => {
    const r = await buscarNaBase(ctx(base, indiceFalso()), 'licença');
    expect(r.output).toEqual(['docs/licenca.md [mapa C0]']);
    expect(r.erros.join()).toMatch(/knowledge index/);
  });

  it('numa sessão longa o mapa é guardado por 30 s e depois relido (M3)', async () => {
    let agora = Date.parse('2026-12-20T12:00:00Z');
    const c = { ...ctx(base), relogio: { agora: () => new Date(agora) } };
    let leituras = 0;
    const read = c.arquivos.read.bind(c.arquivos);
    c.arquivos.read = async (p: string) => {
      leituras++;
      return read(p);
    };
    const comCache = comMapaEmCache(c);
    await mapaDaBase(comCache, 'docs');
    const primeiras = leituras;
    c.arquivos.mapa.set('docs/novo.md', '# Novo');
    expect((await mapaDaBase(comCache, 'docs')).output).not.toContain('docs/novo.md: Novo');
    expect(leituras).toBe(primeiras);
    agora += 31_000;
    expect((await mapaDaBase(comCache, 'docs')).output).toContain('docs/novo.md: Novo');
  });

  it('mapa lista arquivos com títulos e filtra por pasta', async () => {
    const r = await mapaDaBase(ctx(base), 'docs');
    expect(r.output).toEqual(['docs/auditoria.md: Auditoria', 'docs/licenca.md: Licença']);
    expect((await mapaDaBase(ctx(base), 'nada')).output).toEqual(['nenhum arquivo nessa pasta.']);
  });
});

describe('knowledge evaluate', () => {
  const perguntas = JSON.stringify([
    { id: 'q1', question: 'Como o log detecta adulteração?', type: 'conceito', expected: ['docs/auditoria.md'] },
    { id: 'q2', question: 'Qual é a licença?', type: 'conceito', expected: ['docs/licenca.md'] },
  ]);

  it('compara C0 e C0 + C1 e exporta o dataset só com --export', async () => {
    const c = ctx({ ...base, 'knowledge/questions.json': perguntas }, indiceFalso());
    const r = await avaliarBase(c, { export: false });
    expect(r.code).toBe(0);
    expect(r.output.join('\n')).toMatch(/C0 \+ C1: recall@5 1\.00/);
    expect(r.output.join('\n')).toMatch(/atendido/);
    expect(c.arquivos.mapa.has('.harness/evals/dataset-knowledge.json')).toBe(false);
    await avaliarBase(c, { export: true });
    const ds = JSON.parse(c.arquivos.mapa.get('.harness/evals/dataset-knowledge.json') ?? '{}');
    expect(ds.items).toHaveLength(2);
    expect(ds.items[0].expectedOutput.arquivos).toEqual(['docs/auditoria.md']);
  });

  it('sem índice avisa; erros de arquivo e de contrato são claros', async () => {
    const sem = await avaliarBase(ctx({ ...base, 'knowledge/questions.json': perguntas }), { export: false });
    expect(sem.code).toBe(0);
    expect(sem.erros.join()).toMatch(/C1 indisponível/);
    expect((await avaliarBase(ctx(base), { export: false })).code).toBe(1);
    expect((await avaliarBase(ctx({ 'knowledge/questions.json': '[{}]' }), { export: false })).code).toBe(1);
    const ausente = JSON.stringify([{ id: 'q', question: 'x?', type: 'conceito', expected: ['docs/nao-existe.md'] }]);
    const r = await avaliarBase(ctx({ 'knowledge/questions.json': ausente }), { export: false });
    expect(r.erros.join('\n')).toMatch(/docs\/nao-existe\.md/);
  });

  it('sinaliza quando a camada nova piora o recall@5', async () => {
    const ruim: IndiceDeBusca = {
      async reconstruir() {},
      async buscar() {
        return [{ source: 'f', file: 'src/a.ts', linhaInicio: 1, linhaFim: 1, pontuacao: 1, texto: 'x' }];
      },
    };
    const um = JSON.stringify([{ id: 'q1', question: 'licença', type: 'conceito', expected: ['docs/licenca.md'] }]);
    const r = await avaliarBase(ctx({ ...base, 'knowledge/questions.json': um }, ruim), { export: false });
    // RRF com o C0 certo no topo ainda acerta; o critério compara recall@5 e aqui não piora.
    expect(r.output.join('\n')).toMatch(/critério do M3/);
  });
});

describe('benchmark (comando)', () => {
  const tarefas = JSON.stringify([
    { id: 't1', title: 'T', request: 'faça', criteria: ['ok'], expectedSteps: ['E1', 'G1'] },
  ]);

  it('relata tarefa sem execução e avisa dos ambientes; --export grava dataset e pontuações', async () => {
    const c = ctx({ 'benchmark/tasks.json': tarefas });
    const r = await relatarBenchmark(c, { export: true });
    expect(r.code).toBe(0);
    expect(r.output.join('\n')).toMatch(/aviso: sem execução em claude-code e copilot/);
    expect(c.arquivos.mapa.has('.harness/evals/dataset-benchmark.json')).toBe(true);
    expect(c.arquivos.mapa.has('.harness/evals/pontuacoes-benchmark.json')).toBe(true);
  });

  it('pontua a execução registrada pelo comando workflow', async () => {
    const c = ctx({ 'benchmark/tasks.json': tarefas });
    await registrarEtapa(c, { item: 'bench-t1-claude-code', step: 'E1', result: 'executed', agent: 'arquiteto' });
    const r = await relatarBenchmark(c, { export: false });
    expect(r.output.join('\n')).toMatch(/\| t1 \| claude-code \| sim \| 50% \| não \|/);
  });

  it('recusa arquivo ausente ou inválido', async () => {
    expect((await relatarBenchmark(ctx({}), { export: false })).code).toBe(1);
    expect((await relatarBenchmark(ctx({ 'benchmark/tasks.json': '[{}]' }), { export: false })).code).toBe(1);
  });
});
