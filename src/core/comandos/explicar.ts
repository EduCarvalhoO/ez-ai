// `ezproof explain gates`: glossário das etapas (E0-E5) e dos portões (G0-G3), sem I/O.
import type { ResultadoDoComando } from './base.js';

export const TOPICOS_DO_EXPLAIN = ['gates'] as const;

const GLOSSARIO_DE_GATES = [
  'Etapas (E) são o trabalho; portões (G) são as conferências entre elas.',
  '',
  'E0  Pesquisa (opcional): levanta fatos antes de planejar.',
  'E1  Especificação e plano: o que será feito e como saberemos que ficou certo.',
  'E2  Alternativas (opcional): compara caminhos quando há decisão difícil.',
  'G0  Portão do plano: um revisor confere o plano. Feito por agente.',
  'G1  Aprovação do plano: VOCÊ aprova o plano antes de qualquer implementação. Só pessoa, em terminal real.',
  'E3  Implementação com testes.',
  'G2  Portão da implementação: um revisor confere código e testes. Feito por agente.',
  'E4  Documentação e evidências.',
  'E5  Segurança (opcional): revisão de ameaças em mudança sensível.',
  'G3  Aprovação da entrega: VOCÊ aprova o resultado final. Só pessoa, em terminal real.',
  '',
  'G1 e G3 são sempre decisão sua: agente, script e CI são recusados (ADR-0060).',
  'Aprovar: ezproof workflow step <item> G1 verified --agent <seu-nome>   (G3 igual).',
  'Reprovar: troque verified por failed; o comando diz para onde voltar.',
  'Ver o que espera por você agora: ezproof workflow pending',
];

export function explicar(topico: string | undefined): ResultadoDoComando {
  if (topico === 'gates') return { code: 0, output: GLOSSARIO_DE_GATES, erros: [] };
  return {
    code: 1,
    output: [],
    erros: [
      `ezproof explain: tópico ${topico === undefined ? 'faltando' : 'desconhecido'}. Tópicos: ${TOPICOS_DO_EXPLAIN.join(', ')}. Exemplo: ezproof explain gates`,
    ],
  };
}
