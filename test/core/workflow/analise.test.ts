// `workflow analyze` e perguntas de domínio (ADR-0055, AC-2 e AC-3). Item de spec: sprint-37-sdd.
import { describe, expect, it } from 'vitest';
import { analisarItem } from '../../../src/core/index.js';
import { analisarCoerencia, type EntradaDaAnalise } from '../../../src/core/workflow/analise.js';
import { perguntasDeDominio } from '../../../src/core/workflow/dominio.js';
import { clarificar, pontuarSpec, SPEC_PADRAO } from '../../../src/core/workflow/spec.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const SPEC = `# Spec
## Objetivo
Exportar o relatório em CSV.
## Critérios de aceite
- AC-1: \`ezproof report --csv\` grava \`relatorio.csv\` com cabeçalho.
- AC-2: sem itens, o comando recusa com código 1.
## Fora de escopo
Mexer em \`src/legado/\` ou exportar em outros formatos.
## Testes previstos
- AC-1 e AC-2 em test/report.test.ts.
## Riscos
Arquivo grande.
`;
const PLANO = `# Plano
- AC-1: gerar o CSV em \`src/relatorio/csv.ts\`.
- AC-2: recusar vazio em \`src/relatorio/csv.ts\`.
`;
const TAREFAS = `# Tarefas
- [x] AC-1: escrever \`src/relatorio/csv.ts\`
- [x] AC-2: teste em \`test/report.test.ts\`
`;
const TESTE = { caminho: 'test/report.test.ts', texto: "it('AC-1 grava', () => {}); it('AC-2 recusa', () => {});" };

const base = (o: Partial<EntradaDaAnalise> = {}): EntradaDaAnalise => ({
  spec: SPEC,
  plano: PLANO,
  tarefas: TAREFAS,
  alterados: ['src/relatorio/csv.ts', 'test/report.test.ts'],
  testes: [TESTE],
  principios: [],
  ...o,
});
const regras = (o: Partial<EntradaDaAnalise>, sev?: 'erro' | 'aviso') =>
  analisarCoerencia(base(o))
    .achados.filter((a) => sev === undefined || a.severidade === sev)
    .map((a) => `${a.severidade}:${a.rule}`);

describe('AC-2 workflow analyze (spec, plano e tarefas contra o diff)', () => {
  it('AC-2 spec, plano, tarefas e diff coerentes não geram achado', () => {
    expect(analisarCoerencia(base()).achados).toEqual([]);
  });

  it('AC-2 plano promete arquivo que não mudou: erro (e o aviso quando só parte dele mudou)', () => {
    expect(regras({ alterados: ['test/report.test.ts'] }, 'erro')).toContain('erro:plano-fora-do-diff');
    const parcial = regras({ plano: `${PLANO}- AC-1: também \`src/relatorio/cabecalho.ts\`.\n` }, 'aviso');
    expect(parcial).toContain('aviso:plano-fora-do-diff');
  });

  it('AC-2 arquivo de código alterado fora do plano vira aviso; teste e documento não', () => {
    expect(regras({ alterados: ['src/relatorio/csv.ts', 'test/report.test.ts', 'src/outro.ts'] })).toContain(
      'aviso:arquivo-fora-do-plano',
    );
    expect(
      regras({ alterados: ['src/relatorio/csv.ts', 'test/report.test.ts', 'docs/x.md', 'test/z.test.ts'] }),
    ).toEqual([]);
  });

  it('AC-2 arquivo declarado fora de escopo e tocado é erro, inclusive pela pasta', () => {
    const r = analisarCoerencia(
      base({ alterados: ['src/relatorio/csv.ts', 'test/report.test.ts', 'src/legado/a.ts'] }),
    );
    expect(r.achados.find((a) => a.rule === 'fora-de-escopo')?.mensagem).toMatch(/src\/legado\/a\.ts/);
  });

  it('AC-2 critério com código mudado e nenhum teste que o cite é erro; teste fora do diff é só aviso', () => {
    expect(regras({ testes: [{ caminho: 'test/report.test.ts', texto: "it('AC-1 grava')" }] }, 'erro')).toContain(
      'erro:criterio-sem-teste',
    );
    expect(regras({ alterados: ['src/relatorio/csv.ts'] })).toContain('aviso:teste-fora-do-diff');
  });

  it('AC-2 tarefa marcada como feita sem o arquivo mudar é erro; tarefa aberta com arquivo mudado é aviso', () => {
    expect(regras({ tarefas: `${TAREFAS}- [x] AC-1: ajustar \`src/relatorio/nunca.ts\`\n` }, 'erro')).toContain(
      'erro:tarefa-sem-mudanca',
    );
    expect(regras({ tarefas: TAREFAS.replace('[x] AC-1', '[ ] AC-1') })).toContain('aviso:tarefa-aberta');
  });

  it('AC-2 critério citado no plano que não existe na spec é erro; critério sem caminho é aviso', () => {
    expect(regras({ plano: `${PLANO}- AC-9: algo em \`src/x.ts\`\n` }, 'erro')).toContain('erro:criterio-desconhecido');
    expect(
      regras({ plano: '# Plano\n- AC-1 e AC-2 sem dizer onde\n', tarefas: '# T\n- [ ] AC-1\n- [ ] AC-2\n' }),
    ).toContain('aviso:criterio-sem-arquivo');
  });

  it('AC-2 princípio citado e inexistente é erro; citado e definido passa', () => {
    expect(regras({ plano: `${PLANO}Respeita P-9.\n`, principios: ['P-1'] }, 'erro')).toContain(
      'erro:principio-desconhecido',
    );
    expect(regras({ plano: `${PLANO}Respeita P-1.\n`, principios: ['P-1'] })).toEqual([]);
  });

  it('AC-2 ignora dist, node_modules e coverage e aceita separador do Windows', () => {
    expect(
      regras({ alterados: ['src\\relatorio\\csv.ts', 'test\\report.test.ts', 'dist/x.js', 'coverage/y.json'] }),
    ).toEqual([]);
  });

  it('AC-2 o comando lê os arquivos do item, usa o diff informado e sai com 1 só com erro', async () => {
    const c = {
      arquivos: arquivosEmMemoria({
        'specs/sprint-37-sdd/spec.md': SPEC,
        'specs/sprint-37-sdd/plan.md': PLANO,
        'specs/sprint-37-sdd/tasks.md': TAREFAS,
        'specs/principios.md': '- P-1: regra com mais de vinte caracteres, conferível.\n',
        'test/report.test.ts': `// item sprint-37-sdd\n${TESTE.texto}`,
      }),
      git: gitEmMemoria({}),
      relogio: relogioFixo(),
      identity: identidadeFixa('pessoa@exemplo.com'),
      harness: '0.0.0',
      tipoDeAtor: 'human' as const,
    };
    const ok = await analisarItem(c, 'sprint-37-sdd', ['src/relatorio/csv.ts', 'test/report.test.ts']);
    expect(ok.code).toBe(0);
    expect(ok.output.join('\n')).toMatch(/OK: spec, plano, tarefas e código estão coerentes/);
    expect(ok.output.join('\n')).toMatch(/P-1: regra com mais de vinte/);
    const ruim = await analisarItem(c, 'sprint-37-sdd', ['test/report.test.ts']);
    expect(ruim.code).toBe(1);
    expect(ruim.erros.join('\n')).toMatch(/\[plano-fora-do-diff\]/);
    const semArquivos = await analisarItem(c, 'outro', []);
    expect(semArquivos.erros.join('\n')).toMatch(/faltam arquivos da spec/);
    expect((await analisarItem(c, '../x', [])).erros.join()).toMatch(/item inválido/);
  });
});

describe('AC-3 perguntas de domínio (opcionais, fora da nota)', () => {
  it('AC-3 spec que fala de pagamento, arquivo e e-mail recebe perguntas desses assuntos', () => {
    const d = perguntasDeDominio(`${SPEC}\nO usuário paga por Pix, baixa o arquivo CSV e recebe um e-mail de aviso.\n`);
    expect(d.assuntos).toEqual(expect.arrayContaining(['permissao', 'dinheiro', 'arquivo', 'notificacao']));
    expect(d.perguntas.join('\n')).toMatch(/arredondamento/);
    expect(d.perguntas.length).toBeLessThanOrEqual(12);
  });

  it('AC-3 spec sem seção de regras de negócio ganha a pergunta sobre exceções; com a seção, não', () => {
    expect(perguntasDeDominio(SPEC).perguntas[0]).toMatch(/regras de negócio ou casos de borda/);
    const com = perguntasDeDominio(`${SPEC}\n## Casos de borda\nLista vazia e arquivo sem permissão.\n`);
    expect(com.perguntas.join('\n')).not.toMatch(/regras de negócio ou casos de borda/);
  });

  it('AC-3 as perguntas são determinísticas e não mudam a nota nem o veredito', () => {
    expect(perguntasDeDominio(SPEC)).toEqual(perguntasDeDominio(SPEC));
    const antes = clarificar(SPEC, 'medium', SPEC_PADRAO, 1);
    perguntasDeDominio(SPEC);
    expect(clarificar(SPEC, 'medium', SPEC_PADRAO, 1)).toEqual(antes);
    expect(pontuarSpec(SPEC).score).toBe(antes.nota.score);
  });

  it('AC-3 spec sem nenhum assunto reconhecido só devolve a pergunta estrutural', () => {
    const d = perguntasDeDominio('# Spec\n## Objetivo\nTrocar a cor do botão.\n');
    expect(d.assuntos).toEqual([]);
    expect(d.perguntas).toHaveLength(1);
  });
});
