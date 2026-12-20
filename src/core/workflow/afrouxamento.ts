// Afrouxamento do `.harness/workflow.json` (ADR-0050; pendência do ADR-0048). O job de servidor compara a base com a
// head pelo SIGNIFICADO, não pelo texto: endurecer (ligar etapa, baixar limite, subir nota mínima) passa sem review;
// afrouxar exige review de aprovador e o motivo vai dito, campo a campo. Núcleo puro.
import type { ConfiguracaoDoWorkflow } from './motor.js';
import { PROTECAO_PADRAO } from './protecao.js';
import { SPEC_PADRAO } from './spec.js';

const MODOS = ['light', 'medium', 'complex'] as const;

/** Motivos de afrouxamento da head em relação à base; vazio = igual ou mais rígido. */
export function afrouxamentosDoWorkflow(base: ConfiguracaoDoWorkflow, head: ConfiguracaoDoWorkflow): string[] {
  const m: string[] = [];
  for (const etapa of head.disabledSteps) {
    if (!base.disabledSteps.includes(etapa)) m.push(`etapa ${etapa} desligada`);
  }
  for (const tipo of ['documentation', 'code'] as const) {
    if (head.cycleLimit[tipo] > base.cycleLimit[tipo]) {
      m.push(`cycleLimit.${tipo} subiu de ${base.cycleLimit[tipo]} para ${head.cycleLimit[tipo]} (escala mais tarde)`);
    }
  }
  for (const campo of ['tokensPerItem', 'minutesPerItem'] as const) {
    const b = base.budget?.[campo];
    const h = head.budget?.[campo];
    if (b !== undefined && (h === undefined || h > b))
      m.push(`budget.${campo} ${h === undefined ? 'removido' : `subiu de ${b} para ${h}`}`);
  }
  const pb = base.protection ?? PROTECAO_PADRAO;
  const ph = head.protection ?? PROTECAO_PADRAO;
  for (const campo of ['passosPorItem', 'passosPorEtapa', 'repeticoesSeguidas'] as const) {
    if (ph[campo] > pb[campo]) m.push(`protection.${campo} subiu de ${pb[campo]} para ${ph[campo]}`);
  }
  for (const [etapa, saida] of Object.entries(base.outputs ?? {})) {
    const agora = head.outputs?.[etapa as keyof NonNullable<ConfiguracaoDoWorkflow['outputs']>];
    for (const campo of ['document', 'evidence'] as const) {
      if (saida?.[campo] === true && agora?.[campo] !== true) m.push(`outputs.${etapa}.${campo} deixou de ser exigido`);
    }
  }
  const sb = base.spec ?? SPEC_PADRAO;
  const sh = head.spec ?? SPEC_PADRAO;
  for (const modo of MODOS) {
    if (sh.minScore[modo] < sb.minScore[modo]) {
      m.push(`spec.minScore.${modo} caiu de ${sb.minScore[modo]} para ${sh.minScore[modo]}`);
    }
  }
  if (sh.maxRounds > sb.maxRounds) m.push(`spec.maxRounds subiu de ${sb.maxRounds} para ${sh.maxRounds}`);
  if (sb.required && !sh.required) m.push('spec.required deixou de ser obrigatório');
  return m;
}
