// `ezproof explain gates`: glossário das etapas (E0-E5) e dos portões (G0-G3), sem I/O.
import type { ResultadoDoComando } from './base.js';

export const TOPICOS_DO_EXPLAIN = ['gates'] as const;

const GLOSSARIO_DE_GATES = [
  'Etapas (E) são o trabalho; portões (G) são as conferências entre elas.',
  '',
  'E0  Conhecer o projeto (opcional): base de conhecimento do repositório.',
  'E1  Ficha e documentação: critérios de aceite, spec e plano.',
  'E2  Revisão da documentação (opcional): validar-docs e revisor conferem o que a E1 escreveu.',
  'G0  Portão da documentação (opcional): um revisor confere. Feito por agente.',
  'G1  Aprovação do plano: VOCÊ aprova antes de qualquer implementação. Só pessoa.',
  'E3  Execução: código e testes.',
  'G2  Portão da execução: um revisor confere código e testes. Feito por agente.',
  'E4  Code review: o revisor (e o de segurança, se for mudança sensível).',
  'E5  Entrega (opcional): docs, PR e registro de encerramento.',
  'G3  Aprovação da entrega: VOCÊ aprova o resultado final. Só pessoa.',
  '',
  'Modos: no leve ficam de fora E0, E2, E5 e G0; no médio, E0, E2 e G0.',
  'G1 e G3 são decisão sua: pela CLI só em terminal real (agente, script e CI são recusados, ADR-0048); na IDE, pelo clique (ADR-0045).',
  'Aprovar: ezproof workflow step <item> G1 verified --agent human   (G3 igual; com chave externa, acrescente --with-key).',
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
