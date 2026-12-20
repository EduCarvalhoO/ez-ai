// Afrouxamento do `.harness/workflow.json` (ADR-0050; pendência do ADR-0048). O job de servidor compara a base com a
// head pelo SIGNIFICADO, não pelo texto: endurecer (ligar etapa, baixar limite, subir nota mínima) passa sem review;
// afrouxar exige review de aprovador e o motivo vai dito, campo a campo. Núcleo puro.
import { CLASSE_DE_MODELO_PADRAO, CLASSES_DE_MODELO, type ConfiguracaoDoWorkflow } from './motor.js';
import { PROTECAO_PADRAO } from './protecao.js';
import { SPEC_PADRAO } from './spec.js';

const MODOS = ['light', 'medium', 'complex'] as const;
/** Padrão de `stalledMinutes` (o mesmo de `workflow resume`). */
const MINUTOS_PARADO_PADRAO = 120;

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
  // Modelo mais fraco numa etapa (ex.: revisor E4 de strong para light) e item parado avisado mais tarde.
  const classe = (c: ConfiguracaoDoWorkflow, etapa: string) =>
    CLASSES_DE_MODELO.indexOf(
      (c.models as Record<string, (typeof CLASSES_DE_MODELO)[number]> | undefined)?.[etapa] ??
        (CLASSE_DE_MODELO_PADRAO as Record<string, (typeof CLASSES_DE_MODELO)[number]>)[etapa] ??
        'standard',
    );
  const etapas = new Set([
    ...Object.keys(CLASSE_DE_MODELO_PADRAO),
    ...Object.keys(base.models ?? {}),
    ...Object.keys(head.models ?? {}),
  ]);
  for (const etapa of etapas) {
    const b = classe(base, etapa);
    const h = classe(head, etapa);
    if (h < b) m.push(`models.${etapa} caiu de ${CLASSES_DE_MODELO[b]} para ${CLASSES_DE_MODELO[h]}`);
  }
  const parado = (c: ConfiguracaoDoWorkflow) => c.stalledMinutes ?? MINUTOS_PARADO_PADRAO;
  if (parado(head) > parado(base)) m.push(`stalledMinutes subiu de ${parado(base)} para ${parado(head)}`);
  if (base.approval?.requireKey === true && head.approval?.requireKey !== true)
    m.push('approval.requireKey desligado (G1/G3 voltam a aceitar aprovação sem chave externa)');
  return m;
}
