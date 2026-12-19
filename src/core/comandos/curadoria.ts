// Comando `curate` (Sprint 23, passo 7): transforma o log de auditoria em dataset de avaliação. Cada gate vira um caso
// rotulado pelo próprio gate (`approved` se verified, `rejected` se failed). Só metadados entram (item, etapa, agente,
// ciclo, tokens): nenhum texto de conversa, então não há segredo a redigir. Grava em .harness/evals/ (fora do Git).
import { lerAuditoria } from '../auditoria/registro.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import type { Contexto, ResultadoDoComando } from './base.js';
import { CAMINHO_DOS_DATASETS } from './conhecimento.js';

export const CAMINHO_DO_DATASET_DE_TRACES = `${CAMINHO_DOS_DATASETS}/dataset-traces.json`;

interface CasoDeTrace {
  readonly item: string;
  readonly step: string;
  readonly agent: string;
  readonly label: 'approved' | 'rejected';
  readonly cycle: number;
  readonly tokens: number | null;
  readonly at: string;
}

export async function curarTraces(ctx: Contexto, o: { readonly dryRun: boolean }): Promise<ResultadoDoComando> {
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return { code: 1, output: [], erros: [escaparInvisiveis(lido.mensagem)] };
  const casos: CasoDeTrace[] = [];
  for (const e of lido.eventos) {
    if (e.type !== 'step' || (e.result !== 'verified' && e.result !== 'failed')) continue;
    const d = e.data as {
      item?: string;
      step?: string;
      agent?: string;
      cycle?: number;
      end?: string;
      usage?: { inputTokens?: number; outputTokens?: number };
    };
    if (typeof d.item !== 'string' || typeof d.step !== 'string' || typeof d.agent !== 'string') continue;
    const u = d.usage;
    casos.push({
      item: d.item,
      step: d.step,
      agent: d.agent,
      label: e.result === 'verified' ? 'approved' : 'rejected',
      cycle: d.cycle ?? 0,
      tokens:
        u?.inputTokens !== undefined || u?.outputTokens !== undefined
          ? (u.inputTokens ?? 0) + (u.outputTokens ?? 0)
          : null,
      at: d.end ?? '',
    });
  }
  const aprovados = casos.filter((c) => c.label === 'approved').length;
  const resumo = `${casos.length} caso(s): ${aprovados} aprovado(s), ${casos.length - aprovados} recusado(s) pelos gates.`;
  if (casos.length === 0) return { code: 0, output: ['nenhum gate registrado ainda; nada a curar.'], erros: [] };
  if (!o.dryRun) {
    await ctx.arquivos.gravar(
      CAMINHO_DO_DATASET_DE_TRACES,
      `${JSON.stringify({ datasetVersion: 0, cases: casos }, null, 2)}\n`,
    );
  }
  return {
    code: 0,
    output: [o.dryRun ? 'dry-run: nada foi gravado.' : `dataset gravado em ${CAMINHO_DO_DATASET_DE_TRACES}`, resumo],
    erros: [],
  };
}
