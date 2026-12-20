import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { adapterAgentsMd } from '../adapters/agents-md/index.js';
import { adapterClaudeCode } from '../adapters/claude-code/index.js';
import { adapterCopilot } from '../adapters/copilot/index.js';
import { verificar } from '../core/comandos/verificar.js';
import type { Contexto, ContextoDe, ContextoDoHub, LeitorDaBase, Relogio, SistemaDeArquivos } from '../core/index.js';
import {
  adicionar,
  aplicar,
  arquivarNoHub,
  evidenciaDoHub,
  incluirNoHub,
  iniciarHub,
  statusDoHub,
  verificarHub,
  painelDoHub,
  gerarTokenDoHub,
  conferirAprovacoes,
  configurarProjeto,
  atualizar,
  avaliarBase,
  avaliarComponentes,
  buscarNaBase,
  catalogarMemoria,
  clarificarSpec,
  conferirFichaDoProjeto,
  contextoDoWorkspace,
  curarTraces,
  decidirProposta,
  diagnosticar,
  escanear,
  evidenciaDoWorkspace,
  exportarTelemetria,
  gerarEvidencia,
  gerarFicha,
  gerarPerguntasModelo,
  gravarEstado,
  hashDoPacote,
  importar,
  incluirNoWorkspace,
  indexarBase,
  iniciarWorkspace,
  init,
  listar,
  listarWorkspace,
  mapaDaBase,
  matrizPublica,
  validarConfiguracao,
  adicionarAoPacote,
  assinarPacote,
  conferirPacote,
  mostrarGuia,
  novoPacote,
  VARIAVEL_DA_CHAVE,
  type OpcoesDeInstalacao,
  planejar,
  procurarPacotes,
  proporAprendizado,
  type ResultadoDoComando,
  rastrearSpec,
  registrarEtapaPelaCli,
  type PerguntarNoTerminal,
  type OpcoesDeEtapa,
  relatarBenchmark,
  relatarCusto,
  remover,
  repararLog,
  retomarWorkflow,
  servirMcp,
  statusDoWorkflow,
  statusDoWorkspace,
  sugerirModoDoWorkflow,
  validar,
  validarNoServidor,
  validarWorkspaceInteiro,
  verificarDocumento,
  verificarEvidencia,
} from '../core/index.js';
import {
  criarArquivos,
  criarEnviadorOtlp,
  criarGit,
  criarIdentidade,
  criarIndiceSqlite,
  criarLeitorDaBase,
  API_DO_GHES,
  criarProvedorDoPr,
  criarVerificadorSigstore,
  relogioDoSistema,
} from '../plataforma/index.js';
import { type Argumentos, lerArgumentos, USO } from './args.js';
import { gravarConsumoDoTranscript } from './consumo.js';
import { executarLicenca, negar, normasNovas, portaoDeLicencaPadrao, recursoExigido } from './licenca.js';
import { type DependenciasDaSessao, executarHookDeSessao, lembretes } from './sessao.js';
import {
  abrirHubDoRepositorio,
  aprovarGateComChave,
  baixarHub,
  enviarEPublicar,
  envioAutomatico,
  executarAprovador,
  sincronizar,
  executarLogin,
  servirHub,
} from './empresa.js';

// dist/cli/main.js (ou src/cli/main.ts nos testes) -> ../../package.json (raiz do pacote).
const caminhoDoPacote = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'package.json');

/** Destinos de saída da CLI, injetáveis para teste. */
export interface Saidas {
  readonly stdout: (texto: string) => void;
  readonly stderr: (texto: string) => void;
}

export function lerVersao(caminho: string = caminhoDoPacote): string {
  const pacote: unknown = JSON.parse(readFileSync(caminho, 'utf8'));
  if (typeof pacote !== 'object' || pacote === null || !('version' in pacote) || typeof pacote.version !== 'string') {
    throw new Error(`Campo "version" ausente ou inválido em ${caminho}. Reinstale o pacote ez-ai.`);
  }
  return pacote.version;
}

function opcoesDeInstalacao(a: Argumentos): OpcoesDeInstalacao {
  return {
    nomes: a.posicionais,
    approve: a.approve,
    force: a.force,
    acceptPermissions: a.acceptPermissions,
    details: a.details,
    dryRun: a.dryRun,
  };
}

/**
 * API do GitHub Enterprise Server para o job de servidor (ADR-0050): só quando `GITHUB_API_URL` (o runner do GHES
 * define) aponta para um host `ghes` declarado na configuração da BASE. A head não decide para onde o token vai.
 */
export async function apiDoGhes(base: LeitorDaBase, url: string | undefined): Promise<string | undefined> {
  if (url === undefined || url === '' || url === 'https://api.github.com') return undefined;
  const host = API_DO_GHES.exec(url)?.[1];
  const texto = await base.read('.harness/config.json');
  const config = texto === undefined ? undefined : validarConfiguracao(texto);
  if (
    host === undefined ||
    !config?.ok ||
    !config.valor.trustedHosts.some((h) => h.host === host && h.kind === 'ghes')
  ) {
    throw new Error(`GITHUB_API_URL "${url}" não é a API de um host "ghes" declarado na configuração da base.`);
  }
  return url;
}

const USO_DO_PACOTE = [
  'uso: ez-ai package new <pasta> --name <login/pacote> --repository <url> [--trust-root <raiz>]',
  '     ez-ai package add <pasta> <arquivo-ou-pasta-da-skill> [--type <tipo>] [--id <id>]',
  '     ez-ai package check <pasta> | sign <pasta> | guide [tópico]',
];

function comandoDePacote(ctx: Contexto, a: Argumentos): Promise<ResultadoDoComando> {
  const [sub, pasta, origem] = a.posicionais;
  if (sub === 'guide' && origem === undefined) return Promise.resolve(mostrarGuia(pasta));
  if (sub === 'check' && pasta && origem === undefined) return conferirPacote(ctx, pasta);
  if (sub === 'sign' && pasta && origem === undefined) {
    return assinarPacote(ctx, pasta, process.env[VARIAVEL_DA_CHAVE]);
  }
  if (sub === 'new' && pasta && origem === undefined && a.name && a.repository) {
    return novoPacote(ctx, {
      pasta,
      name: a.name,
      repository: a.repository,
      dryRun: a.dryRun,
      ...(a.description ? { description: a.description } : {}),
      ...(a.trustRoot ? { trustRoot: a.trustRoot } : {}),
    });
  }
  if (sub === 'add' && pasta && origem) {
    return adicionarAoPacote(ctx, {
      pasta,
      origem,
      dryRun: a.dryRun,
      ...(a.type ? { type: a.type } : {}),
      ...(a.id ? { id: a.id } : {}),
    });
  }
  return Promise.resolve({ code: 1, output: [], erros: USO_DO_PACOTE });
}

/** Liga as camadas reais ao núcleo (só src/cli compõe as camadas). */
export async function criarContexto(projeto: string, ator: 'human' | 'agent' | 'ci'): Promise<Contexto> {
  const raiz = resolve(projeto);
  const indice = await criarIndiceSqlite(raiz);
  return {
    arquivos: await criarArquivos(raiz),
    git: criarGit(),
    verificador: criarVerificadorSigstore(),
    adapters: [adapterClaudeCode, adapterCopilot, adapterAgentsMd],
    relogio: relogioDoSistema,
    identity: criarIdentidade(undefined, raiz),
    harness: lerVersao(),
    tipoDeAtor: ator,
    enviador: criarEnviadorOtlp(),
    ...(indice ? { indice } : {}),
  };
}

/** Ator autodeclarado pelo ambiente; nunca autoriza nada (spec de auditoria). */
function atorDoAmbiente(env: NodeJS.ProcessEnv): 'human' | 'agent' | 'ci' {
  if (env.CLAUDECODE === '1') return 'agent';
  if (env.CI === 'true') return 'ci';
  return 'human';
}

export interface Dependencias extends DependenciasDaSessao {
  /** Pasta, relógio e rede da licença (ADR-0053); injetável para teste. */
  readonly licencaDeps?: import('./licenca.js').DependenciasDeLicenca;
  readonly criarContexto: (projeto: string) => Promise<Contexto>;
  /** Arquivos presos a uma pasta qualquer (para `evidence verify`, em que a pasta de evidencia e a raiz); injetavel para teste. */
  readonly criarArquivosDe?: (pasta: string) => Promise<SistemaDeArquivos>;
  /**
   * Pergunta à pessoa no terminal (G1/G3 pela CLI, ADR-0048). Ausente = usa o terminal real só se stdin e stderr forem
   * TTY; injetável para teste.
   */
  readonly perguntarNoTerminal?: PerguntarNoTerminal | null;
  /** Relógio dos comandos do hub (que não têm contexto de projeto); injetável para teste. */
  readonly relogio?: Relogio;
  /** Linhas da entrada padrão, para o servidor MCP (knowledge serve); injetável para teste. */
  readonly linhasDeEntrada?: () => AsyncIterable<string>;
}

/** Executa a CLI com os argumentos dados e devolve o código de saída. */
export async function main(
  args: readonly string[],
  saidas: Saidas,
  deps: Dependencias = { criarContexto: (p) => criarContexto(p, atorDoAmbiente(process.env)) },
): Promise<number> {
  const [primeiro] = args;
  if (args.length === 1 && (primeiro === '--version' || primeiro === '-v')) {
    saidas.stdout(`${lerVersao()}\n`);
    return 0;
  }
  if (args.length === 1 && (primeiro === '--help' || primeiro === '-h' || primeiro === 'help')) {
    saidas.stdout(USO);
    return 0;
  }
  const lido = lerArgumentos(args);
  if (typeof lido === 'string') {
    saidas.stderr(`ez-ai: ${lido}.\n${USO}`);
    return 2;
  }
  let resultado: ResultadoDoComando;
  try {
    if (lido.command === 'license') {
      resultado = await executarLicenca(lido, deps.licencaDeps);
      for (const l of resultado.output) saidas.stdout(`${l}\n`);
      for (const l of resultado.erros) saidas.stderr(`${l}\n`);
      return resultado.code;
    }
    // Recursos pagos (ADR-0053): o portão roda antes de qualquer leitura ou escrita do comando.
    const recurso = recursoExigido(lido);
    if (recurso !== undefined) {
      const decisao = await (deps.licenca ?? portaoDeLicencaPadrao(deps.licencaDeps)).exigir(recurso);
      if (!decisao.ok) {
        resultado = negar(decisao);
        for (const l of resultado.erros) saidas.stderr(`${l}\n`);
        return resultado.code;
      }
      if (decisao.aviso) saidas.stderr(`${decisao.aviso}\n`);
    }
    if (lido.command === 'evidence' && lido.posicionais[0] === 'verify') {
      const pasta = lido.posicionais[1];
      if (pasta === undefined || lido.posicionais.length !== 2) {
        saidas.stderr('ez-ai: uso: ez-ai evidence verify <pasta>\n');
        return 2;
      }
      const criar = deps.criarArquivosDe ?? ((p: string) => criarArquivos(resolve(p)));
      const emissor = lido.key
        ? { verificador: criarVerificadorSigstore(), chavePublica: readFileSync(resolve(lido.key), 'utf8') }
        : undefined;
      resultado = await verificarEvidencia(await criar(pasta), lido.expect, emissor);
      for (const l of resultado.output) saidas.stdout(`${l}\n`);
      for (const l of resultado.erros) saidas.stderr(`${l}\n`);
      return resultado.code;
    }
    if (lido.command === 'hub' && lido.posicionais[0] === 'fetch' && lido.posicionais.length === 1) {
      resultado = await baixarHub(await deps.criarContexto(lido.project), lido.output, deps);
      for (const l of resultado.output) saidas.stdout(`${l}\n`);
      for (const l of resultado.erros) saidas.stderr(`${l}\n`);
      return resultado.code;
    }
    if (lido.command === 'hub') {
      const criar = deps.criarArquivosDe ?? ((p: string) => criarArquivos(resolve(p)));
      const h = {
        arquivos: await criar(lido.project),
        relogio: deps.relogio ?? relogioDoSistema,
        harness: lerVersao(),
        ...(lido.keys ? { chavesConfiaveis: readFileSync(resolve(lido.keys), 'utf8') } : {}),
      };
      resultado =
        lido.posicionais[0] === 'serve' && lido.posicionais.length === 1
          ? await servirHub(lido, h, (l) => saidas.stderr(`${l}\n`))
          : await executarHub(lido, h);
      for (const l of resultado.output) saidas.stdout(`${l}\n`);
      for (const l of resultado.erros) saidas.stderr(`${l}\n`);
      return resultado.code;
    }
    const ctx = await deps.criarContexto(lido.project);
    if ((lido.command === 'apply' || lido.command === 'update') && (await normasNovas(ctx))) {
      const decisao = await (deps.licenca ?? portaoDeLicencaPadrao(deps.licencaDeps)).exigir('pacotes-de-conformidade');
      if (!decisao.ok) {
        saidas.stderr(`${decisao.mensagem}\n`);
        return 1;
      }
      if (decisao.aviso) saidas.stderr(`${decisao.aviso}\n`);
    }
    if (lido.command === 'knowledge' && lido.posicionais[0] === 'serve' && lido.posicionais.length === 1) {
      const linhas = deps.linhasDeEntrada ?? (() => createInterface({ input: process.stdin, crlfDelay: Infinity }));
      await servirMcp(ctx, linhas(), saidas.stdout);
      resultado = { code: 0, output: [], erros: [] };
    } else if (lido.command === 'mcp' && lido.posicionais[0] === 'serve' && lido.posicionais.length === 1) {
      const linhas = deps.linhasDeEntrada ?? (() => createInterface({ input: process.stdin, crlfDelay: Infinity }));
      await servirMcp(ctx, linhas(), saidas.stdout, 'ez-ai');
      resultado = { code: 0, output: [], erros: [] };
    } else if (lido.command === 'login') {
      resultado = await executarLogin(lido, ctx, (l) => saidas.stderr(`${l}\n`));
    } else {
      resultado = await executar(lido, ctx, deps);
    }
  } catch (erro: unknown) {
    saidas.stderr(`ez-ai: ${erro instanceof Error ? erro.message : String(erro)}\n`);
    return 1;
  }
  for (const l of resultado.output) saidas.stdout(`${l}\n`);
  for (const l of resultado.erros) saidas.stderr(`${l}\n`);
  return resultado.code;
}

const USO_DO_WORKFLOW = [
  'uso: ez-ai workflow status <item>',
  '     ez-ai workflow docs <arquivo>',
  '     ez-ai workflow resume',
  '     ez-ai workflow clarify <item> [--round <n>]   (nota da spec em specs/<item>/spec.md e perguntas)',
  '     ez-ai workflow trace <item>                   (critério AC-n → plano → tarefas → testes)',
  '     ez-ai workflow suggest "<pedido>"',
  '     ez-ai workflow step <item> <E0..E5|G0..G3> <solicitado|executado|verificado|falhou|ignorado> --agent <id> [--usage <arquivo.json>] [--document <arquivo>] [--evidence <arquivo>] [--mode <light|medium|complex>] [--suggested-mode <modo>]',
];

/** Pergunta no terminal real, só quando há um: stdin e stderr TTY. Senão `undefined` (agente, pipe, CI). */
function perguntarNoTerminalReal(): PerguntarNoTerminal | undefined {
  if (process.stdin.isTTY !== true || process.stderr.isTTY !== true) return undefined;
  return (pergunta) =>
    new Promise((resolver) => {
      const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
      rl.question(pergunta, (linha) => {
        rl.close();
        resolver(linha);
      });
      rl.once('close', () => resolver(undefined));
    });
}

async function executarWorkflow(a: Argumentos, ctx: Contexto, deps?: Dependencias): Promise<ResultadoDoComando> {
  const [sub, item, etapa, resultado] = a.posicionais;
  if (sub === 'status' && item !== undefined && a.posicionais.length === 2) return statusDoWorkflow(ctx, item);
  if (sub === 'docs' && item !== undefined && a.posicionais.length === 2) return verificarDocumento(ctx, item);
  if (sub === 'clarify' && item !== undefined && a.posicionais.length === 2) return clarificarSpec(ctx, item, a.round);
  if (sub === 'trace' && item !== undefined && a.posicionais.length === 2) return rastrearSpec(ctx, item);
  if (sub === 'resume' && a.posicionais.length === 1) return retomarWorkflow(ctx);
  if (sub === 'suggest' && a.posicionais.length >= 2)
    return Promise.resolve(sugerirModoDoWorkflow(a.posicionais.slice(1).join(' ')));
  if (sub === 'step' && item !== undefined && etapa !== undefined && resultado !== undefined && a.agent) {
    const perguntar =
      deps?.perguntarNoTerminal === undefined ? perguntarNoTerminalReal() : (deps.perguntarNoTerminal ?? undefined);
    const o: OpcoesDeEtapa = {
      item,
      step: etapa,
      result: resultado,
      agent: a.agent,
      ...(a.usage ? { consumoArquivo: a.usage } : {}),
      ...(a.document ? { document: a.document } : {}),
      ...(a.evidence ? { evidence: a.evidence } : {}),
      ...(a.mode ? { mode: a.mode } : {}),
      ...(a.suggestedMode ? { suggestedMode: a.suggestedMode } : {}),
    };
    const gravado = a.withKey
      ? await aprovarGateComChave(ctx, o, deps ?? {})
      : await registrarEtapaPelaCli(ctx, o, perguntar);
    return envioAutomatico(ctx, o, gravado, deps ?? {});
  }
  return { code: 1, output: [], erros: USO_DO_WORKFLOW };
}

const USO_DO_CONHECIMENTO = [
  'uso: ez-ai knowledge index',
  '     ez-ai knowledge search <query> [--limit <n>]',
  '     ez-ai knowledge map [folder]',
  '     ez-ai knowledge catalog [--kind <tipo>]',
  '     ez-ai knowledge evaluate [--export]',
  '     ez-ai knowledge questions [--dry-run]',
  '     ez-ai knowledge serve',
];

function executarConhecimento(a: Argumentos, ctx: Contexto): Promise<ResultadoDoComando> {
  const [sub, arg] = a.posicionais;
  if (sub === 'index' && arg === undefined) return indexarBase(ctx);
  if (sub === 'search' && arg !== undefined) return buscarNaBase(ctx, arg, a.limit);
  if (sub === 'map') return mapaDaBase(ctx, arg);
  if (sub === 'catalog' && arg === undefined) return catalogarMemoria(ctx, a.kind);
  if (sub === 'evaluate' && arg === undefined) return avaliarBase(ctx, { export: a.export });
  if (sub === 'questions' && arg === undefined) return gerarPerguntasModelo(ctx, { dryRun: a.dryRun });
  return Promise.resolve({ code: 1, output: [], erros: USO_DO_CONHECIMENTO });
}

const USO_DA_AUDITORIA = [
  'uso: ez-ai audit repair [--dry-run]',
  '     ez-ai audit ship [--hub <clone-do-hub> --repo <nome> [--push]] [--dry-run]   (sem --hub: .harness/audit-hub.json)',
  '     ez-ai audit sync [--dry-run]   (envia o que falta quando "auto" é "always"; usado pelos hooks de sessão)',
  '     ez-ai audit archive [--hub <clone-do-hub> --repo <nome>] [--dry-run]',
  '     ez-ai audit approvals [--keys <approver-keys.json do hub>]',
];

async function executarAuditoria(a: Argumentos, ctx: Contexto, deps: Dependencias): Promise<ResultadoDoComando> {
  const [sub] = a.posicionais;
  if (sub === 'repair' && !a.hub && !a.repo) return repararLog(ctx, { dryRun: a.dryRun });
  if (sub === 'approvals' && !a.hub && !a.repo)
    return conferirAprovacoes(ctx, a.keys ? readFileSync(resolve(a.keys), 'utf8') : undefined);
  if (sub === 'sync' && !a.hub && !a.repo) return sincronizar(ctx, deps, a.dryRun);
  if (sub === 'ship' || sub === 'archive') {
    const aberto = await abrirHubDoRepositorio(a, ctx, deps);
    if (!aberto.ok) return { code: 1, output: [], erros: aberto.erros };
    if (sub === 'ship') {
      return enviarEPublicar(
        ctx,
        aberto,
        { dryRun: a.dryRun, arquivar: aberto.destino?.archive === 'after-ship' },
        deps,
      );
    }
    return arquivarNoHub(ctx, aberto.hub, { repo: aberto.repo, dryRun: a.dryRun });
  }
  return { code: 1, output: [], erros: USO_DA_AUDITORIA };
}

const USO_DO_HUB = [
  'uso (dentro do clone do hub de auditoria, ou com --project <pasta-do-hub>):',
  '     ez-ai hub init <nome>',
  '     ez-ai hub add <repo> [--description <texto>]',
  '     ez-ai hub status | verify [--keys <approver-keys.json aprovado>]',
  '     ez-ai hub evidence [--from AAAA-MM-DD] [--to AAAA-MM-DD] [--output <pasta>]',
  '     ez-ai hub dashboard [--output <arquivo.html>]',
  '     ez-ai hub serve --config <servidor.json> [--port 8443] [--bind 127.0.0.1] [--tls-cert <pem> --tls-key <pem>]',
  '     ez-ai hub token <nome> [--role ship,view]',
  '     ez-ai hub fetch --output <pasta>   (no projeto: baixa o hub do bucket S3 de .harness/audit-hub.json)',
];

function executarHub(a: Argumentos, h: ContextoDoHub): Promise<ResultadoDoComando> {
  const [sub, nome] = a.posicionais;
  if (sub === 'init' && nome !== undefined) return iniciarHub(h, nome, a.dryRun);
  if (sub === 'add' && nome !== undefined) return incluirNoHub(h, nome, a.description, a.dryRun);
  if (nome === undefined && sub === 'status') return statusDoHub(h);
  if (nome === undefined && sub === 'verify') return verificarHub(h);
  if (nome === undefined && sub === 'dashboard') {
    return painelDoHub(h, { dryRun: a.dryRun, ...(a.output ? { output: a.output } : {}) });
  }
  if (sub === 'token' && nome !== undefined)
    return Promise.resolve(gerarTokenDoHub(nome, (a.role ?? '').split(',').filter(Boolean)));
  if (nome === undefined && sub === 'evidence') {
    return evidenciaDoHub(h, {
      dryRun: a.dryRun,
      ...(a.from ? { from: a.from } : {}),
      ...(a.to ? { to: a.to } : {}),
      ...(a.output ? { output: a.output } : {}),
    });
  }
  return Promise.resolve({ code: 1, output: [], erros: USO_DO_HUB });
}

const USO_DO_WORKSPACE = [
  'uso: ez-ai workspace init <nome>',
  '     ez-ai workspace add <repo> <caminho-relativo> [--role <papel>] [--description <texto>]',
  '     ez-ai workspace list | status | validate | context',
  '     ez-ai workspace evidence [--from AAAA-MM-DD] [--to AAAA-MM-DD]',
];

function executarWorkspace(a: Argumentos, ctx: Contexto, deps: Dependencias): Promise<ResultadoDoComando> {
  const [sub, nome, caminho] = a.posicionais;
  // Cada repositorio do workspace vira o proprio contexto, com raiz propria e .harness/ proprio.
  const contextoDe: ContextoDe = (rel) => deps.criarContexto(resolve(ctx.arquivos.raiz, rel));
  if (sub === 'init' && nome !== undefined && a.posicionais.length === 2) return iniciarWorkspace(ctx, nome, a.dryRun);
  if (sub === 'add' && nome !== undefined && caminho !== undefined && a.posicionais.length === 3) {
    return incluirNoWorkspace(ctx, {
      name: nome,
      path: caminho,
      dryRun: a.dryRun,
      ...(a.role ? { role: a.role } : {}),
      ...(a.description ? { description: a.description } : {}),
    });
  }
  if (a.posicionais.length === 1) {
    if (sub === 'list') return listarWorkspace(ctx, contextoDe);
    if (sub === 'status') return statusDoWorkspace(ctx, contextoDe);
    if (sub === 'validate') return validarWorkspaceInteiro(ctx, contextoDe);
    if (sub === 'context') return contextoDoWorkspace(ctx, contextoDe);
    if (sub === 'evidence') {
      return evidenciaDoWorkspace(ctx, contextoDe, {
        dryRun: a.dryRun,
        ...(a.from ? { from: a.from } : {}),
        ...(a.to ? { to: a.to } : {}),
      });
    }
  }
  return Promise.resolve({ code: 1, output: [], erros: USO_DO_WORKSPACE });
}

function executar(a: Argumentos, ctx: Contexto, deps: Dependencias): Promise<ResultadoDoComando> {
  switch (a.command) {
    case 'init':
      return init(ctx, { dryRun: a.dryRun, ...(a.environments ? { environments: a.environments } : {}) });
    case 'list':
      return listar(ctx);
    case 'validate':
      if (a.server) {
        const base = criarLeitorDaBase(a.base ?? '', ctx.arquivos.raiz);
        return apiDoGhes(base, process.env.GITHUB_API_URL).then((api) =>
          validarNoServidor(ctx, {
            base,
            pr: criarProvedorDoPr({
              repository: a.repo ?? '',
              ...(a.pr !== undefined ? { pr: a.pr } : {}),
              ...(a.sha ? { sha: a.sha } : {}),
              token: process.env.GITHUB_TOKEN ?? '',
              ...(api ? { api } : {}),
            }),
            requireEvidence: a.requireEvidence,
            checksExigidos: a.checks,
          }),
        );
      }
      return validar(ctx, { ci: a.ci, requireEvidence: a.requireEvidence });
    case 'plan':
      return planejar(ctx, { details: a.details });
    case 'doctor':
      return diagnosticar(ctx).then(async (r) => {
        const extra = await lembretes(ctx, deps.pastaDoEstado);
        return extra.length > 0 ? { ...r, output: [...r.output, ...extra] } : r;
      });
    case 'add':
      return adicionar(ctx, {
        source: a.posicionais[0] ?? '',
        dryRun: a.dryRun,
        ...(a.version ? { version: a.version } : {}),
      });
    case 'remove':
      return remover(ctx, { name: a.posicionais[0] ?? '', force: a.force, dryRun: a.dryRun });
    case 'apply':
      return aplicar(ctx, opcoesDeInstalacao(a));
    case 'update':
      return atualizar(ctx, opcoesDeInstalacao(a));
    case 'export':
      return exportarTelemetria(ctx, { dryRun: a.dryRun });
    case 'cost':
      return relatarCusto(ctx);
    case 'workflow':
      return executarWorkflow(a, ctx, deps);
    case 'knowledge':
      return executarConhecimento(a, ctx);
    case 'benchmark':
      return relatarBenchmark(ctx, { export: a.export });
    case 'hash-package':
      return hashDoPacote(ctx, a.posicionais[0] ?? '');
    case 'scan':
      return escanear(ctx, {
        ...(a.posicionais[0] !== undefined ? { alvo: a.posicionais[0] } : {}),
        ...(a.block ? { block: a.block } : {}),
      });
    case 'search':
      return procurarPacotes(ctx, { termos: a.posicionais, ...(a.limit !== undefined ? { limit: a.limit } : {}) });
    case 'quality':
      return avaliarComponentes(ctx, {
        ...(a.posicionais[0] !== undefined ? { alvo: a.posicionais[0] } : {}),
        strict: a.strict,
        json: a.json,
      });
    case 'audit':
      return executarAuditoria(a, ctx, deps);
    case 'evidence':
      return a.posicionais.length === 0
        ? gerarEvidencia(ctx, {
            dryRun: a.dryRun,
            ...(a.sign ? { chaveDeAssinatura: process.env[VARIAVEL_DA_CHAVE] ?? '' } : {}),
            ...(a.from ? { from: a.from } : {}),
            ...(a.to ? { to: a.to } : {}),
            ...(a.output ? { output: a.output } : {}),
          })
        : Promise.resolve({
            code: 1,
            output: [],
            erros: ['uso: ez-ai evidence [--from ..] [--to ..] [--output <pasta>] | evidence verify <pasta>'],
          });
    case 'workspace':
      return executarWorkspace(a, ctx, deps);
    case 'hub':
      return Promise.resolve({ code: 1, output: [], erros: USO_DO_HUB });
    case 'matrix':
      return matrizPublica(ctx);
    case 'package':
      return comandoDePacote(ctx, a);
    case 'approver':
      return executarAprovador(a, ctx, deps);
    case 'login':
      return Promise.resolve({ code: 1, output: [], erros: ['uso: ez-ai login [status|logout]'] });
    case 'license':
      return executarLicenca(a, deps.licencaDeps);
    case 'learn':
      return a.posicionais[0] === 'accept' || a.posicionais[0] === 'reject'
        ? decidirProposta(ctx, a.posicionais[0], a.posicionais[1])
        : a.posicionais.length === 0
          ? proporAprendizado(ctx, { dryRun: a.dryRun })
          : Promise.resolve({ code: 1, output: [], erros: ['uso: ez-ai learn [accept|reject <id>]'] });
    case 'curate':
      return curarTraces(ctx, { dryRun: a.dryRun });
    case 'state':
      return gravarEstado(ctx, a.dryRun);
    case 'verify':
      return verificar(ctx, a.posicionais[0]);
    case 'usage':
      return gravarConsumoDoTranscript(ctx, a.posicionais[0], a.output, a.dryRun);
    case 'profile':
      return a.posicionais[0] === 'check' ? conferirFichaDoProjeto(ctx) : gerarFicha(ctx, { dryRun: a.dryRun });
    case 'mcp':
      return Promise.resolve({ code: 1, output: [], erros: ['uso: ez-ai mcp serve'] });
    case 'setup':
      return configurarProjeto(ctx, {
        with: a.with ?? [],
        approve: a.approve,
        acceptPermissions: a.acceptPermissions,
        dryRun: a.dryRun,
        ...(a.environments ? { environments: a.environments } : {}),
      });
    case 'hook':
      return executarHookDeSessao(a.posicionais[0], ctx, deps);
    case 'import':
      return importar(ctx, {
        dryRun: a.dryRun,
        ...(a.package ? { package: a.package } : {}),
        ...(a.output ? { output: a.output } : {}),
      });
  }
}
