// `ezproof hook session-start|session-end` (ADR-0052): o que o ambiente chama no início e no fim de cada sessão (hooks do
// pacote workflow-feature). Faz sozinho o que o dev fazia à mão: envia o log ao hub, grava o consumo da sessão,
// atualiza os pacotes oficiais e lembra do que só a pessoa pode fazer (login vencido, envio que falhou). Nunca trava a
// sessão: sai sempre com 0 e só avisa.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute } from 'node:path';
import {
  atualizarOficiais,
  conferirPacotes,
  LIMITE_DA_ENTRADA_DA_GUARDA,
  garantirPacotes,
  type Contexto,
  PASTA_DO_CONSUMO_DAS_SESSOES,
  type ResultadoDoComando,
} from '../core/index.js';
import { pastaDoEzProof } from '../plataforma/index.js';
import { gravarConsumoDoTranscript } from './consumo.js';
import { arquivoDoEstadoDeAtualizacao, type DependenciasDeExtensao, extensaoSeConfigurada } from './empresa.js';

export const EVENTOS_DA_SESSAO = ['session-start', 'session-end'] as const;
const LIMITE_DA_ENTRADA = 64 * 1024;
const ID_DA_SESSAO = /^[A-Za-z0-9._-]{1,64}$/;

export interface DependenciasDaSessao extends DependenciasDeExtensao {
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

/**
 * Lê o stdin da guarda (`hook guard`): a chamada da ferramenta, até 8 MB. Se passar do limite devolve um texto que a
 * guarda recusa (falha fechada); nunca devolve JSON cortado. TTY = pessoa rodando à mão: vazio (a guarda barra).
 */
export function lerStdinDaGuarda(): Promise<string> {
  if (process.stdin.isTTY) return Promise.resolve('');
  return new Promise((resolver) => {
    const pedacos: Buffer[] = [];
    let total = 0;
    let acabou = false;
    const fim = (texto?: string) => {
      if (acabou) return;
      acabou = true;
      resolver(texto ?? Buffer.concat(pedacos).toString('utf8'));
    };
    process.stdin.on('data', (p: Buffer) => {
      total += p.length;
      if (total <= LIMITE_DA_ENTRADA_DA_GUARDA) pedacos.push(p);
    });
    process.stdin.on('end', () =>
      fim(total > LIMITE_DA_ENTRADA_DA_GUARDA ? 'x'.repeat(LIMITE_DA_ENTRADA_DA_GUARDA + 1) : undefined),
    );
    process.stdin.on('error', () => fim(''));
    setTimeout(() => fim(''), 20_000).unref();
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

/** Lembretes do que só a pessoa resolve (login vencendo, envio que falhou): vêm do pacote de empresa, se instalado. */
export async function lembretes(
  ctx: Contexto,
  pastaDoEstado?: string | null,
  deps: DependenciasDeExtensao = {},
): Promise<string[]> {
  const cfg = await extensaoSeConfigurada(ctx, deps);
  return cfg?.carga.ok ? cfg.carga.extensao.lembretes(ctx, pastaDoEstado) : [];
}

const UM_DIA = 24 * 3600 * 1000;

/** Quando foi a última atualização automática deste projeto: arquivo em ~/.ezproof/update/, fora do projeto. */
function controleEmArquivo(raiz: string): {
  ler: () => Promise<string | undefined>;
  gravar: (iso: string) => Promise<void>;
} {
  const caminho = arquivoDoEstadoDeAtualizacao(raiz, pastaDoEzProof());
  return {
    ler: async () => (await readFile(caminho, 'utf8')).trim(),
    gravar: async (iso) => {
      await mkdir(dirname(caminho), { recursive: true, mode: 0o700 });
      await writeFile(caminho, `${iso}\n`, { mode: 0o600 });
    },
  };
}

/**
 * `ezproof hook ensure [--session]` (ADR-0058): antes de cada pedido (Claude Code, `UserPromptSubmit`) confere se os
 * pacotes do lockfile estão baixados. Se faltam, tenta baixar; se não consegue, falha (a CLI sai com 2 e o pedido não
 * roda). Na abertura da sessão (`--session`) só tenta baixar e avisa: nunca impede a sessão de abrir. Fora de um
 * projeto do ezproof não faz nada.
 */
export async function executarHookDePacotes(ctx: Contexto, naSessao: boolean): Promise<ResultadoDoComando> {
  const estado = await conferirPacotes(ctx);
  if (estado.semProjeto || (estado.erros.length === 0 && estado.ausentes.length + estado.divergentes.length === 0)) {
    return { code: 0, output: [], erros: [] };
  }
  const r = await garantirPacotes(ctx, { baixar: true, dryRun: false, force: false, acceptPermissions: false });
  if (r.code === 0) {
    return {
      code: 0,
      output: ['ezproof: pacotes baixados pelo lockfile; as regras e os agentes já estão disponíveis.'],
      erros: [],
    };
  }
  const aviso = [
    'ezproof: os pacotes deste projeto não estão baixados e a IA não deve trabalhar sem as regras.',
    ...r.erros,
  ];
  return naSessao ? { code: 0, output: [], erros: aviso } : { code: 1, output: [], erros: aviso };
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
      erros: ['uso: ezproof hook session-start | session-end (chamado pelo hook do ambiente)'],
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
    const cfg = await extensaoSeConfigurada(ctx, deps);
    if (cfg?.carga.ok) {
      const envio = await cfg.carga.extensao.sincronizar(ctx, deps);
      if (!envio.output[0]?.startsWith('audit sync: envio automático desligado')) somar(envio);
      else erros.push(...envio.erros);
    } else if (cfg?.aviso) {
      // Só incomoda quem configurou o envio: o núcleo grátis não carrega o pacote nem fala dele.
      erros.push(cfg.aviso);
    }
    if (evento === 'session-start') output.push(...(await lembretes(ctx, deps.pastaDoEstado, deps)));
  } catch (e: unknown) {
    erros.push(`aviso: hook ${evento}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { code: 0, output, erros };
}
