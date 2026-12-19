// Comando `usage`: lê um transcript do Claude Code (fora do projeto, por isso fica na camada da CLI e não no núcleo) e
// grava o JSON de consumo medido dentro do projeto. Um só handle: o tamanho e o conteúdo vêm do mesmo arquivo aberto.
import { open } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Contexto, ResultadoDoComando } from '../core/index.js';
import { consumoDoTranscript } from '../core/perfil/consumo-transcript.js';
import { escaparInvisiveis, problemaNoCaminhoDoProjeto } from '../core/seguranca/caminhos.js';

const LIMITE_DO_TRANSCRIPT = 64 * 1024 * 1024;

export async function gravarConsumoDoTranscript(
  ctx: Contexto,
  transcript: string | undefined,
  saida: string | undefined,
  dryRun: boolean,
): Promise<ResultadoDoComando> {
  if (!transcript) return { code: 1, output: [], erros: ['uso: ez-ai usage <transcript.jsonl> [--output <arquivo>]'] };
  const nome =
    basename(transcript)
      .replace(/\.jsonl?$/i, '')
      .replace(/[^a-z0-9._-]/gi, '-')
      .slice(0, 60) || 'sessao';
  const destino = saida ?? `.harness/usage/${nome}.json`;
  const problema = problemaNoCaminhoDoProjeto(destino);
  if (problema) return { code: 1, output: [], erros: [`--output: ${escaparInvisiveis(problema)}`] };
  let texto: string;
  try {
    const arquivo = await open(transcript, 'r');
    try {
      if ((await arquivo.stat()).size > LIMITE_DO_TRANSCRIPT) {
        return { code: 1, output: [], erros: ['transcript passa de 64 MB; recuse ou corte o arquivo.'] };
      }
      texto = await arquivo.readFile('utf8');
    } finally {
      await arquivo.close();
    }
  } catch {
    return { code: 1, output: [], erros: [`não consegui ler "${escaparInvisiveis(transcript)}".`] };
  }
  const consumo = consumoDoTranscript(texto);
  if (consumo.inputTokens + consumo.outputTokens + consumo.cacheReadTokens + consumo.cacheWriteTokens === 0) {
    return {
      code: 1,
      output: [],
      erros: ['nenhum consumo encontrado no transcript (formato do Claude Code esperado).'],
    };
  }
  if (!dryRun) await ctx.arquivos.gravar(destino, `${JSON.stringify(consumo, null, 2)}\n`);
  return {
    code: 0,
    output: [
      dryRun ? 'dry-run: nada foi gravado.' : `consumo gravado em ${destino}`,
      `entrada ${consumo.inputTokens}, saída ${consumo.outputTokens}, cache lido ${consumo.cacheReadTokens}, cache gravado ${consumo.cacheWriteTokens}${consumo.model ? `, modelo ${consumo.model}` : ''}`,
      `use em: ez-ai workflow step <item> <etapa> <resultado> --agent <id> --usage ${destino}`,
    ],
    erros: [],
  };
}
