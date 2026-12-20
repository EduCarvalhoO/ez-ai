// `ez-ai hook session-start|session-end` (ADR-0052): o que o ambiente chama no início e no fim de cada sessão (hooks do
// pacote workflow-feature). Faz sozinho o que o dev fazia à mão: envia o log ao hub, grava o consumo da sessão,
// atualiza os pacotes oficiais e lembra do que só a pessoa pode fazer (login vencido, envio que falhou). Nunca trava a
// sessão: sai sempre com 0 e só avisa.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import {
  atualizarOficiais,
  type Contexto,
  carregarDestinoDoHub,
  PASTA_DO_CONSUMO_DAS_SESSOES,
  type ResultadoDoComando,
} from '../core/index.js';
import { lerToken, pastaDosTokens } from '../plataforma/index.js';
import { gravarConsumoDoTranscript } from './consumo.js';
import { arquivoDoEstado, type DependenciasDaEmpresa, lerEstadoDoEnvio, sincronizar } from './empresa.js';

export const EVENTOS_DA_SESSAO = ['session-start', 'session-end'] as const;
const LIMITE_DA_ENTRADA = 64 * 1024;
const ID_DA_SESSAO = /^[A-Za-z0-9._-]{1,64}$/;

export interface DependenciasDaSessao extends DependenciasDaEmpresa {
  /** Entrada do hook (JSON do ambiente); injetável para teste. */
  readonly lerEntrada?: () => Promise<string>;
  /** Atualização automática dos oficiais; injetável para teste. */
  readonly atualizarOficiais?: (ctx: Contexto) => Promise<ResultadoDoComando>;
  /** Uma vez por dia, no máximo; injetável para teste (`null` = sempre). */
  readonly ultimaAtualizacao?: {
    ler: () => Promise<string | undefined>;
    gravar: (iso: string) => Promise<void>;
  } | null;
}

/** Lê o stdin do hook, se houver (TTY = pessoa rodando à mão: nada a ler). No máximo 64 KB. */
export function lerStdinDoHook(): Promise<string> {
  if (process.stdin.isTTY) return Promise.resolve('');
  return new Promise((resolver) => {
    const pedacos: Buffer[] = [];
    let total = 0;
    const fim = () => resolver(Buffer.concat(pedacos).toString('utf8'));
    process.stdin.on('data', (p: Buffer) => {
      total += p.length;
      if (total <= LIMITE_DA_ENTRADA) pedacos.push(p);
    });
    process.stdin.on('end', fim);
    process.stdin.on('error', fim);
    setTimeout(fim, 2000).unref();
  });
}

function lerEntradaDoHook(texto: string): { sessao?: string; transcript?: string } {
  if (texto.length === 0 || texto.length > LIMITE_DA_ENTRADA) return {};
  try {
    const v = JSON.parse(texto) as { session_id?: unknown; transcript_path?: unknown };
    return {
      ...(typeof v.session_id === 'string' && ID_DA_SESSAO.test(v.session_id) ? { sessao: v.session_id } : {}),
      ...(typeof v.transcript_path === 'string' && isAbsolute(v.transcript_path) && v.transcript_path.length < 1024
        ? { transcript: v.transcript_path }
        : {}),
    };
  } catch {
    return {};
  }
}

/** Lembretes do que só a pessoa resolve: login corporativo vencendo e último envio automático que falhou. */
export async function lembretes(ctx: Contexto, pastaDoEstado?: string | null): Promise<string[]> {
  const saida: string[] = [];
  const cfg = await carregarDestinoDoHub(ctx.arquivos).catch(() => undefined);
  if (cfg?.ok && cfg.valor?.oidc && cfg.valor.destination.kind === 'server' && !process.env.EZ_AI_HUB_TOKEN) {
    const t = await lerToken(cfg.valor.oidc.issuer, cfg.valor.oidc.clientId).catch(() => undefined);
    const vence = t ? Date.parse(t.identidade.expiresAt) : Number.NaN;
    const agora = ctx.relogio.agora().getTime();
    if (!t || !(vence > agora)) saida.push('lembrete: faça "ez-ai login" (o login do hub não existe ou venceu).');
    else if (vence - agora < 24 * 3600 * 1000)
      saida.push(`lembrete: o login do hub vence em ${t.identidade.expiresAt}; rode "ez-ai login" antes.`);
  }
  if (pastaDoEstado !== null) {
    const estado = lerEstadoDoEnvio(ctx.arquivos.raiz, pastaDoEstado ?? pastaDosTokens());
    if (estado && !estado.ok)
      saida.push(
        `lembrete: o último envio automático ao hub falhou (${estado.at}: ${estado.error ?? 'sem detalhe'}); ele tenta de novo sozinho, mas confira.`,
      );
  }
  return saida;
}

const UM_DIA = 24 * 3600 * 1000;

/** Quando foi a última atualização automática deste projeto: arquivo em ~/.ez-ai/update/, fora do projeto. */
function controleEmArquivo(raiz: string): {
  ler: () => Promise<string | undefined>;
  gravar: (iso: string) => Promise<void>;
} {
  const caminho = arquivoDoEstado(raiz, pastaDosTokens(), 'update');
  return {
    ler: async () => (await readFile(caminho, 'utf8')).trim(),
    gravar: async (iso) => {
      await mkdir(dirname(caminho), { recursive: true, mode: 0o700 });
      await writeFile(caminho, `${iso}\n`, { mode: 0o600 });
    },
  };
}

export async function executarHookDeSessao(
  evento: string | undefined,
  ctx: Contexto,
  deps: DependenciasDaSessao,
): Promise<ResultadoDoComando> {
  if (evento !== 'session-start' && evento !== 'session-end') {
    return {
      code: 1,
      output: [],
      erros: ['uso: ez-ai hook session-start | session-end (chamado pelo hook do ambiente)'],
    };
  }
  const output: string[] = [];
  const erros: string[] = [];
  const somar = (r: ResultadoDoComando) => {
    output.push(...r.output);
    erros.push(...r.erros);
  };
  try {
    if (evento === 'session-end') {
      const entrada = lerEntradaDoHook(await (deps.lerEntrada ?? lerStdinDoHook)());
      if (entrada.transcript) {
        const nome = entrada.sessao ?? 'sessao';
        const r = await gravarConsumoDoTranscript(
          ctx,
          entrada.transcript,
          `${PASTA_DO_CONSUMO_DAS_SESSOES}/${nome}.json`,
          false,
        );
        if (r.code === 0) output.push(r.output[0] ?? '');
      }
    } else {
      const controle =
        deps.ultimaAtualizacao === undefined ? controleEmArquivo(ctx.arquivos.raiz) : deps.ultimaAtualizacao;
      const ultima = controle ? await controle.ler().catch(() => undefined) : undefined;
      const agora = ctx.relogio.agora();
      // Data ilegível ou no futuro conta como vencida (senão nunca mais atualizaria).
      if (
        controle === null ||
        !ultima ||
        !(agora.getTime() - Date.parse(ultima) <= UM_DIA && Date.parse(ultima) <= agora.getTime())
      ) {
        const r = await (deps.atualizarOficiais ?? atualizarOficiais)(ctx);
        somar(r);
        // Só marca o dia se deu certo: com a rede fora (ou bloqueio a resolver), tenta e avisa de novo na próxima sessão.
        if (r.code === 0 && r.erros.length === 0) await controle?.gravar(agora.toISOString()).catch(() => undefined);
      }
    }
    const envio = await sincronizar(ctx, deps);
    if (!envio.output[0]?.startsWith('audit sync: envio automático desligado')) somar(envio);
    else erros.push(...envio.erros);
    if (evento === 'session-start') output.push(...(await lembretes(ctx, deps.pastaDoEstado)));
  } catch (e: unknown) {
    erros.push(`aviso: hook ${evento}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { code: 0, output, erros };
}
