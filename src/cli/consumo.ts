// Comando `usage`: lê um transcript do Claude Code (fora do projeto, por isso fica na camada da CLI e não no núcleo) e
// grava o JSON de consumo medido dentro do projeto. Um só handle: o tamanho e o conteúdo vêm do mesmo arquivo aberto.
import { createReadStream, fstat } from 'node:fs';
import { basename } from 'node:path';
import type { Contexto, ResultadoDoComando } from '../core/index.js';
import { consumoDoTranscript } from '../core/perfil/consumo-transcript.js';
import { escaparInvisiveis, problemaNoCaminhoDoProjeto } from '../core/seguranca/caminhos.js';

const LIMITE_DO_TRANSCRIPT = 64 * 1024 * 1024;
/** Destino fixo: o comando nunca grava em arquivo de enforcement, log, pacote nem hook (modelo de ameaças T2, T4). */
const DESTINO_PERMITIDO = /^\.harness\/usage\/(?:sessions\/)?[A-Za-z0-9._-]{1,64}\.json$/;

/** Um só descritor: confere que é arquivo comum e lê no máximo LIMITE + 1 bytes, mesmo que o arquivo cresça. */
function lerTranscript(caminho: string): Promise<{ texto: string } | { erro: string }> {
  return new Promise((resolver) => {
    const falha = (erro: string) => resolver({ erro });
    const fluxo = createReadStream(caminho, {
      flags: 'r',
      start: 0,
      end: LIMITE_DO_TRANSCRIPT,
    });
    const pedacos: Buffer[] = [];
    let total = 0;
    fluxo.on('open', (fd) => {
      fstat(fd, (e, info) => {
        if (e || !info.isFile()) {
          fluxo.destroy();
          falha('o transcript precisa ser um arquivo comum.');
        }
      });
    });
    fluxo.on('data', (p) => {
      const b = typeof p === 'string' ? Buffer.from(p) : p;
      total += b.length;
      pedacos.push(b);
    });
    fluxo.on('error', () => falha(`não consegui ler "${escaparInvisiveis(caminho)}".`));
    fluxo.on('end', () => {
      if (total > LIMITE_DO_TRANSCRIPT) return falha('transcript passa de 64 MB; recuse ou corte o arquivo.');
      resolver({ texto: Buffer.concat(pedacos, total).toString('utf8') });
    });
  });
}

export async function gravarConsumoDoTranscript(
  ctx: Contexto,
  transcript: string | undefined,
  saida: string | undefined,
  dryRun: boolean,
): Promise<ResultadoDoComando> {
  if (!transcript)
    return { code: 1, output: [], erros: ['uso: ezproof usage <transcript.jsonl> [--output <arquivo>]'] };
  const nome =
    basename(transcript)
      .replace(/\.jsonl?$/i, '')
      .replace(/[^a-z0-9._-]/gi, '-')
      .slice(0, 60) || 'sessao';
  const destino = saida ?? `.harness/usage/${nome}.json`;
  const problema = problemaNoCaminhoDoProjeto(destino);
  if (problema) return { code: 1, output: [], erros: [`--output: ${escaparInvisiveis(problema)}`] };
  if (!DESTINO_PERMITIDO.test(destino)) {
    return {
      code: 1,
      output: [],
      erros: ['--output: só vale .harness/usage/<nome>.json (nome com letras, números, ponto, hífen e sublinhado).'],
    };
  }
  const lido = await lerTranscript(transcript);
  if ('erro' in lido) return { code: 1, output: [], erros: [lido.erro] };
  const texto = lido.texto;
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
      `use em: ezproof workflow step <item> <etapa> <resultado> --agent <id> --usage ${destino}`,
    ],
    erros: [],
  };
}
