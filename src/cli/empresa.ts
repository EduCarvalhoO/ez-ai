// Ligação dos recursos para empresas (ADR-0051) na CLI: destino do hub (git, servidor, S3), envio automático depois
// do G3, login OIDC, chaves de aprovador e servidor do hub. Só compõe: as decisões ficam no núcleo.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  aprovarComChave,
  cadastrarChave,
  CAMINHO_DAS_CHAVES,
  carregarDestinoDoHub,
  type ConfiguracaoDoDestino,
  type Contexto,
  type ContextoDoHub,
  enviarAoHub,
  type OpcoesDeEtapa,
  type PedirChaveExterna,
  type ResultadoDoComando,
  type SistemaDeArquivos,
  validarChaves,
  validarConfiguracaoDoServidor,
} from '../core/index.js';
import {
  apagarToken,
  criarArquivos,
  criarHubNoServidor,
  criarHubS3,
  criarPaginaDeChave,
  guardarToken,
  iniciarServidorDoHub,
  lerToken,
  loginPorDispositivo,
} from '../plataforma/index.js';
import type { Argumentos } from './args.js';

const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

export interface DependenciasDaEmpresa {
  /** Abre o hub de um destino remoto (servidor ou S3); injetável para teste. */
  readonly abrirHubRemoto?: (destino: ConfiguracaoDoDestino, ctx: Contexto) => Promise<SistemaDeArquivos>;
  readonly criarArquivosDe?: (pasta: string) => Promise<SistemaDeArquivos>;
  /** Página local da chave externa; injetável para teste. `null` = sem navegador. */
  readonly pedirChave?: PedirChaveExterna | null;
  readonly avisar?: (linha: string) => void;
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
): Promise<
  { ok: true; hub: SistemaDeArquivos; repo: string; destino?: ConfiguracaoDoDestino } | { ok: false; erros: string[] }
> {
  if (a.hub) {
    if (!a.repo) return { ok: false, erros: ['--hub precisa de --repo <nome>'] };
    const criar = deps.criarArquivosDe ?? ((p: string) => criarArquivos(resolve(p)));
    return { ok: true, hub: await criar(a.hub), repo: a.repo };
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
  const abrir = deps.abrirHubRemoto ?? abrirHubRemotoReal;
  return { ok: true, hub: await abrir(cfg.valor, ctx), repo: a.repo ?? cfg.valor.repo, destino: cfg.valor };
}

/** Depois de um G3 aprovado, envia sozinho quando `auto` é `after-gate`. Falha só avisa: o gate já foi gravado. */
export async function envioAutomatico(
  ctx: Contexto,
  o: OpcoesDeEtapa,
  r: ResultadoDoComando,
  deps: DependenciasDaEmpresa,
): Promise<ResultadoDoComando> {
  if (r.code !== 0 || o.step !== 'G3' || o.result !== 'verified') return r;
  try {
    const cfg = await carregarDestinoDoHub(ctx.arquivos);
    if (!cfg.ok || cfg.valor?.auto !== 'after-gate') return r;
    const abrir = deps.abrirHubRemoto ?? abrirHubRemotoReal;
    const hub = await abrir(cfg.valor, ctx);
    const envio = await enviarAoHub(ctx, hub, { repo: cfg.valor.repo, dryRun: false });
    return {
      ...r,
      output: [...r.output, 'envio automático ao hub (auto: after-gate):', ...envio.output.map((l) => `  ${l}`)],
      erros: [...r.erros, ...envio.erros.map((l) => `aviso: envio automático: ${l}`)],
    };
  } catch (e: unknown) {
    return {
      ...r,
      erros: [
        ...r.erros,
        `aviso: o envio automático ao hub falhou (${e instanceof Error ? e.message : String(e)}); o G3 foi gravado. Rode "ez-ai audit ship" depois.`,
      ],
    };
  }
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
