// Aprovação de G1 e G3 por clique na IDE (ADR-0045): o servidor MCP pede a confirmação direta à pessoa por
// "elicitation" (o cliente mostra o diálogo ao usuário; o modelo de IA não vê nem responde). Sem cliente que
// suporte, nada é gravado e a CLI continua sendo o caminho. O texto do diálogo é montado só com dados do log.

import { lerAuditoria } from '../auditoria/registro.js';
import { estadoDoItem } from '../workflow/motor.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import type { Contexto, ResultadoDoComando } from './base.js';
import { carregarConfiguracaoDoWorkflow, registrarEtapa } from './workflow.js';

/** Pedido que o servidor envia ao cliente (`elicitation/create`, MCP 2025-06-18). */
export interface PedidoDeElicitation {
  readonly message: string;
  readonly requestedSchema: object;
}
export interface RespostaDeElicitation {
  readonly action?: unknown;
  readonly content?: unknown;
}
/** Estado da conexão MCP: o que o cliente declarou e como perguntar à pessoa. */
export interface SessaoMcp {
  /** O cliente declarou `capabilities.elicitation` no `initialize`. */
  readonly elicitation: boolean;
  readonly perguntar?: ((p: PedidoDeElicitation) => Promise<RespostaDeElicitation>) | undefined;
}

export const ETAPAS_DE_APROVACAO: readonly string[] = ['G1', 'G3'];
const IDENTIFICADOR = /^[a-z0-9][a-z0-9._/-]{0,63}$/;
const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

// Sem o comando exato (A2, ADR-0048): este texto volta ao agente, que não deve receber a receita para aprovar sozinho.
const PASSO_NA_CLI = (item: string, step: string) => [
  `Peça à pessoa responsável que aprove ${step} de "${item}" no terminal dela (o ezproof pede que ela digite o nome do item para confirmar).`,
];

const SIGNIFICADO: Record<string, string> = {
  G1: 'aprovar o PLANO da ficha (libera a implementação)',
  G3: 'aprovar a ENTREGA final (libera o encerramento)',
};

export async function aprovarPorClique(
  ctxOriginal: Contexto,
  item: string,
  step: string,
  sessao: SessaoMcp | undefined,
): Promise<ResultadoDoComando> {
  if (!ETAPAS_DE_APROVACAO.includes(step)) return falha('só G1 e G3 são aprovados por clique.');
  if (!IDENTIFICADOR.test(item)) return falha('"item" inválido: use letras minúsculas, números, ponto, barra, hífen.');
  if (sessao?.elicitation !== true || sessao.perguntar === undefined) {
    return falha(
      'este cliente MCP não suporta pedir confirmação à pessoa (elicitation); nada foi gravado.',
      ...PASSO_NA_CLI(item, step),
    );
  }
  const cfg = await carregarConfiguracaoDoWorkflow(ctxOriginal);
  if (!cfg.ok) return falha(...cfg.erros);
  const lido = await lerAuditoria(ctxOriginal.arquivos);
  if (!lido.ok) return falha(escaparInvisiveis(lido.mensagem));
  const estado = estadoDoItem(lido.eventos, item, cfg.cfg);
  if (estado.situacao !== 'em-andamento' || !estado.permitidas.includes(step as never)) {
    return falha(
      `${item}: ${step} não é a próxima etapa (agora cabe: ${estado.permitidas.join(' ou ') || 'nenhuma'}; situação ${estado.situacao}).`,
    );
  }
  if (cfg.cfg.outputs?.[step as 'G1' | 'G3']) {
    return falha(`${step} exige documento ou evidência neste projeto; registre pela CLI com --document/--evidence.`);
  }
  const cabeca = lido.eventos.at(-1)?.hash ?? null;
  let resposta: RespostaDeElicitation;
  try {
    resposta = await sessao.perguntar({
      message: [
        `Aprovar ${step} do item "${item}"?`,
        `Isto é ${SIGNIFICADO[step]}.`,
        `Último evento do log: ${cabeca?.slice(0, 12) ?? 'nenhum'}.`,
        `Modo: ${estado.modo}. Rodadas humanas: ${estado.round}. Ajustes do G1: ${estado.ajustesDoG1}.`,
        'Fica gravado no log de auditoria como aprovação de pessoa. Recuse se não foi você quem pediu.',
      ].join('\n'),
      requestedSchema: {
        type: 'object',
        properties: { approve: { type: 'boolean', title: `Sim, aprovo ${step}`, default: false } },
        required: ['approve'],
      },
    });
  } catch (e: unknown) {
    return falha(
      `a confirmação não foi concluída (${escaparInvisiveis(e instanceof Error ? e.message : String(e))}); nada foi gravado.`,
    );
  }
  const c = resposta.content;
  const aprovou =
    resposta.action === 'accept' &&
    typeof c === 'object' &&
    c !== null &&
    (c as Record<string, unknown>).approve === true;
  if (!aprovou)
    return falha(
      `${step} não foi aprovado pela pessoa (ação: ${escaparInvisiveis(String(resposta.action))}); nada foi gravado.`,
    );
  // O estado pode ter mudado enquanto a pessoa decidia: a aprovação vale só para o estado que ela viu.
  const depois = await lerAuditoria(ctxOriginal.arquivos);
  if (!depois.ok || (depois.eventos.at(-1)?.hash ?? null) !== cabeca) {
    return falha('o log mudou enquanto você decidia; nada foi gravado. Peça a aprovação de novo.');
  }
  return registrarEtapa(
    { ...ctxOriginal, tipoDeAtor: 'human' },
    { item, step, result: 'verified', agent: 'human', canal: 'mcp-elicitation' },
  );
}
