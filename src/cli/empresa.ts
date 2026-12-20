// Ligação dos recursos para empresas (ADR-0051) na CLI: destino do hub (git, servidor, S3), envio automático depois
// do G3, login OIDC, chaves de aprovador e servidor do hub. Só compõe: as decisões ficam no núcleo.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  aprovarComChave,
  arquivarNoHub,
  CAMINHO_DAS_CHAVES,
  type ConfiguracaoDoDestino,
  type Contexto,
  type ContextoDoHub,
  cadastrarChave,
  carregarDestinoDoHub,
  enviarAoHubComDetalhes,
  type OpcoesDeEtapa,
  type PedirChaveExterna,
  type ResultadoDoComando,
  type SistemaDeArquivos,
  validarChaves,
  validarConfiguracaoDoServidor,
} from '../core/index.js';
import {
  apagarToken,
  cloneForaDoProjeto,
  criarArquivos,
  criarHubNoServidor,
  criarHubS3,
  criarPaginaDeChave,
  type ExecutorDoHub,
  executorDoHub,
  guardarToken,
  iniciarServidorDoHub,
  lerToken,
  limparPacotesIncompletos,
  loginPorDispositivo,
  pastaDosTokens,
  publicarNoHub,
} from '../plataforma/index.js';
import type { Argumentos } from './args.js';
import { type PortaDeLicenca, portaoDeLicencaPadrao } from './licenca.js';

const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

export interface DependenciasDaEmpresa {
  /** Abre o hub de um destino remoto (servidor ou S3); injetável para teste. */
  readonly abrirHubRemoto?: (destino: ConfiguracaoDoDestino, ctx: Contexto) => Promise<SistemaDeArquivos>;
  readonly criarArquivosDe?: (pasta: string) => Promise<SistemaDeArquivos>;
  /** Página local da chave externa; injetável para teste. `null` = sem navegador. */
  readonly pedirChave?: PedirChaveExterna | null;
  readonly avisar?: (linha: string) => void;
  /** Git do clone do hub (push automático, ADR-0052); injetável para teste. */
  readonly gitDoHub?: ExecutorDoHub;
  /** Onde o ez-ai guarda o resultado do último envio automático (padrão: ~/.ez-ai/sync/); injetável para teste. */
  readonly pastaDoEstado?: string | null;
  /** Portão da licença dos recursos pagos (ADR-0053). Ausente = o real (falha fechada); injetável para teste. */
  readonly licenca?: PortaDeLicenca;
}

/** Token para o servidor do hub: EZ_AI_HUB_TOKEN, ou o id_token do `ez-ai login` (ainda válido). */
export async function tokenParaOServidor(cfg: ConfiguracaoDoDestino, env: NodeJS.ProcessEnv): Promise<string> {
  const fixo = env.EZ_AI_HUB_TOKEN;
  if (fixo) return fixo;
  if (cfg.oidc) {
    const guardado = await lerToken(cfg.oidc.issuer, cfg.oidc.clientId);
    if (guardado && Date.parse(guardado.identidade.expiresAt) > Date.now() + 30_000) return guardado.idToken;
    throw new Error('o login expirou ou não foi feito: rode "ez-ai login" (ou defina EZ_AI_HUB_TOKEN)');
  }
  throw new Error('defina EZ_AI_HUB_TOKEN ou configure "oidc" em .harness/audit-hub.json e rode "ez-ai login"');
}

async function abrirHubRemotoReal(cfg: ConfiguracaoDoDestino, ctx: Contexto): Promise<SistemaDeArquivos> {
  const d = cfg.destination;
  if (d.kind === 'git') return criarArquivos(resolve(ctx.arquivos.raiz, d.path));
  if (d.kind === 's3') {
    return criarHubS3({
      bucket: d.bucket,
      region: d.region,
      ...(d.prefix ? { prefix: d.prefix } : {}),
      ...(d.endpoint ? { endpoint: d.endpoint } : {}),
    });
  }
  return criarHubNoServidor({ url: d.url, token: await tokenParaOServidor(cfg, process.env) });
}

/** `audit ship|archive` com `--hub` (clone Git) ou, sem ele, pelo destino de `.harness/audit-hub.json`. */
export async function abrirHubDoRepositorio(
  a: Argumentos,
  ctx: Contexto,
  deps: DependenciasDaEmpresa,
): Promise<HubAberto | { ok: false; erros: string[] }> {
  if (a.hub) {
    if (!a.repo) return { ok: false, erros: ['--hub precisa de --repo <nome>'] };
    const criar = deps.criarArquivosDe ?? ((p: string) => criarArquivos(resolve(p)));
    return { ok: true, hub: await criar(a.hub), repo: a.repo, clone: resolve(a.hub), push: a.push === true };
  }
  const cfg = await carregarDestinoDoHub(ctx.arquivos);
  if (!cfg.ok) return cfg;
  if (cfg.valor === undefined) {
    return {
      ok: false,
      erros: [
        `sem --hub e sem .harness/audit-hub.json: use "ez-ai audit ${a.posicionais[0] ?? 'ship'} --hub <clone-do-hub> --repo <nome>" ou crie .harness/audit-hub.json (guia docs/guias/recursos-para-empresas.md).`,
      ],
    };
  }
  return abrirPeloDestino(cfg.valor, ctx, deps, a.repo, a.push);
}

/** Hub aberto para `ship`/`archive`: `clone` é a pasta do clone Git (só no destino git), `push` liga o push automático. */
export interface HubAberto {
  readonly ok: true;
  readonly hub: SistemaDeArquivos;
  readonly repo: string;
  readonly destino?: ConfiguracaoDoDestino;
  readonly clone?: string;
  readonly push: boolean;
}

async function abrirPeloDestino(
  cfg: ConfiguracaoDoDestino,
  ctx: Contexto,
  deps: DependenciasDaEmpresa,
  repo?: string,
  push?: boolean,
): Promise<HubAberto> {
  const abrir = deps.abrirHubRemoto ?? abrirHubRemotoReal;
  const d = cfg.destination;
  return {
    ok: true,
    hub: await abrir(cfg, ctx),
    repo: repo ?? cfg.repo,
    destino: cfg,
    ...(d.kind === 'git' ? { clone: resolve(ctx.arquivos.raiz, d.path) } : {}),
    push: d.kind === 'git' && (push === true || d.push === true),
  };
}

/**
 * `audit ship` com o que vem depois (ADR-0052): no Git, tira pacote incompleto não commitado, envia, faz commit só da
 * pasta da corrente e push; com `archive: after-ship`, arquiva os meses fechados depois que o destino confirmou.
 */
export async function enviarEPublicar(
  ctx: Contexto,
  h: HubAberto,
  o: { readonly dryRun: boolean; readonly arquivar?: boolean },
  deps: DependenciasDaEmpresa,
): Promise<ResultadoDoComando> {
  if (h.clone && h.push && !o.dryRun) {
    // Clone dentro da pasta de trabalho: o agente escreveria o .git/config dele (programas que o git executa).
    const real = await cloneForaDoProjeto(h.clone, ctx.arquivos.raiz, deps.gitDoHub ?? executorDoHub);
    if (real === undefined) {
      return falha(
        `o clone do hub (${h.clone}) está dentro do projeto; para o push automático, deixe-o ao lado (ex.: "../ez-ai-auditoria").`,
      );
    }
    // Daqui em diante o git roda no caminho real, resolvido uma vez: um link trocado no meio não muda o repositório.
    h = { ...h, clone: real };
    // Dois gatilhos ao mesmo tempo (fim de sessão e etapa) não podem limpar o pacote que o outro está gravando.
    const trava = await travar(ctx, deps);
    if (trava === undefined)
      return { code: 0, output: ['outro envio deste projeto está em andamento; nada feito agora.'], erros: [] };
    try {
      return await enviarEPublicarSemTrava(ctx, h, o, deps);
    } finally {
      await trava();
    }
  }
  return enviarEPublicarSemTrava(ctx, h, o, deps);
}

/** Destino servidor ou S3 apontando para esta máquina (127.x, ::1, localhost). */
function destinoEmLoopback(cfg: ConfiguracaoDoDestino): boolean {
  const d = cfg.destination;
  const url = d.kind === 'server' ? d.url : d.kind === 's3' ? d.endpoint : undefined;
  if (url === undefined) return false;
  try {
    const host = new URL(url).hostname
      .replace(/^\[|\]$/g, '')
      .replace(/\.$/, '')
      .toLowerCase();
    return (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host === '::1' ||
      host === '::' ||
      host.startsWith('::ffff:7f') ||
      host.startsWith('::ffff:127.') ||
      /^127\./.test(host) ||
      host === '0.0.0.0'
    );
  } catch {
    return true;
  }
}

/** Maior que o pior caso do envio (até 9 chamadas git de 120 s): trava mais velha que isso é de um envio que morreu. */
const TRAVA_VENCIDA_MS = 30 * 60 * 1000;

/** Trava exclusiva por projeto em ~/.ez-ai/sync/<id>.lock. */
async function travar(ctx: Contexto, deps: DependenciasDaEmpresa): Promise<(() => Promise<void>) | undefined> {
  if (deps.pastaDoEstado === null) return async () => undefined;
  const pasta = deps.pastaDoEstado ?? pastaDosTokens();
  const caminho = `${arquivoDoEstado(ctx.arquivos.raiz, pasta)}.lock`;
  await mkdir(join(pasta, 'sync'), { recursive: true, mode: 0o700 });
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const fd = await open(caminho, 'wx', 0o600);
      await fd.close();
      return () => rm(caminho, { force: true });
    } catch (e: unknown) {
      // Só "já existe" é outro envio; sem permissão ou disco só leitura é erro de verdade (vai para o estado).
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const info = await stat(caminho).catch(() => undefined);
      if (info && Date.now() - info.mtimeMs > TRAVA_VENCIDA_MS) await rm(caminho, { force: true });
      else return undefined;
    }
  }
  return undefined;
}

/** Só para teste: o envio sem a trava nem a conferência do clone. */
export const enviarEPublicarSemTravaParaTeste = (...a: Parameters<typeof enviarEPublicarSemTrava>) =>
  enviarEPublicarSemTrava(...a);

async function enviarEPublicarSemTrava(
  ctx: Contexto,
  h: HubAberto,
  o: { readonly dryRun: boolean; readonly arquivar?: boolean },
  deps: DependenciasDaEmpresa,
): Promise<ResultadoDoComando> {
  const git = deps.gitDoHub ?? executorDoHub;
  const linhas: string[] = [];
  const erros: string[] = [];
  if (h.clone && h.push && !o.dryRun) {
    const tirados = await limparPacotesIncompletos(h.clone, h.repo, git);
    for (const t of tirados) linhas.push(`pacote incompleto de um envio interrompido (nunca commitado) tirado: ${t}`);
  }
  const envio = await enviarAoHubComDetalhes(ctx, h.hub, { repo: h.repo, dryRun: o.dryRun });
  if (envio.resultado.code !== 0 || o.dryRun) {
    return { ...envio.resultado, output: [...linhas, ...envio.resultado.output] };
  }
  const corrente = envio.enviado?.pastaDaCorrente ?? envio.nadaNovo?.pastaDaCorrente;
  // Servidor e S3 já são o remoto: o envio aceito é a confirmação. No Git, só o push conferido confirma.
  let confirmado = h.destino !== undefined && h.destino.destination.kind !== 'git';
  if (h.clone && h.push && corrente) {
    const faixa = envio.enviado?.faixa ?? 'pendentes';
    const pub = await publicarNoHub(h.clone, corrente, `chore(audit): ${h.repo} ${faixa}`, git);
    linhas.push(envio.enviado?.resumo ?? envio.resultado.output[0] ?? '', ...pub.linhas);
    if (pub.erro) erros.push(pub.erro);
    confirmado = pub.confirmado;
  } else {
    linhas.push(...envio.resultado.output);
  }
  erros.push(...envio.resultado.erros);
  // Arquivar tira dados da máquina: só no `audit ship` que a pessoa roda (nunca num gatilho automático nem pelo
  // agente), e nunca para destino em loopback: o agente edita o audit-hub.json e poderia apontá-lo para um servidor
  // dele que "confirma" qualquer coisa.
  if (o.arquivar && confirmado) {
    if (ctx.tipoDeAtor === 'agent') {
      linhas.push('arquivamento automático: fica para quando você rodar "ez-ai audit ship" no terminal.');
    } else if (h.destino && destinoEmLoopback(h.destino)) {
      linhas.push(
        'arquivamento automático: destino nesta máquina (loopback) não confirma nada; use "ez-ai audit archive".',
      );
    } else {
      const arq = await arquivarNoHub(ctx, h.hub, { repo: h.repo, dryRun: false });
      linhas.push(...arq.output.filter((l) => !l.startsWith('Atenção: se o push')));
      erros.push(...arq.erros);
    }
  }
  return { code: erros.some((e) => !e.startsWith('aviso')) ? 1 : 0, output: linhas, erros };
}

/** Arquivo do último envio automático deste projeto, fora do projeto (nada a versionar, nada que o agente esconda). */
export function arquivoDoEstado(raiz: string, pasta: string, tipo: 'sync' | 'update' = 'sync'): string {
  const id = createHash('sha256').update(resolve(raiz)).digest('hex').slice(0, 16);
  return join(pasta, tipo, `${id}.json`);
}

async function gravarEstado(
  ctx: Contexto,
  deps: DependenciasDaEmpresa,
  r: ResultadoDoComando,
  falhou: string | undefined,
): Promise<void> {
  if (deps.pastaDoEstado === null) return;
  const pasta = deps.pastaDoEstado ?? pastaDosTokens();
  const caminho = arquivoDoEstado(ctx.arquivos.raiz, pasta);
  try {
    await mkdir(join(pasta, 'sync'), { recursive: true, mode: 0o700 });
    const estado = { at: ctx.relogio.agora().toISOString(), ok: falhou === undefined && r.code === 0, error: falhou };
    await writeFile(caminho, `${JSON.stringify(estado)}\n`, { mode: 0o600 });
  } catch {
    /* estado é só lembrete; não atrapalha o envio */
  }
}

/** Lê o resultado do último envio automático (para o doctor e o início de sessão). */
export function lerEstadoDoEnvio(
  raiz: string,
  pasta: string = pastaDosTokens(),
): { at: string; ok: boolean; error?: string } | undefined {
  try {
    const v = JSON.parse(readFileSync(arquivoDoEstado(raiz, pasta), 'utf8')) as unknown;
    if (typeof v === 'object' && v !== null && 'at' in v && 'ok' in v) {
      const e = v as { at: unknown; ok: unknown; error?: unknown };
      if (typeof e.at === 'string' && typeof e.ok === 'boolean')
        return { at: e.at, ok: e.ok, ...(typeof e.error === 'string' ? { error: e.error.slice(0, 300) } : {}) };
    }
  } catch {
    /* sem estado */
  }
  return undefined;
}

/**
 * `audit sync` (e os hooks de sessão): com `auto: always`, envia o que falta pelo destino configurado. Nunca falha
 * alto: um envio que não deu certo vira aviso e vai de novo no próximo gatilho (a "fila" é o próprio log local).
 */
export async function sincronizar(
  ctx: Contexto,
  deps: DependenciasDaEmpresa,
  dryRun = false,
): Promise<ResultadoDoComando> {
  const cfg = await carregarDestinoDoHub(ctx.arquivos);
  if (!cfg.ok) return { code: 0, output: [], erros: cfg.erros.map((e) => `aviso: audit sync: ${e}`) };
  if (cfg.valor === undefined || cfg.valor.auto !== 'always') {
    return {
      code: 0,
      output: ['audit sync: envio automático desligado ("auto": "always" em .harness/audit-hub.json).'],
      erros: [],
    };
  }
  return enviarAutomaticamente(ctx, cfg.valor, deps, 'audit sync', dryRun);
}

async function enviarAutomaticamente(
  ctx: Contexto,
  cfg: ConfiguracaoDoDestino,
  deps: DependenciasDaEmpresa,
  rotulo: string,
  dryRun = false,
): Promise<ResultadoDoComando> {
  // Recurso pago (ADR-0053): sem licença o envio automático para sem apagar nada; o log local segue intacto.
  const decisao = await (deps.licenca ?? portaoDeLicencaPadrao()).exigir('envio-automatico');
  if (!decisao.ok) return { code: 0, output: [], erros: [`aviso: envio automático parado. ${decisao.mensagem}`] };
  try {
    const h = await abrirPeloDestino(cfg, ctx, deps);
    // Gatilho automático nunca arquiva: o arquivamento só acontece no `audit ship` da pessoa.
    const r = await enviarEPublicar(ctx, h, { dryRun }, deps);
    const problema = r.code !== 0 ? (r.erros[0] ?? 'falhou') : undefined;
    const ocupado = r.output[0]?.startsWith('outro envio deste projeto') === true;
    if (!dryRun && !ocupado) await gravarEstado(ctx, deps, r, problema);
    return {
      code: 0,
      output: [`envio automático ao hub (${rotulo}):`, ...r.output.map((l) => `  ${l}`)],
      erros: r.erros.map((l) => (l.startsWith('aviso') ? l : `aviso: envio automático: ${l}`)),
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!dryRun) await gravarEstado(ctx, deps, { code: 1, output: [], erros: [] }, msg);
    return {
      code: 0,
      output: [],
      erros: [
        `aviso: o envio automático ao hub falhou (${msg}); vai de novo no próximo gatilho ou rode "ez-ai audit ship".`,
      ],
    };
  }
}

/**
 * Depois de uma etapa gravada, envia sozinho: `after-gate` só depois de um G3 aprovado; `always` (ADR-0052) depois de
 * qualquer etapa. Falha só avisa: a etapa já foi gravada.
 */
export async function envioAutomatico(
  ctx: Contexto,
  o: OpcoesDeEtapa,
  r: ResultadoDoComando,
  deps: DependenciasDaEmpresa,
): Promise<ResultadoDoComando> {
  if (r.code !== 0) return r;
  let cfg: Awaited<ReturnType<typeof carregarDestinoDoHub>>;
  try {
    cfg = await carregarDestinoDoHub(ctx.arquivos);
  } catch {
    return r;
  }
  if (!cfg.ok || cfg.valor === undefined) return r;
  const g3 = o.step === 'G3' && o.result === 'verified';
  if (!(cfg.valor.auto === 'always' || (cfg.valor.auto === 'after-gate' && g3))) return r;
  const envio = await enviarAutomaticamente(ctx, cfg.valor, deps, `auto: ${cfg.valor.auto}`);
  return { ...r, output: [...r.output, ...envio.output], erros: [...r.erros, ...envio.erros] };
}

function pedirChaveReal(deps: DependenciasDaEmpresa): PedirChaveExterna | undefined {
  if (deps.pedirChave === null) return undefined;
  if (deps.pedirChave) return deps.pedirChave;
  const avisar = deps.avisar ?? ((l: string) => process.stderr.write(`${l}\n`));
  return criarPaginaDeChave({
    mostrarEndereco: (url) =>
      avisar(`Abra no navegador desta máquina e use sua chave física ou o celular (vale por 5 minutos):\n  ${url}`),
  });
}

export function aprovarGateComChave(
  ctx: Contexto,
  o: OpcoesDeEtapa,
  deps: DependenciasDaEmpresa,
): Promise<ResultadoDoComando> {
  return aprovarComChave(ctx, o, pedirChaveReal(deps));
}

const USO_DO_APROVADOR = [
  'uso: ez-ai approver enroll --id <id> --owner <e-mail> [--dry-run]',
  '     ez-ai approver list',
];

export async function executarAprovador(
  a: Argumentos,
  ctx: Contexto,
  deps: DependenciasDaEmpresa,
): Promise<ResultadoDoComando> {
  const [sub] = a.posicionais;
  if (sub === 'enroll' && a.id && a.owner) {
    return cadastrarChave(ctx, { id: a.id, owner: a.owner, dryRun: a.dryRun }, pedirChaveReal(deps));
  }
  if (sub === 'list') {
    const texto = await ctx.arquivos.read(CAMINHO_DAS_CHAVES).catch(() => undefined);
    if (texto === undefined)
      return { code: 0, output: [`nenhuma chave cadastrada (${CAMINHO_DAS_CHAVES} não existe).`], erros: [] };
    const r = validarChaves(texto);
    if (!r.ok) return falha(`${CAMINHO_DAS_CHAVES} inválido: ${r.erros[0]?.mensagem ?? ''}`);
    return {
      code: 0,
      output: r.valor.keys.map(
        (k) => `${k.id}: ${k.owner} (${k.algorithm === -7 ? 'ES256' : 'RS256'}, cadastrada ${k.addedAt})`,
      ),
      erros: [],
    };
  }
  return falha(...USO_DO_APROVADOR);
}

/** `ez-ai login [status|logout]`: provedor das flags ou do bloco `oidc` de `.harness/audit-hub.json`. */
export async function executarLogin(
  a: Argumentos,
  ctx: Contexto,
  avisar: (l: string) => void,
): Promise<ResultadoDoComando> {
  let issuer = a.issuer;
  let clientId = a.clientId;
  if (!issuer || !clientId) {
    const cfg = await carregarDestinoDoHub(ctx.arquivos);
    if (!cfg.ok) return falha(...cfg.erros);
    issuer = issuer ?? cfg.valor?.oidc?.issuer;
    clientId = clientId ?? cfg.valor?.oidc?.clientId;
  }
  if (!issuer || !clientId) {
    return falha(
      'diga o provedor: --issuer <https://...> --client-id <id>, ou o bloco "oidc" em .harness/audit-hub.json',
    );
  }
  const [sub] = a.posicionais;
  if (sub === 'logout') {
    await apagarToken(issuer, clientId);
    return { code: 0, output: ['login apagado desta máquina.'], erros: [] };
  }
  if (sub === 'status') {
    const t = await lerToken(issuer, clientId);
    if (!t) return { code: 1, output: [], erros: ['sem login neste provedor: rode "ez-ai login".'] };
    const valido = Date.parse(t.identidade.expiresAt) > Date.now();
    return {
      code: valido ? 0 : 1,
      output: [
        `${t.identidade.email ?? t.identidade.subject} em ${issuer}; ${valido ? 'válido até' : 'EXPIRADO em'} ${t.identidade.expiresAt}`,
      ],
      erros: [],
    };
  }
  if (sub !== undefined) return falha('uso: ez-ai login [status|logout] [--issuer <url> --client-id <id>]');
  const r = await loginPorDispositivo({
    issuer,
    clientId,
    mostrar: (p) =>
      avisar(`Abra ${p.verificationUri} (no computador ou no celular) e digite o código ${p.userCode}. Aguardando...`),
  });
  await guardarToken({ issuer, clientId, idToken: r.idToken, identidade: r.identidade });
  return {
    code: 0,
    output: [
      `login feito: ${r.identidade.email ?? r.identidade.subject}; válido até ${r.identidade.expiresAt}. O token fica na sua pasta de usuário, fora do projeto.`,
    ],
    erros: [],
  };
}

/** `hub serve`: sobe o servidor e só volta quando o processo recebe SIGINT/SIGTERM. */
export async function servirHub(
  a: Argumentos,
  h: ContextoDoHub,
  avisar: (l: string) => void,
): Promise<ResultadoDoComando> {
  if (!a.config)
    return falha(
      'uso: ez-ai hub serve --config <servidor.json> [--port 8443] [--bind 127.0.0.1] [--tls-cert <pem> --tls-key <pem>]',
    );
  if ((a.tlsCert === undefined) !== (a.tlsKey === undefined)) return falha('--tls-cert e --tls-key vão juntos');
  const cfg = validarConfiguracaoDoServidor(readFileSync(resolve(a.config), 'utf8'));
  if (!cfg.ok) return falha(...cfg.erros.map((e) => `${a.config}${e.caminho}: ${e.mensagem}`));
  const host = a.bind ?? '127.0.0.1';
  const servidor = await iniciarServidorDoHub({
    hub: h,
    config: cfg.valor,
    host,
    porta: a.port ?? 8443,
    ...(a.tlsCert && a.tlsKey ? { certificado: resolve(a.tlsCert), chave: resolve(a.tlsKey) } : {}),
    registrar: avisar,
  });
  const endereco = servidor.address();
  const porta = typeof endereco === 'object' && endereco !== null ? endereco.port : a.port;
  avisar(
    `servidor do hub em ${a.tlsCert ? 'https' : 'http'}://${host}:${porta} (painel em /dashboard). Ctrl+C para parar.`,
  );
  await new Promise<void>((resolver) => {
    const parar = () => {
      servidor.close(() => resolver());
      servidor.closeAllConnections?.();
    };
    process.once('SIGINT', parar);
    process.once('SIGTERM', parar);
  });
  return { code: 0, output: ['servidor do hub parado.'], erros: [] };
}

const ARQUIVOS_DA_RAIZ_DO_HUB = ['ez-ai-hub.json', 'approver-keys.json', '.gitattributes', 'README.md'] as const;
const PASTAS_DO_HUB = ['repos', 'receipts'] as const;
const MAXIMO_DE_ARQUIVOS_BAIXADOS = 200_000;

/**
 * `hub fetch --output <pasta>` (ADR-0052): baixa o hub do bucket S3 de `.harness/audit-hub.json` para uma pasta local,
 * no lugar do `aws s3 sync`, para rodar `hub verify`, `hub evidence` e `hub dashboard` nela. Só acrescenta: arquivo
 * que já existe na pasta e difere do bucket é acusado, nunca trocado.
 */
export async function baixarHub(
  ctx: Contexto,
  saida: string | undefined,
  deps: DependenciasDaEmpresa,
): Promise<ResultadoDoComando> {
  if (!saida)
    return falha(
      'uso: ez-ai hub fetch --output <pasta> (na pasta do projeto com .harness/audit-hub.json de destino s3)',
    );
  const cfg = await carregarDestinoDoHub(ctx.arquivos);
  if (!cfg.ok) return falha(...cfg.erros);
  if (cfg.valor?.destination.kind !== 's3') {
    return falha('hub fetch só vale para destino "s3"; no git, use o clone; no servidor, a pasta do próprio servidor.');
  }
  const remoto = await (deps.abrirHubRemoto ?? abrirHubRemotoReal)(cfg.valor, ctx);
  const local = await (deps.criarArquivosDe ?? ((p: string) => criarArquivos(resolve(p))))(saida);
  const caminhos: string[] = [];
  for (const a of ARQUIVOS_DA_RAIZ_DO_HUB) if (await remoto.existe(a)) caminhos.push(a);
  for (const p of PASTAS_DO_HUB) caminhos.push(...(await remoto.listar(p)));
  if (caminhos.length > MAXIMO_DE_ARQUIVOS_BAIXADOS) return falha('hub com arquivos demais para baixar de uma vez');
  let novos = 0;
  const diferentes: string[] = [];
  for (const c of caminhos) {
    const conteudo = await remoto.read(c);
    if (await local.criarExclusivo(c, conteudo)) novos++;
    else if ((await local.read(c)) !== conteudo) diferentes.push(c);
  }
  return {
    code: diferentes.length === 0 ? 0 : 1,
    output: [
      `Hub baixado em ${saida}: ${novos} arquivo(s) novo(s), ${caminhos.length - novos - diferentes.length} já iguais.`,
      `Agora, na pasta: ez-ai hub verify --project ${saida} (e hub evidence, hub dashboard).`,
    ],
    erros:
      diferentes.length === 0
        ? []
        : [
            'arquivo(s) da pasta diferente(s) do bucket (nada foi trocado; investigue):',
            ...diferentes.map((d) => `  - ${d}`),
          ],
  };
}
