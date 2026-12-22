// Afrouxamento do workflow.json (ADR-0050): campos que a revisão de segurança da Sprint 32 apontou.
import { describe, expect, it } from 'vitest';
import { afrouxamentosDoWorkflow } from '../../../src/core/workflow/afrouxamento.js';
import { WORKFLOW_PADRAO } from '../../../src/core/workflow/motor.js';

describe('afrouxamento da nota minima da spec (ADR-0056)', () => {
  const spec = (light: number, medium: number, complex: number) => ({
    minScore: { light, medium, complex },
    maxRounds: 3,
    required: false,
  });

  it('base sem spec (padrao 85) e head com 60/75/85 explicito acusa light e medium', () => {
    expect(afrouxamentosDoWorkflow(WORKFLOW_PADRAO, { ...WORKFLOW_PADRAO, spec: spec(60, 75, 85) })).toEqual([
      'spec.minScore.light caiu de 85 para 60',
      'spec.minScore.medium caiu de 85 para 75',
    ]);
  });

  it('base com 60/75/85 explicito e head sem spec (padrao 85) endurece e nao acusa', () => {
    expect(afrouxamentosDoWorkflow({ ...WORKFLOW_PADRAO, spec: spec(60, 75, 85) }, WORKFLOW_PADRAO)).toEqual([]);
  });
});

describe('afrouxamento de modelos e de item parado', () => {
  it('modelo mais fraco numa etapa afrouxa; mais forte não', () => {
    expect(afrouxamentosDoWorkflow(WORKFLOW_PADRAO, { ...WORKFLOW_PADRAO, models: { E4: 'light' } })).toEqual([
      'models.E4 caiu de strong para light',
    ]);
    expect(afrouxamentosDoWorkflow(WORKFLOW_PADRAO, { ...WORKFLOW_PADRAO, models: { E5: 'strong' } })).toEqual([]);
  });

  it('stalledMinutes maior afrouxa; menor endurece', () => {
    expect(afrouxamentosDoWorkflow(WORKFLOW_PADRAO, { ...WORKFLOW_PADRAO, stalledMinutes: 600 })).toEqual([
      'stalledMinutes subiu de 120 para 600',
    ]);
    expect(afrouxamentosDoWorkflow(WORKFLOW_PADRAO, { ...WORKFLOW_PADRAO, stalledMinutes: 30 })).toEqual([]);
  });
});
