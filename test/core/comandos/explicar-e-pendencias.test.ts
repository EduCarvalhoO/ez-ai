import { describe, expect, it } from 'vitest';
import { aguardandoVoce, explicar, registrarEtapa } from '../../../src/core/index.js';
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

describe('explain gates e "Aguardando você"', () => {
  it('explica G1/G3 e as etapas', () => {
    const r = explicar('gates');
    expect(r.code).toBe(0);
    const t = r.output.join('\n');
    for (const s of [
      'E2  Revisão da documentação',
      'E4  Code review',
      'E5  Entrega',
      'G3',
      'ADR-0048',
      'workflow pending',
    ])
      expect(t).toContain(s);
  });

  it('recusa tópico faltando ou desconhecido', () => {
    expect(explicar(undefined).code).toBe(1);
    expect(explicar('x').erros.join('')).toContain('gates');
  });

  it('sem itens, diz que nada espera', async () => {
    const r = await aguardandoVoce(ctx());
    expect(r.code).toBe(0);
    expect(r.output.join('\n')).toContain('nada');
  });

  it('item parado antes do G1 mostra o comando exato; item em E1 não aparece', async () => {
    const c = ctx();
    for (const [e, res] of [
      ['E1', 'executed'],
      ['G0', 'verified'],
    ] as const)
      await registrarEtapa(c, { item: 'f-a', step: e, result: res, agent: 'revisor' });
    await registrarEtapa(c, { item: 'f-b', step: 'E1', result: 'executed', agent: 'arq' });
    const t = (await aguardandoVoce(c)).output.join('\n');
    expect(t).toContain('f-a: aguarda G1');
    expect(t).toContain('ezproof workflow step f-a G1 verified --agent human');
    expect(t).not.toContain('f-b');
  });
});
