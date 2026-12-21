// Arquivos alterados pelo git local e o flag --domain do clarify (ADR-0055, AC-2 e AC-3). Item de spec: sprint-37-sdd.
import { describe, expect, it } from 'vitest';
import { clarificarSpec } from '../../../src/core/index.js';
import { criarArquivosAlterados, type ExecutorLocal } from '../../../src/plataforma/diff-local.js';
import { lerArgumentos } from '../../../src/cli/args.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const executor = (existentes: readonly string[]): { exec: ExecutorLocal; chamadas: string[][] } => {
  const chamadas: string[][] = [];
  const exec: ExecutorLocal = async (args) => {
    chamadas.push([...args]);
    if (args[0] === 'rev-parse') {
      if (existentes.some((e) => args[3] === `${e}^{commit}`)) return 'abc\n';
      throw new Error('desconhecida');
    }
    if (args[0] === 'diff' && args.includes('origin/develop...HEAD')) return 'src/a.ts\0docs/b.md\0';
    if (args[0] === 'diff') return 'src/a.ts\0test/c.test.ts\0';
    return 'novo.ts\0';
  };
  return { exec, chamadas };
};

describe('AC-2 arquivos alterados pelo git', () => {
  it('AC-2 une commits da base, mudanças locais e arquivos novos, sem repetir e em ordem', async () => {
    const { exec } = executor(['origin/develop']);
    const r = await criarArquivosAlterados('/p', exec)();
    expect(r).toEqual(['docs/b.md', 'novo.ts', 'src/a.ts', 'test/c.test.ts']);
  });

  it('AC-2 sem base informada tenta origin/develop, develop, origin/main e main, nessa ordem', async () => {
    const { exec, chamadas } = executor(['main']);
    await criarArquivosAlterados('/p', exec)();
    const tentadas = chamadas.filter((c) => c[0] === 'rev-parse').map((c) => c[3]);
    expect(tentadas).toEqual(['origin/develop^{commit}', 'develop^{commit}', 'origin/main^{commit}', 'main^{commit}']);
  });

  it('AC-2 recusa base com opção do git, com .. ou inexistente, sem rodar diff', async () => {
    const { exec, chamadas } = executor(['origin/develop']);
    const f = criarArquivosAlterados('/p', exec);
    await expect(f('--output=/tmp/x')).rejects.toThrow(/recusada/);
    await expect(f('a..b')).rejects.toThrow(/recusada/);
    await expect(f('nao-existe')).rejects.toThrow(/não existe/);
    expect(chamadas.some((c) => c[0] === 'diff')).toBe(false);
  });

  it('AC-2 sem nenhuma base conhecida orienta usar --base ou --changed', async () => {
    const { exec } = executor([]);
    await expect(criarArquivosAlterados('/p', exec)()).rejects.toThrow(/--changed/);
  });

  it('AC-2 a CLI lê --base, --changed e --domain só no comando workflow', () => {
    const a = lerArgumentos(['workflow', 'analyze', 'x', '--base', 'develop', '--changed', 'a.ts,b.ts']);
    expect(typeof a === 'object' && a.base).toBe('develop');
    expect(typeof a === 'object' && a.changed).toEqual(['a.ts', 'b.ts']);
    expect(typeof lerArgumentos(['list', '--changed', 'a'])).toBe('string');
    expect(typeof lerArgumentos(['list', '--domain'])).toBe('string');
  });
});

describe('AC-3 clarify --domain', () => {
  const c = (spec: string) => ({
    arquivos: arquivosEmMemoria({ 'specs/f/spec.md': spec }),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa('pessoa@exemplo.com'),
    harness: '0.0.0',
    tipoDeAtor: 'human' as const,
  });
  const SPEC = '# Spec\n## Objetivo\nExportar relatório por e-mail.\n';

  it('AC-3 sem --domain a saída não traz perguntas de domínio; com --domain traz, e o código de saída é o mesmo', async () => {
    const sem = await clarificarSpec(c(SPEC), 'f', 1);
    const com = await clarificarSpec(c(SPEC), 'f', 1, true);
    expect(sem.output.join('\n')).not.toMatch(/perguntas de domínio/);
    expect(com.output.join('\n')).toMatch(/perguntas de domínio \(opcionais, não mudam a nota/);
    expect(com.output.join('\n')).toMatch(/D1\./);
    expect(com.code).toBe(sem.code);
    expect(com.output.find((l) => l.startsWith('spec '))).toBe(sem.output.find((l) => l.startsWith('spec ')));
  });
});
