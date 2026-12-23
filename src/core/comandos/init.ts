// `init`: cria `.harness/config.json` mínimo e o `.gitignore` do log de auditoria. Com `--dry-run` só mostra o que faria.

import { PASTA_DA_AUDITORIA } from '../auditoria/registro.js';
import { validarConfiguracao } from '../configuracao/configuracao.js';
import type { Ambiente } from '../manifesto/manifesto.js';
import { AMBIENTES, AMBIENTES_PADRAO } from '../manifesto/schema.js';
import { CAMINHO_DA_CONFIGURACAO, type Contexto, formatarErros, type ResultadoDoComando } from './base.js';

export interface OpcoesDeInit {
  readonly environments?: readonly string[];
  readonly dryRun: boolean;
}

export async function init(ctx: Contexto, opcoes: OpcoesDeInit): Promise<ResultadoDoComando> {
  const ambientes = opcoes.environments?.length ? opcoes.environments : AMBIENTES_PADRAO;
  const desconhecido = ambientes.find((a) => !(AMBIENTES as readonly string[]).includes(a));
  if (desconhecido) {
    return { code: 1, output: [], erros: [`ambiente "${desconhecido}" desconhecido; use: ${AMBIENTES.join(', ')}.`] };
  }
  if (await ctx.arquivos.existe(CAMINHO_DA_CONFIGURACAO)) {
    return {
      code: 1,
      output: [],
      erros: [
        'O projeto já foi iniciado; o init não sobrescreve a configuração. Rode "ezproof doctor" para conferir ou "ezproof plan" para ver o próximo passo.',
      ],
    };
  }
  const config = {
    configVersion: 0,
    environments: [...new Set(ambientes)] as Ambiente[],
    allowedSources: [],
    packages: {},
    // Projeto novo já nasce gravando a ficha de mudança a cada entrega aprovada (ADR-0069).
    changeRecord: 'auto' as const,
  };
  const texto = `${JSON.stringify(config, null, 2)}\n`;
  const valido = validarConfiguracao(texto);
  if (!valido.ok) return { code: 1, output: [], erros: formatarErros(CAMINHO_DA_CONFIGURACAO, valido.erros) };
  const alvos = ['.harness/ezproof.yaml', `${PASTA_DA_AUDITORIA}/.gitignore`];
  if (opcoes.dryRun) {
    return {
      code: 0,
      output: ['dry-run: nada foi gravado. O init criaria:', ...alvos.map((a) => `  ${a}`)],
      erros: [],
    };
  }
  await ctx.arquivos.gravar(CAMINHO_DA_CONFIGURACAO, texto);
  await ctx.arquivos.gravar(`${PASTA_DA_AUDITORIA}/.gitignore`, '*\n');
  return {
    code: 0,
    output: [
      'Projeto inicializado:',
      ...alvos.map((a) => `  ${a}`),
      'Ficha de mudança automática ligada (changeRecord: auto). Quem for trabalhar neste projeto precisa de um ezproof que conheça essa chave (mais novo que a 0.1.0-beta.2); para desligar, troque para "manual".',
    ],
    erros: [],
  };
}
