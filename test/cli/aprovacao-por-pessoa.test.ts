import { describe, expect, it } from 'vitest';
import { type Dependencias, main } from '../../src/cli/main.js';
import type { Contexto } from '../../src/core/index.js';
import { comArquivosYaml } from '../../src/core/configuracao/yaml-virtual.js';
import { LICENCA_LIBERADA } from '../helpers/licenca.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';

// Aprovação de permissão e de item de aprovação própria é de pessoa (ADR-0060).
function ctx(): Contexto {
  return {
    arquivos: comArquivosYaml(arquivosEmMemoria({})),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  };
}

async function rodar(args: string[], extra: Partial<Dependencias>) {
  const out: string[] = [];
  const err: string[] = [];
  const c = await main(
    args,
    { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
    {
      criarContexto: async () => ctx(),
      relogio: relogioFixo(),
      pastaDoEstado: null,
      ultimaAtualizacao: null,
      licenca: LICENCA_LIBERADA,
      ...extra,
    },
  );
  return { c, err: err.join('') };
}

describe('aprovação de pacote só por pessoa', () => {
  const ID = 'comp/sessao-fim/configureEnvironment/.claude%2Fsettings.json';

  it('sem terminal real (agente, pipe, CI) --approve e --accept-permissions são recusados', async () => {
    for (const args of [
      ['apply', '--approve', ID],
      ['update', '--accept-permissions'],
      ['install', '--accept-permissions'],
      ['setup', '--accept-permissions'],
    ]) {
      const r = await rodar(args, { perguntarNoTerminal: null });
      expect(r.c, args.join(' ')).toBe(1);
      expect(r.err).toContain('decisão de pessoa');
      expect(r.err).toContain('Nada foi gravado');
    }
  });

  it('com terminal, resposta diferente da frase não aprova; a frase certa passa pelo portão', async () => {
    const perguntas: string[] = [];
    const errada = await rodar(['apply', '--approve', ID], {
      perguntarNoTerminal: async (p) => {
        perguntas.push(p);
        return 'sim';
      },
    });
    expect(errada.c).toBe(1);
    expect(errada.err).toContain('aprovação não confirmada');
    expect(perguntas[0]).toContain(ID);
    expect(perguntas[0]).toContain('aprovar 1');
    const vazia = await rodar(['apply', '--approve', ID], { perguntarNoTerminal: async () => undefined });
    expect(vazia.err).toContain('aprovação não confirmada');
    const certa = await rodar(['apply', '--approve', ID], { perguntarNoTerminal: async () => 'aprovar 1' });
    expect(certa.err).not.toContain('aprovação não confirmada');
    expect(certa.err).not.toContain('decisão de pessoa');
  });

  it('sem as flags, e com --dry-run, não pergunta nada (clone do colega, CI)', async () => {
    const pergunta = async (): Promise<string | undefined> => {
      throw new Error('não devia perguntar');
    };
    for (const args of [['install'], ['ensure'], ['apply', '--approve', ID, '--dry-run']]) {
      const r = await rodar(args, { perguntarNoTerminal: pergunta });
      expect(r.err, args.join(' ')).not.toContain('não devia perguntar');
    }
  });
});
