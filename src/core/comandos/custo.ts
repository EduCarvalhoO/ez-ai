// Comando `custo` (ADR-0030): tokens e custo por agente, lidos só do log de auditoria local. Sem rede, sem gravação.
import { lerAuditoria } from '../auditoria/registro.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { formatarUsd, resumirConsumoPorAgente } from '../telemetria/consumo.js';
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import type { Contexto, ResultadoDoComando } from './base.js';

/** Pasta onde o hook de fim de sessão grava o consumo de cada sessão (ADR-0052). */
export const PASTA_DO_CONSUMO_DAS_SESSOES = '.harness/usage/sessions';
const CAMPOS = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const;

/** Soma o consumo medido por sessão (fora do log: não entra no custo por agente, que só confia no log). */
export async function consumoDasSessoes(ctx: Contexto): Promise<string | undefined> {
  const arquivos = (await ctx.arquivos.listar(PASTA_DO_CONSUMO_DAS_SESSOES).catch(() => [] as string[]))
    .filter((c) => c.endsWith('.json'))
    .slice(0, 5000);
  if (arquivos.length === 0) return undefined;
  const soma = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  let sessoes = 0;
  for (const c of arquivos) {
    const lido = lerJsonSeguro(await ctx.arquivos.read(c).catch(() => ''), { bytes: 4096, profundidade: 3 });
    if (!lido.ok || typeof lido.valor !== 'object' || lido.valor === null) continue;
    const v = lido.valor as Record<string, unknown>;
    sessoes++;
    for (const k of CAMPOS) {
      const n = v[k];
      if (typeof n === 'number' && Number.isSafeInteger(n) && n > 0) soma[k] += n;
    }
  }
  if (sessoes === 0) return undefined;
  return `sessões medidas pelo hook de fim de sessão: ${sessoes}, entrada ${soma.inputTokens}, saída ${soma.outputTokens}, cache lido ${soma.cacheReadTokens}, cache gravado ${soma.cacheWriteTokens} (fora do log de auditoria; não entra no total por agente)`;
}

export async function relatarCusto(ctx: Contexto): Promise<ResultadoDoComando> {
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return { code: 1, output: [], erros: [escaparInvisiveis(lido.mensagem)] };
  const agentes = resumirConsumoPorAgente(lido.eventos);
  const sessoes = await consumoDasSessoes(ctx);
  if (agentes.length === 0)
    return {
      code: 0,
      output: ['nenhuma etapa de agente registrada na auditoria.', ...(sessoes ? [sessoes] : [])],
      erros: [],
    };
  const saida = agentes.map((a) => {
    if (a.etapasComMedida === 0)
      return `${escaparInvisiveis(a.agent)}: ${a.etapas} etapa(s), consumo e custo indisponíveis (nenhuma etapa trouxe medida).`;
    const base = `${escaparInvisiveis(a.agent)}: ${a.etapas} etapa(s), entrada ${a.inputTokens}, saída ${a.outputTokens}, cache lido ${a.cacheReadTokens}, cache gravado ${a.cacheWriteTokens}, custo ${formatarUsd(a.costMicroUsd)}`;
    const avisos = [
      a.etapasSemMedida > 0 ? `${a.etapasSemMedida} etapa(s) sem medida` : '',
      a.etapasEstimadas > 0 ? `${a.etapasEstimadas} estimada(s)` : '',
    ].filter(Boolean);
    return avisos.length > 0 ? `${base} (${avisos.join('; ')})` : base;
  });
  const total = agentes.reduce((s, a) => s + a.costMicroUsd, 0);
  const semNenhuma = agentes.every((a) => a.etapasComMedida === 0);
  return {
    code: 0,
    output: [
      ...saida,
      ...(agentes.some((a) => a.etapasComMedida === 0)
        ? [
            'Para medir: gere o arquivo com `ezproof usage <transcript.jsonl>` e passe-o em `ezproof workflow step ... --usage <arquivo.json>`.',
          ]
        : []),
      `total: ${semNenhuma ? 'indisponível' : formatarUsd(total)}`,
      ...(sessoes ? [sessoes] : []),
    ],
    erros: [],
  };
}
