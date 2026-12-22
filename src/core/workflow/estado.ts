// Arquivo de estado (Sprint 23, passo 6): visão legível do log de auditoria, para qualquer agente ou pessoa retomar
// o trabalho lendo um arquivo curto. É derivada: o log continua sendo a fonte da verdade e o arquivo é regenerado.
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { type ConfiguracaoDoWorkflow, type EstadoDoWorkflow, estadoDoItem } from './motor.js';

export const CAMINHO_DO_ESTADO_JSON = '.harness/state/state.json';
export const CAMINHO_DO_ESTADO_MD = '.harness/state/STATE.md';

export interface ItemDoEstado {
  readonly item: string;
  readonly status: EstadoDoWorkflow['situacao'];
  readonly nextSteps: readonly string[];
  readonly breaker: string | null;
  readonly lastEventAt: string | null;
  readonly activeMinutes: number;
  readonly tokens: number;
  readonly ignored: readonly string[];
}

export interface EstadoDoProjeto {
  readonly stateVersion: 0;
  readonly generatedAt: string;
  readonly items: readonly ItemDoEstado[];
}

export function montarEstado(
  eventos: readonly EventoDeAuditoria[],
  cfg: ConfiguracaoDoWorkflow,
  agora: string,
): EstadoDoProjeto {
  const itens: string[] = [];
  for (const e of eventos) {
    const item = e.type === 'step' ? (e.data as { item?: unknown }).item : undefined;
    if (typeof item === 'string' && !itens.includes(item)) itens.push(item);
  }
  return {
    stateVersion: 0,
    generatedAt: agora,
    items: itens.map((item) => {
      const e = estadoDoItem(eventos, item, cfg);
      return {
        item,
        status: e.situacao,
        nextSteps: e.permitidas,
        breaker: e.motivoDaEscala ?? null,
        lastEventAt: e.janela.ultimoEm ?? null,
        activeMinutes: Math.round(e.janela.minutosAtivos),
        tokens: e.janela.tokens,
        ignored: e.ignorados,
      };
    }),
  };
}

export function estadoEmMarkdown(e: EstadoDoProjeto): string {
  const linhas = [
    '# Estado do trabalho',
    '',
    `> Gerado em ${e.generatedAt} a partir do log de auditoria (fonte da verdade). Não edite: é regenerado a cada etapa.`,
    '',
  ];
  if (e.items.length === 0) linhas.push('Nenhum item registrado.');
  for (const i of e.items) {
    linhas.push(
      `## ${escaparInvisiveis(i.item)}: ${i.status}`,
      `- Próximas etapas aceitas: ${i.nextSteps.join(' ou ') || 'nenhuma'}`,
      `- Último evento: ${i.lastEventAt ?? 'nenhum'}; ${i.tokens} tokens e ${i.activeMinutes} min ativos desde a última decisão humana`,
      ...(i.breaker ? [`- Disjuntor aberto: ${escaparInvisiveis(i.breaker)}; só uma pessoa destrava`] : []),
      ...(i.ignored.length > 0 ? [`- Ignoradas (não contam como aprovadas): ${i.ignored.join(', ')}`] : []),
      `- Para continuar: ezproof workflow status ${escaparInvisiveis(i.item)}`,
      '',
    );
  }
  return `${linhas.join('\n')}\n`;
}
