// Spec-Driven Development (ADR-0046). Os nomes dos testes citam o critério que provam (AC-n da specs/sprint-26-sdd).
import { describe, expect, it } from 'vitest';
import { clarificarSpec, rastrearSpec, registrarEtapa } from '../../../src/core/index.js';
import { validarConfiguracaoDoWorkflow } from '../../../src/core/workflow/configuracao.js';
import { clarificar, pontuarSpec, rastrear, SPEC_PADRAO } from '../../../src/core/workflow/spec.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const BOA = `# Spec
## Objetivo
Permitir exportar o relatório em CSV pelo comando de relatório.
## Critérios de aceite
- AC-1: \`ezproof report --csv\` grava \`relatorio.csv\` com cabeçalho e uma linha por item.
- AC-2: sem itens, o comando recusa com código 1 e a mensagem "nada para exportar".
## Fora de escopo
Exportar em outros formatos além de CSV.
## Testes previstos
- AC-1 coberto por test/report.test.ts (conteúdo do arquivo).
- AC-2 coberto por test/report.test.ts (recusa sem itens).
## Riscos
Arquivo grande demais para a memória do processo.
## Em aberto
Nenhuma.
`;
const RUIM = '# Spec\n## Objetivo\nMelhorar etc.\n## Critérios de aceite\n- ficar rápido e intuitivo\n';

const ctx = (inicial: Record<string, string> = {}) => ({
  arquivos: arquivosEmMemoria(inicial),
  git: gitEmMemoria({}),
  relogio: relogioFixo(),
  identity: identidadeFixa('pessoa@exemplo.com'),
  harness: '0.0.0',
  tipoDeAtor: 'human' as const,
});

describe('nota da spec (AC-1, AC-2)', () => {
  it('AC-1 spec completa tem 100 e é reproduzível', () => {
    const a = pontuarSpec(BOA);
    expect(a.score).toBe(100);
    expect(pontuarSpec(BOA)).toEqual(a);
    expect(a.criterios).toEqual(['AC-1', 'AC-2']);
  });

  it('AC-1 spec vaga tem nota baixa e perguntas por lacuna', () => {
    const n = pontuarSpec(RUIM);
    expect(n.score).toBeLessThan(40);
    expect(n.perguntas.join('\n')).toMatch(/Falta a seção "Fora de escopo"/);
    expect(n.perguntas.join('\n')).toMatch(/não tem identificador/);
  });

  it('AC-2 a palavra comum "todo" não conta como pendência, mas TODO sim', () => {
    expect(pontuarSpec(BOA.replace('Permitir', 'Permitir todo')).score).toBe(100);
    expect(pontuarSpec(BOA.replace('Permitir', 'TODO')).score).toBeLessThan(90);
  });

  it('AC-2 critério sem teste citado perde pontos de testabilidade', () => {
    const n = pontuarSpec(BOA.replace('- AC-2 coberto por test/report.test.ts (recusa sem itens).\n', ''));
    expect(n.dimensoes.find((d) => d.id === 'testabilidade')?.pontos).toBe(10);
    expect(n.perguntas.join('\n')).toMatch(/Que teste prova AC-2/);
  });

  it('AC-2 pergunta em aberto sem resposta baixa a nota', () => {
    const n = pontuarSpec(`${BOA.replace('Nenhuma.', '- Qual separador usar?')}`);
    expect(n.dimensoes.find((d) => d.id === 'pendencias')?.pontos).toBe(0);
  });
});

describe('clarificação por modo (AC-3)', () => {
  it('AC-3 o mínimo padrão é 85 em todos os modos e esgotadas as rodadas escala ao humano', () => {
    expect(clarificar(BOA, 'complex', SPEC_PADRAO, 1).veredicto).toBe('satisfatoria');
    expect(clarificar(RUIM, 'light', SPEC_PADRAO, 1).veredicto).toBe('perguntar');
    expect(clarificar(RUIM, 'light', SPEC_PADRAO, 3).veredicto).toBe('escalar');
    expect(SPEC_PADRAO.minScore).toEqual({ light: 85, medium: 85, complex: 85 });
  });

  it('AC-3 o mínimo é configurável em .harness/workflow.json e campo errado é recusado', () => {
    const ok = validarConfiguracaoDoWorkflow(JSON.stringify({ spec: { minScore: { light: 50 }, maxRounds: 2 } }));
    expect(ok.ok && ok.valor.spec?.minScore).toEqual({ light: 50, medium: 85, complex: 85 });
    expect(validarConfiguracaoDoWorkflow(JSON.stringify({ spec: { minScore: { light: 150 } } })).ok).toBe(false);
    expect(validarConfiguracaoDoWorkflow(JSON.stringify({ spec: { x: 1 } })).ok).toBe(false);
  });

  it('AC-3 o comando clarify devolve perguntas abaixo do mínimo e passa acima dele', async () => {
    const ruim = await clarificarSpec(ctx({ 'specs/f/spec.md': RUIM }), 'f');
    expect(ruim.code).toBe(1);
    expect(ruim.erros.join('\n')).toMatch(/faça estas perguntas à pessoa/);
    const boa = await clarificarSpec(ctx({ 'specs/f/spec.md': BOA }), 'f');
    expect(boa.code).toBe(0);
    expect(boa.output.join('\n')).toMatch(/nota 100\/100/);
    const sem = await clarificarSpec(ctx(), 'f');
    expect(sem.erros.join('\n')).toMatch(/Passo a passo/);
  });
});

describe('G1 exige spec satisfatória (AC-4)', () => {
  const passos = async (c: ReturnType<typeof ctx>) => {
    for (const e of ['E1', 'E2', 'G0'] as const) {
      await registrarEtapa(c, { item: 'f', step: e, result: e === 'G0' ? 'verified' : 'executed', agent: 'a' });
    }
  };

  it('AC-4 G1 é recusado com a spec abaixo do mínimo e aceito com ela satisfatória', async () => {
    const c = ctx({ 'specs/f/spec.md': RUIM });
    await passos(c);
    const recusado = await registrarEtapa(c, { item: 'f', step: 'G1', result: 'verified', agent: 'eduardo' });
    expect(recusado.code).toBe(1);
    expect(recusado.erros.join('\n')).toMatch(/G1 recusado: a spec/);
    await c.arquivos.gravar('specs/f/spec.md', BOA);
    const aceito = await registrarEtapa(c, { item: 'f', step: 'G1', result: 'verified', agent: 'eduardo' });
    expect(aceito.code).toBe(0);
  });

  it('AC-4 sem spec versionada o G1 segue como antes, salvo spec.required', async () => {
    const c = ctx();
    await passos(c);
    expect((await registrarEtapa(c, { item: 'f', step: 'G1', result: 'verified', agent: 'eduardo' })).code).toBe(0);
    const d = ctx({ '.harness/workflow.json': JSON.stringify({ spec: { required: true } }) });
    await passos(d);
    const r = await registrarEtapa(d, { item: 'f', step: 'G1', result: 'verified', agent: 'eduardo' });
    expect(r.erros.join('\n')).toMatch(/G1 exige a spec versionada/);
  });
});

describe('rastreabilidade (AC-5)', () => {
  const plano = '## Plano\nAC-1 e AC-2 viram o módulo de exportação.';
  const tarefas = '- T1 (AC-1): gravar o CSV\n- T2 (AC-2): recusar sem itens';

  it('AC-5 aponta critério sem plano, tarefa ou teste e referência a critério inexistente', () => {
    const r = rastrear(BOA, 'AC-1 apenas. AC-9 sobra.', 'T1 AC-1', ['it("AC-1 grava")']);
    expect(r.semPlano).toEqual(['AC-2']);
    expect(r.semTarefa).toEqual(['AC-2']);
    expect(r.semTeste).toEqual(['AC-2']);
    expect(r.desconhecidos).toEqual(['AC-9']);
  });

  it('AC-5 o comando trace lê spec, plano, tarefas e testes do projeto', async () => {
    const base = {
      'specs/f/spec.md': BOA,
      'specs/f/plan.md': plano,
      'specs/f/tasks.md': tarefas,
    };
    const falta = await rastrearSpec(ctx({ ...base, 'test/r.test.ts': "// item f\nit('AC-1 grava', () => {})" }), 'f');
    expect(falta.code).toBe(1);
    expect(falta.erros.join('\n')).toMatch(/sem teste.*AC-2/);
    const tudo = await rastrearSpec(
      ctx({ ...base, 'test/r.test.ts': "// item f\nit('AC-1 grava', () => {}); it('AC-2 recusa', () => {})" }),
      'f',
    );
    expect(tudo.code).toBe(0);
    const semArquivos = await rastrearSpec(ctx({ 'specs/f/spec.md': BOA }), 'f');
    expect(semArquivos.erros.join('\n')).toMatch(/faltam arquivos da spec/);
  });

  it('AC-5 teste que só cita AC-n de outro item não conta (sprint 27)', async () => {
    const base = { 'specs/exportar/spec.md': BOA, 'specs/exportar/plan.md': plano, 'specs/exportar/tasks.md': tarefas };
    const outro = "// item sprint-26-sdd\nit('AC-1 x', () => {}); it('AC-2 y', () => {})";
    const r = await rastrearSpec(ctx({ ...base, 'test/outro.test.ts': outro }), 'exportar');
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toMatch(/sem teste do item.*AC-1, AC-2/);
    const porNome = await rastrearSpec(ctx({ ...base, 'test/exportar.test.ts': outro }), 'exportar');
    expect(porNome.code).toBe(0);
    const parecido = await rastrearSpec(ctx({ ...base, 'test/z.test.ts': outro + '\n// exportar-csv' }), 'exportar');
    expect(parecido.code).toBe(1);
  });

  describe('calibragem da rubrica com pedidos vagos (sprint 27, AC-2)', () => {
    const casos = {
      vago1: `# Spec
## Objetivo
Melhorar o sistema de login para ficar melhor para os usuarios.
## Critérios de aceite
- AC-1: o login deve funcionar bem e ser bom para o usuario
- AC-2: a tela deve ficar bonita e moderna para todos
## Fora de escopo
Coisas que nao sao importantes agora para o time.
## Testes previstos
- AC-1 e AC-2 testados manualmente pelo time depois.
## Riscos
Pode dar problema se nao for bem feito pelo time.
## Em aberto
Nenhuma.
`,
      vago2: `# Spec
## Objetivo
Fazer o app ser mais seguro e organizado para a equipe toda.
## Critérios de aceite
- AC-1: o sistema precisa ser seguro contra ataques de todo tipo
- AC-2: o codigo precisa ficar limpo e bem organizado sempre
- AC-3: os usuarios precisam gostar muito da nova versao do app
## Fora de escopo
Qualquer coisa que o time achar fora do que foi pedido antes.
## Testes previstos
- AC-1, AC-2, AC-3 validados em revisao pelo time.
## Riscos
Escopo grande demais para o prazo disponivel hoje.
## Em aberto
- Quais ataques? Ainda nao sei dizer.
`,
      incompleta: `# Spec
## Objetivo
Adicionar exportacao de relatorios para os usuarios do sistema.
## Critérios de aceite
- AC-1: exporta relatorios em varios formatos para o usuario escolher
## Em aberto
- Quais formatos? Qual limite de linhas? Quem pode exportar?
`,
    } as const;

    it('AC-2 pedido vago ou incompleto fica abaixo do mínimo de todos os modos', () => {
      for (const texto of Object.values(casos)) {
        const nota = pontuarSpec(texto);
        expect(nota.score).toBeLessThan(SPEC_PADRAO.minScore.light);
        expect(nota.perguntas.length).toBeGreaterThanOrEqual(5);
      }
    });

    it('AC-2 número do próprio AC-n não conta como prova do critério', () => {
      const nota = pontuarSpec(casos.vago1);
      expect(nota.dimensoes.find((d) => d.id === 'criterios')?.pontos).toBe(0);
    });

    it('AC-2 teste "validado em revisão" sem arquivo ou comando não cobre o critério', () => {
      const nota = pontuarSpec(casos.vago2);
      expect(nota.dimensoes.find((d) => d.id === 'testabilidade')?.pontos).toBe(0);
    });

    it('AC-2 a spec boa continua acima do mínimo do modo complex', () => {
      expect(pontuarSpec(BOA).score).toBeGreaterThanOrEqual(SPEC_PADRAO.minScore.complex);
    });
  });
});
