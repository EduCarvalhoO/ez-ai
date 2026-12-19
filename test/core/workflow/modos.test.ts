import { describe, expect, it } from 'vitest';
import {
  lerAuditoria,
  registrarEtapa,
  statusDoWorkflow,
  sugerirModo,
  sugerirModoDoWorkflow,
} from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

function ctx() {
  return {
    arquivos: arquivosEmMemoria({}),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa('pessoa@exemplo.com'),
    harness: '0.0.0',
    tipoDeAtor: 'agent' as const,
  };
}
const passo = (c: ReturnType<typeof ctx>, e: string, r: string, extra: Record<string, string> = {}) =>
  registrarEtapa(c, { item: 'feat-x', step: e, result: r, agent: 'implementador', ...extra });

describe('sugestão de modo', () => {
  it('pedido pequeno e local vira light', () => {
    const s = sugerirModo('corrigir erro de digitação no README');
    expect(s.mode).toBe('light');
    expect(s.reasons.length).toBeGreaterThan(0);
  });
  it('área sensível força complex, mesmo com pedido curto', () => {
    expect(sugerirModo('ajustar a policy de permissão').mode).toBe('complex');
  });
  it('alcance amplo e lista de itens sobem para medium ou complex', () => {
    expect(sugerirModo('refatorar os módulos:\n- a\n- b').mode).toBe('medium');
    expect(sugerirModo('refatorar todos os módulos:\n- a\n- b\n- c\n- d').mode).toBe('complex');
  });
  it('o comando explica as três opções e deixa a decisão com a pessoa', () => {
    const r = sugerirModoDoWorkflow('corrigir typo');
    const t = r.output.join('\n');
    expect(r.code).toBe(0);
    expect(t).toMatch(/modo sugerido: light/);
    expect(t).toMatch(/a decisão é sua/);
    expect(t).toMatch(/--mode/);
    expect(sugerirModoDoWorkflow('  ').code).toBe(1);
  });
});

describe('modo do item', () => {
  it('sem --mode vale o complexo, com a E0 aceita', async () => {
    const c = ctx();
    const r = await passo(c, 'E1', 'requested');
    expect(r.output.join('\n')).toMatch(/modo complex/);
  });
  it('light pula E0, E2 e E5: E1 → G1 e, no fim, G3 direto depois da E4', async () => {
    const c = ctx();
    const r = await passo(c, 'E1', 'executed', { mode: 'light', suggestedMode: 'medium' });
    expect(r.code).toBe(0);
    expect(r.output.join('\n')).toMatch(/modo light/);
    expect(r.output.join('\n')).toMatch(/próximas etapas aceitas: G1/);
    for (const [e, res] of [
      ['G1', 'verified'],
      ['E3', 'executed'],
      ['G2', 'verified'],
      ['E4', 'verified'],
    ]) {
      expect((await passo(c, e as string, res as string)).code).toBe(0);
    }
    expect((await statusDoWorkflow(c, 'feat-x')).output.join('\n')).toMatch(/próximas etapas aceitas: G3/);
    const lido = await lerAuditoria(c.arquivos);
    const d = lido.ok ? (lido.eventos[0]?.data as { mode?: string; suggestedMode?: string }) : {};
    expect(d).toMatchObject({ mode: 'light', suggestedMode: 'medium' });
  });
  it('medium mantém a E5; o primeiro evento já pode ser E1', async () => {
    const c = ctx();
    await passo(c, 'E1', 'executed', { mode: 'medium' });
    for (const [e, res] of [
      ['G1', 'verified'],
      ['E3', 'executed'],
      ['G2', 'verified'],
      ['E4', 'verified'],
    ]) {
      await passo(c, e as string, res as string);
    }
    expect((await statusDoWorkflow(c, 'feat-x')).output.join('\n')).toMatch(/próximas etapas aceitas: E5/);
  });
  it('light recusa E0 (fora do modo)', async () => {
    const c = ctx();
    expect((await passo(c, 'E0', 'executed', { mode: 'light' })).code).toBe(1);
  });
  it('o modo só vale no primeiro evento e valor inválido é recusado', async () => {
    const c = ctx();
    expect((await passo(c, 'E1', 'executed', { mode: 'rapido' })).code).toBe(1);
    await passo(c, 'E1', 'executed', { mode: 'light' });
    const r = await passo(c, 'G1', 'verified', { mode: 'complex' });
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toMatch(/primeiro evento/);
  });
});
