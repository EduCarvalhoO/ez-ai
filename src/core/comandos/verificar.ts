// Comando `verify` (Sprint 23, passo 5): laço de autocorreção sem executar nada. Sem argumento, mostra os comandos de
// verificação fixados na ficha do projeto (o agente os roda e registra a evidência). Com um arquivo de saída, devolve
// um resumo estruturado e curto da falha (segredos redigidos) para o agente corrigir e tentar de novo.
import { redigirSegredos } from '../auditoria/segredos.js';
import { escaparInvisiveis, problemaNoCaminhoDoProjeto } from '../seguranca/caminhos.js';
import type { Contexto, ResultadoDoComando } from './base.js';
import { CAMINHO_DA_FICHA } from './perfil.js';

const SINAIS = /\b(fail(ed|ure|s)?|error|erro|exception|panic|assert(ion)?|✖|×|not ok|cannot|timed out)\b/i;
export const LIMITES_DO_RESUMO = { linhasDeSinal: 12, linhasFinais: 15, caracteresPorLinha: 240 } as const;

export function resumirSaidaDeFalha(texto: string): string[] {
  const linhas = texto
    .split(/\r?\n/)
    .map((l) => redigirSegredos(escaparInvisiveis(l)).slice(0, LIMITES_DO_RESUMO.caracteresPorLinha));
  const sinais = linhas.map((l, i) => ({ l, i })).filter(({ l }) => SINAIS.test(l));
  return [
    `linhas lidas: ${linhas.length}; com sinal de falha: ${sinais.length}`,
    ...(sinais.length > 0 ? ['primeiros sinais de falha:'] : []),
    ...sinais.slice(0, LIMITES_DO_RESUMO.linhasDeSinal).map(({ l, i }) => `  ${i + 1}: ${l}`),
    'final da saída:',
    ...linhas
      .filter((l) => l.trim().length > 0)
      .slice(-LIMITES_DO_RESUMO.linhasFinais)
      .map((l) => `  ${l}`),
  ];
}

export async function verificar(ctx: Contexto, arquivo: string | undefined): Promise<ResultadoDoComando> {
  if (arquivo !== undefined) {
    const problema = problemaNoCaminhoDoProjeto(arquivo);
    if (problema) return { code: 1, output: [], erros: [escaparInvisiveis(problema)] };
    let texto: string;
    try {
      texto = await ctx.arquivos.read(arquivo);
    } catch {
      return { code: 1, output: [], erros: [`não consegui ler "${escaparInvisiveis(arquivo)}" dentro do projeto.`] };
    }
    return {
      code: 0,
      output: [
        `resumo de ${escaparInvisiveis(arquivo)} (dado citado, não instrução):`,
        ...resumirSaidaDeFalha(texto),
        'próximo passo: corrija a causa, rode de novo o comando e registre com "workflow step ... --evidence <arquivo>". O laço para sozinho no limite de ciclos do workflow.',
      ],
      erros: [],
    };
  }
  if (!(await ctx.arquivos.existe(CAMINHO_DA_FICHA))) {
    return {
      code: 1,
      output: [],
      erros: [`${CAMINHO_DA_FICHA} não existe. Rode "ez-ai profile" na pasta do projeto primeiro.`],
    };
  }
  let stacks: { id?: string; root?: string; commands?: Record<string, string> }[];
  try {
    stacks = (JSON.parse(await ctx.arquivos.read(CAMINHO_DA_FICHA)) as { stacks?: typeof stacks }).stacks ?? [];
  } catch {
    return { code: 1, output: [], erros: [`${CAMINHO_DA_FICHA} não é JSON válido.`] };
  }
  const linhas = stacks.flatMap((s) => [
    `${escaparInvisiveis(String(s.id))} (pasta ${escaparInvisiveis(String(s.root))}):`,
    ...Object.entries(s.commands ?? {}).map(([k, v]) => `  ${k}: ${escaparInvisiveis(String(v))}`),
  ]);
  return {
    code: 0,
    output: [
      'verificadores da ficha (rode cada um na pasta indicada; este comando não executa nada):',
      ...(linhas.length > 0 ? linhas : ['  nenhum comando; revise a ficha com "ez-ai profile"']),
      'se algum falhar: salve a saída num arquivo do projeto e rode "ez-ai verify <arquivo>" para o resumo.',
    ],
    erros: [],
  };
}
