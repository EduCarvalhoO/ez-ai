import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { escaparInvisiveis } from '../core/seguranca/caminhos.js';
import { fileURLToPath } from 'node:url';
import { adapterAgentsMd } from '../adapters/agents-md/index.js';
import { adapterCursor } from '../adapters/cursor/index.js';
import { adapterGeminiCli } from '../adapters/gemini-cli/index.js';
import { adapterClaudeCode } from '../adapters/claude-code/index.js';
import { adapterCopilot } from '../adapters/copilot/index.js';
import { verificar } from '../core/comandos/verificar.js';
import type { Contexto, ContextoDe, LeitorDaBase, Relogio, SistemaDeArquivos } from '../core/index.js';
import { ambienteDaGuarda, executarGuarda } from '../core/index.js';
import { conectarBoard, perguntasDoBoard, salvarPadraoDoBoard, statusDoBoard, USO_DO_BOARD } from '../core/index.js';
import {
  adicionar,
  aplicar,
  configurarProjeto,
  garantirPacotes,
  migrar,
  desinstalar,
  normalizarResultado,
  voltarVersao,
  atualizar,
  avaliarBase,
  avaliarComponentes,
  buscarNaBase,
  catalogarMemoria,
  analisarItem,
  clarificarSpec,
  verificarPrincipios,
  conferirFichaDoProjeto,
  contextoDoWorkspace,
  curarTraces,
  decidirProposta,
  diagnosticar,
  escanear,
  evidenciaDoWorkspace,
  exportarTelemetria,
  gerarEvidencia,
  gravarFicha,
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
  type OpcoesDeEvidencia,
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
  aguardandoVoce,
  explicar,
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
  criarArquivosAlterados,
  criarLeitorDeGit,
  criarIdentidade,
  criarIndiceSqlite,
  criarLeitorDaBase,
  API_DO_GHES,
  criarProvedorDoPr,
  criarVerificadorSigstore,
  relogioDoSistema,
} from '../plataforma/index.js';
import { AJUDA_CURTA, ajudaDoComando, mensagemComandoDesconhecido } from './ajuda.js';
import { type Argumentos, lerArgumentos, USO } from './args.js';
import { gravarConsumoDoTranscript } from './consumo.js';
import {
  catalogoProprio,
  executarLicenca,
  negar,
  normasNovas,
  portaoDeLicencaPadrao,
  recursoExigido,
} from './licenca.js';
import {
  type DependenciasDaSessao,
  executarHookDePacotes,
  executarHookDeSessao,
  lembretes,
  lerStdinDaGuarda,
} from './sessao.js';
import {
  comConferenciaDaEmpresa,
  ehComandoDeEmpresa,
  extensaoSeConfigurada,
  naoFalhaSemOPacote,
  obterExtensao,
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
    throw new Error(`Campo "version" ausente ou inválido em ${caminho}. Reinstale o pacote ezproof.`);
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
  'uso: ezproof package new <pasta> --name <login/pacote> --repository <url> [--trust-root <raiz>]',
  '     ezproof package submit <pasta | login/pacote[@versão]> [--description <texto>]   (plano Empresa: envia a versão publicada na tag para a fila de aprovação do painel)',
  '     ezproof package add <pasta> <arquivo-ou-pasta-da-skill> [--type <tipo>] [--id <id>]',
  '     ezproof package check <pasta> | sign <pasta> | guide [tópico]',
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

async function comandoDeBoard(ctx: Contexto, a: Argumentos, deps: Dependencias): Promise<ResultadoDoComando> {
  const [sub, alvo] = a.posicionais;
  if (sub === 'connect' && alvo && a.org) {
    // Ato de pessoa (ADR-0064): o ator é autodeclarado, então exige terminal real e a frase digitada (como o ADR-0060).
    if (!a.dryRun) {
      const perguntar =
        deps.perguntarNoTerminal === undefined ? perguntarNoTerminalReal() : (deps.perguntarNoTerminal ?? undefined);
      if (perguntar === undefined || ctx.tipoDeAtor !== 'human') {
        return {
          code: 1,
          output: [],
          erros: [
            'ezproof: conectar o board é decisão de pessoa e precisa de um terminal real (agente, pipe e CI não conectam).',
            'Abra o terminal, entre na pasta do projeto e rode o mesmo comando. Nada foi gravado.',
          ],
        };
      }
      const frase = `conectar ${alvo}`;
      const resposta = await perguntar(
        `Vai gravar .harness/board.json, .mcp.json e .claude/settings.json para ${alvo} (${a.org}). Digite "${frase}" para confirmar: `,
      );
      if (resposta === undefined || normalizarFrase(resposta) !== normalizarFrase(frase)) {
        return { code: 1, output: [], erros: ['ezproof: conexão não confirmada. Nada foi gravado.'] };
      }
    }
    return conectarBoard(ctx, {
      windows: process.platform === 'win32',
      board: alvo,
      organization: a.org,
      dryRun: a.dryRun,
      ...(a.area ? { project: a.area } : {}),
      ...(a.tokenEnv ? { tokenEnv: a.tokenEnv } : {}),
    });
  }
  if (sub === 'status' && alvo === undefined) return statusDoBoard(ctx);
  if (sub === 'pattern' && alvo === 'questions') return perguntasDoBoard(ctx);
  if (sub === 'pattern' && alvo === 'save' && a.from) {
    let texto: string;
    try {
      texto = await ctx.arquivos.read(a.from);
    } catch {
      return { code: 1, output: [], erros: [`ezproof: não consegui ler ${escaparInvisiveis(a.from)}.`] };
    }
    return salvarPadraoDoBoard(ctx, texto, a.dryRun);
  }
  return { code: 1, output: [], erros: USO_DO_BOARD };
}

/** Liga as camadas reais ao núcleo (só src/cli compõe as camadas). */
export async function criarContexto(projeto: string, ator: 'human' | 'agent' | 'ci'): Promise<Contexto> {
  const raiz = resolve(projeto);
  const indice = await criarIndiceSqlite(raiz);
  return {
    arquivos: await criarArquivos(raiz),
    git: criarGit(),
    verificador: criarVerificadorSigstore(),
    adapters: [adapterClaudeCode, adapterCopilot, adapterAgentsMd, adapterGeminiCli, adapterCursor],
    relogio: relogioDoSistema,
    identity: criarIdentidade(undefined, raiz),
    harness: lerVersao(),
    tipoDeAtor: ator,
    enviador: criarEnviadorOtlp(),
    arquivosAlterados: criarArquivosAlterados(raiz),
    leitorDeGit: criarLeitorDeGit(raiz),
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
  if (args.length === 0) {
    saidas.stdout(AJUDA_CURTA);
    return 0;
  }
  if (primeiro === 'help' || primeiro === '--help' || primeiro === '-h') {
    const resto = args.slice(1);
    if (resto.includes('--all')) {
      saidas.stdout(USO);
      return 0;
    }
    const alvo = resto.find((x) => !x.startsWith('-')) ?? resto[0];
    const doComando = alvo === undefined ? undefined : ajudaDoComando(alvo);
    if (alvo !== undefined && doComando === undefined) {
      saidas.stderr(mensagemComandoDesconhecido(alvo));
      return 2;
    }
    saidas.stdout(doComando ?? AJUDA_CURTA);
    return 0;
  }
  // `<comando> --help`: só no fim da linha ou logo depois do comando (em outras posições pode ser valor de opção).
  if (
    primeiro !== undefined &&
    (args[1] === '--help' || args[1] === '-h' || args.at(-1) === '--help' || args.at(-1) === '-h')
  ) {
    const doComando = ajudaDoComando(primeiro);
    if (doComando !== undefined) {
      saidas.stdout(doComando);
      return 0;
    }
  }
  const lido = lerArgumentos(args);
  if (typeof lido === 'string') {
    const doComando = primeiro === undefined ? undefined : ajudaDoComando(primeiro);
    if (doComando !== undefined) {
      saidas.stderr(`ezproof: ${escaparInvisiveis(lido)}.\n${doComando}`);
    } else if (primeiro !== undefined && !primeiro.startsWith('-')) {
      saidas.stderr(mensagemComandoDesconhecido(primeiro));
    } else {
      saidas.stderr(`ezproof: ${escaparInvisiveis(lido)}.\nVeja os comandos com: ezproof --help\n`);
    }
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
    if (ehComandoDeEmpresa(lido)) {
      // Recursos de empresa (ADR-0054): o código vive no pacote privado @ezproof/empresa, carregado só depois do portão.
      const carga = await obterExtensao(deps);
      if (!carga.ok) {
        saidas.stderr(`ezproof: ${carga.mensagem}\n`);
        return naoFalhaSemOPacote(lido) ? 0 : 1;
      }
      resultado = await carga.extensao.executar(lido, {
        criarContexto: deps.criarContexto,
        criarArquivosDe: deps.criarArquivosDe ?? ((p: string) => criarArquivos(resolve(p))),
        relogio: deps.relogio ?? relogioDoSistema,
        harness: lerVersao(),
        avisar: (l) => saidas.stderr(`${l}\n`),
        deps,
      });
      for (const l of resultado.output) saidas.stdout(`${l}\n`);
      for (const l of resultado.erros) saidas.stderr(`${l}\n`);
      return resultado.code;
    }
    if (lido.command === 'evidence' && lido.posicionais[0] === 'verify') {
      const pasta = lido.posicionais[1];
      if (pasta === undefined || lido.posicionais.length !== 2) {
        saidas.stderr('ezproof: uso: ezproof evidence verify <pasta>\n');
        return 2;
      }
      const criar = deps.criarArquivosDe ?? ((p: string) => criarArquivos(resolve(p)));
      const emissor = lido.key
        ? { verificador: criarVerificadorSigstore(), chavePublica: readFileSync(resolve(lido.key), 'utf8') }
        : undefined;
      // A evidência da empresa (vários repositórios) é conferida pelo pacote de empresa, carregado só se a pasta for essa.
      resultado = await verificarEvidencia(await criar(pasta), lido.expect, emissor, async (...p) => {
        const carga = await obterExtensao(deps);
        return carga.ok
          ? carga.extensao.verificarEvidenciaDaEmpresa(...p)
          : { code: 1, output: [], erros: [`Esta pasta é uma evidência da empresa: ${carga.mensagem}`] };
      });
      for (const l of resultado.output) saidas.stdout(`${l}\n`);
      for (const l of resultado.erros) saidas.stderr(`${l}\n`);
      return resultado.code;
    }
    const ctx = await comConferenciaDaEmpresa(await deps.criarContexto(lido.project), lido, deps);
    const semPessoa = await exigirPessoaParaAprovar(lido, ctx, deps);
    if (semPessoa !== undefined) {
      for (const l of semPessoa.erros) saidas.stderr(`${l}\n`);
      return semPessoa.code;
    }
    if (
      (lido.command === 'apply' || lido.command === 'update' || lido.command === 'install') &&
      (await normasNovas(ctx))
    ) {
      const decisao = await (deps.licenca ?? portaoDeLicencaPadrao(deps.licencaDeps)).exigir('pacotes-de-conformidade');
      if (!decisao.ok) {
        saidas.stderr(`${decisao.mensagem}\n`);
        return 1;
      }
      if (decisao.aviso) saidas.stderr(`${decisao.aviso}\n`);
    }
    if (lido.command === 'search' && (await catalogoProprio(ctx))) {
      const decisao = await (deps.licenca ?? portaoDeLicencaPadrao(deps.licencaDeps)).exigir('pacotes-da-empresa');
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
      await servirMcp(ctx, linhas(), saidas.stdout, 'ezproof');
      resultado = { code: 0, output: [], erros: [] };
    } else {
      resultado = await executar(lido, ctx, deps);
    }
  } catch (erro: unknown) {
    saidas.stderr(`ezproof: ${erro instanceof Error ? erro.message : String(erro)}\n`);
    // Hook de pedido que quebra barra o pedido (falha fechada); o de sessão nunca impede abrir (ADR-0058).
    if (lido.command === 'hook' && lido.posicionais[0] === 'ensure') return lido.session === true ? 0 : 2;
    // A guarda de ferramentas falha fechada: erro interno barra a chamada (ADR-0062).
    if (lido.command === 'hook' && lido.posicionais[0] === 'guard') return 2;
    return 1;
  }
  for (const l of resultado.output) saidas.stdout(`${l}\n`);
  for (const l of resultado.erros) saidas.stderr(`${l}\n`);
  // O hook de pedido do Claude Code só barra o pedido com saída 2 (ADR-0058); a sessão nunca é barrada.
  if (lido.command === 'hook' && lido.posicionais[0] === 'ensure' && lido.session !== true && resultado.code !== 0) {
    return 2;
  }
  // A guarda de ferramentas: qualquer recusa sai com 2, o código que o PreToolUse entende como "barrado" (ADR-0062).
  if (lido.command === 'hook' && lido.posicionais[0] === 'guard' && resultado.code !== 0) return 2;
  return resultado.code;
}

const USO_DO_WORKFLOW = [
  'uso: ezproof workflow status [<item>]   (sem item, lista os itens abertos)',
  '     ezproof workflow docs <arquivo>',
  '     ezproof workflow resume | workflow pending',
  '     ezproof workflow clarify <item> [--round <n>]   (nota da spec em specs/<item>/spec.md e perguntas)',
  '     ezproof workflow clarify <item> --domain        (acrescenta perguntas de negócio, opcionais, fora da nota)',
  '     ezproof workflow trace <item>                   (critério AC-n → plano → tarefas → testes)',
  '     ezproof workflow analyze <item> [--base <ref>] [--changed <a,b>]   (spec, plano e tarefas contra o código alterado)',
  '     ezproof workflow principles                     (valida specs/principios.md)',
  '     ezproof workflow suggest "<pedido>"',
  '     ezproof workflow step <item> <E0..E5|G0..G3> <requested|executed|verified|failed|skipped>  (também em português: solicitado, executado, verificado, falhou, ignorado) --agent <id> [--usage <arquivo.json>] [--document <arquivo>] [--evidence <arquivo>] [--mode <light|medium|complex>] [--suggested-mode <modo>]',
];

/** Lembretes (login vencido, envio que falhou) entram antes do `Resumo:`, que continua a última linha. */
export function juntarLembretes(saida: readonly string[], extra: readonly string[]): string[] {
  const i = saida.findLastIndex((l) => l.startsWith('Resumo:'));
  const resumo = i === -1 ? undefined : saida[i];
  const base = i === -1 ? [...saida] : saida.filter((_, k) => k !== i);
  const aviso = `${extra.length} lembrete(s) acima pedem atenção.`;
  if (resumo === undefined) return [...base, ...extra, aviso];
  const sem = resumo.replace(/^Resumo: /, '').replace(/\.$/, '');
  return [
    ...base,
    ...extra,
    sem.startsWith('tudo certo')
      ? `Resumo: o projeto está certo, mas ${aviso}`
      : `Resumo: ${sem}; além disso, ${aviso}`,
  ];
}

/** Diz o que faltou no comando `workflow` digitado, para o erro não ser só a lista de usos. */
export function faltouNoWorkflow(posicionais: readonly string[], agente: string | undefined): string[] {
  const [sub, item, etapa, resultado] = posicionais;
  const comItem = ['status', 'docs', 'clarify', 'trace', 'analyze', 'step'];
  if (sub === undefined) return ['ezproof workflow: informe o que fazer (status, step, resume, suggest...).', ''];
  if (
    !['status', 'docs', 'resume', 'pending', 'clarify', 'trace', 'analyze', 'principles', 'suggest', 'step'].includes(
      sub,
    )
  ) {
    return [`ezproof workflow: subcomando "${escaparInvisiveis(sub)}" não existe.`, ''];
  }
  if (sub === 'suggest')
    return ['ezproof workflow suggest: faltou o pedido. Exemplo: ezproof workflow suggest "adicionar login"', ''];
  if (sub === 'docs' && item === undefined)
    return ['ezproof workflow docs: faltou o arquivo do documento (por exemplo specs/login/spec.md).', ''];
  if (comItem.includes(sub) && item === undefined) {
    return [`ezproof workflow ${sub}: faltou o item (o nome do trabalho, por exemplo "login").`, ''];
  }
  if (sub === 'step') {
    if (etapa === undefined) return ['ezproof workflow step: faltou a etapa (E0..E5 ou G0..G3).', ''];
    if (resultado === undefined) {
      return ['ezproof workflow step: faltou o resultado (requested, executed, verified, failed ou skipped).', ''];
    }
    if (!agente) return ['ezproof workflow step: faltou --agent <id> (quem executou a etapa).', ''];
  }
  return ['ezproof workflow: argumentos sobrando ou combinação inválida.', ''];
}

/** Pergunta no terminal real, só quando há um: stdin e stderr TTY. Senão `undefined` (agente, pipe, CI). */
export function perguntarNoTerminalReal(
  entrada: NodeJS.ReadStream = process.stdin,
  saida: NodeJS.WriteStream = process.stderr,
): PerguntarNoTerminal | undefined {
  if (entrada.isTTY !== true || saida.isTTY !== true) return undefined;
  return (pergunta) =>
    new Promise((resolver) => {
      const rl = createInterface({ input: entrada, output: saida, terminal: true });
      rl.question(pergunta, (linha) => {
        // Resolve antes de fechar: o close() emite 'close' na hora e resolveria como "sem resposta".
        resolver(linha);
        rl.close();
      });
      rl.once('close', () => resolver(undefined));
    });
}

const COMANDOS_QUE_APROVAM: ReadonlySet<string> = new Set(['setup', 'apply', 'update', 'install']);

/** Frase em minúsculas, sem acento e com espaços simples, para comparar a confirmação digitada. */
function normalizarFrase(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Aprovar item de aprovação própria (`--approve`) ou permissão nova (`--accept-permissions`) é decisão de pessoa
 * (ADR-0060): sem terminal real (agente, pipe, CI) ou com ator agente/CI recusa; com terminal, a pessoa digita a frase
 * de confirmação. `--dry-run` não grava nada e passa. Quem já tem a aprovação no lockfile (clone do colega) não usa as flags.
 */
async function exigirPessoaParaAprovar(
  a: Argumentos,
  ctx: Contexto,
  deps: Dependencias,
): Promise<ResultadoDoComando | undefined> {
  if ((a.approve.length === 0 && !a.acceptPermissions) || a.dryRun || !COMANDOS_QUE_APROVAM.has(a.command))
    return undefined;
  const perguntar =
    deps.perguntarNoTerminal === undefined ? perguntarNoTerminalReal() : (deps.perguntarNoTerminal ?? undefined);
  if (perguntar === undefined || ctx.tipoDeAtor !== 'human') {
    return {
      code: 1,
      output: [],
      erros: [
        'ezproof: aprovar permissões ou itens de aprovação própria é decisão de pessoa e precisa de um terminal real (agente, pipe e CI não aprovam).',
        'Abra o PowerShell ou o Windows Terminal, entre na pasta do projeto, rode o mesmo comando e digite a frase de confirmação. Nada foi gravado.',
      ],
    };
  }
  const ids = [...new Set(a.approve)];
  const partes = [...(ids.length > 0 ? [`${ids.length}`] : []), ...(a.acceptPermissions ? ['permissoes'] : [])];
  const frase = `aprovar ${partes.join(' e ')}`;
  const lista = [
    ...ids.map((i) => `\n  - item de aprovação própria: ${escaparInvisiveis(i)}`),
    ...(a.acceptPermissions ? ['\n  - as permissões novas da versão que for resolvida'] : []),
  ].join('');
  const resposta = await perguntar(
    `Você vai aprovar:${lista}\nConfira com \`ezproof plan --details\`. Para aprovar, digite "${frase}": `,
  );
  if (resposta === undefined || normalizarFrase(resposta) !== frase) {
    return { code: 1, output: [], erros: ['ezproof: aprovação não confirmada. Nada foi gravado.'] };
  }
  return undefined;
}

async function executarWorkflow(a: Argumentos, ctx: Contexto, deps?: Dependencias): Promise<ResultadoDoComando> {
  const [sub, item, etapa, resultado] = a.posicionais;
  if (sub === 'status' && item !== undefined && a.posicionais.length === 2) return statusDoWorkflow(ctx, item);
  if (sub === 'docs' && item !== undefined && a.posicionais.length === 2) return verificarDocumento(ctx, item);
  if (sub === 'clarify' && item !== undefined && a.posicionais.length === 2)
    return clarificarSpec(ctx, item, a.round, a.domain);
  if (sub === 'principles' && a.posicionais.length === 1) return verificarPrincipios(ctx);
  if (sub === 'analyze' && item !== undefined && a.posicionais.length === 2) {
    let alterados: readonly string[];
    try {
      if (a.changed !== undefined) alterados = a.changed;
      else if (ctx.arquivosAlterados === undefined)
        throw new Error('informe --changed <arquivos separados por vírgula>');
      else alterados = await ctx.arquivosAlterados(a.base);
    } catch (erro: unknown) {
      return {
        code: 1,
        output: [],
        erros: [`workflow analyze: ${erro instanceof Error ? erro.message : String(erro)}`],
      };
    }
    const analise = await analisarItem(ctx, item, alterados);
    if (!a.record) {
      if (a.prUrl !== undefined || a.boardItems !== undefined) {
        return {
          code: 1,
          output: analise.output,
          erros: [...analise.erros, '--pr e --board-items só valem junto com --record.'],
        };
      }
      return analise;
    }
    if (a.changed !== undefined) {
      return {
        code: 1,
        output: analise.output,
        erros: [...analise.erros, '--record usa o git; não combine com --changed.'],
      };
    }
    const ficha = await gravarFicha(ctx, {
      item,
      trigger: 'analyze',
      ...(a.base ? { base: a.base } : {}),
      ...(a.prUrl ? { pr: a.prUrl } : {}),
      ...(a.boardItems ? { itensDoBoard: a.boardItems } : {}),
    });
    return {
      code: analise.code === 0 && ficha.code === 0 ? 0 : 1,
      output: [...analise.output, ...ficha.output],
      erros: [...analise.erros, ...ficha.erros],
    };
  }
  if (a.record) return { code: 1, output: [], erros: ['--record só vale em: workflow analyze <item>'] };
  if (a.prUrl !== undefined || a.boardItems !== undefined) {
    return {
      code: 1,
      output: [],
      erros: ['--pr e --board-items só valem junto com: workflow analyze <item> --record'],
    };
  }
  if (sub === 'trace' && item !== undefined && a.posicionais.length === 2) return rastrearSpec(ctx, item);
  if (sub === 'resume' && a.posicionais.length === 1) return retomarWorkflow(ctx);
  if (sub === 'pending' && a.posicionais.length === 1) return aguardandoVoce(ctx);
  if (sub === 'suggest' && a.posicionais.length >= 2)
    return Promise.resolve(sugerirModoDoWorkflow(a.posicionais.slice(1).join(' ')));
  if (sub === 'step' && item !== undefined && etapa !== undefined && resultado !== undefined && a.agent) {
    const perguntar =
      deps?.perguntarNoTerminal === undefined ? perguntarNoTerminalReal() : (deps.perguntarNoTerminal ?? undefined);
    const o: OpcoesDeEtapa = {
      item,
      step: etapa,
      result: normalizarResultado(resultado),
      agent: a.agent,
      ...(a.usage ? { consumoArquivo: a.usage } : {}),
      ...(a.document ? { document: a.document } : {}),
      ...(a.evidence ? { evidence: a.evidence } : {}),
      ...(a.mode ? { mode: a.mode } : {}),
      ...(a.suggestedMode ? { suggestedMode: a.suggestedMode } : {}),
    };
    const d = deps ?? {};
    if (a.withKey) {
      const carga = await obterExtensao(d);
      if (!carga.ok) return { code: 1, output: [], erros: [carga.mensagem] };
      return carga.extensao.envioAutomatico(ctx, o, await carga.extensao.aprovarGateComChave(ctx, o, d), d);
    }
    const gravado = await registrarEtapaPelaCli(ctx, o, perguntar);
    // Envio ao hub depois do G3: só carrega o pacote quem configurou o hub; se ele não carrega, avisa em vez de calar.
    const cfg = await extensaoSeConfigurada(ctx, d);
    if (cfg?.carga.ok) return cfg.carga.extensao.envioAutomatico(ctx, o, gravado, d);
    return cfg?.aviso ? { ...gravado, erros: [...gravado.erros, cfg.aviso] } : gravado;
  }
  // Sem item, `status` lista os itens abertos (mesma visão do `resume`).
  if (sub === 'status' && item === undefined && a.posicionais.length === 1) return retomarWorkflow(ctx);
  return { code: 1, output: [], erros: [...faltouNoWorkflow(a.posicionais, a.agent), ...USO_DO_WORKFLOW] };
}

const USO_DO_CONHECIMENTO = [
  'uso: ezproof knowledge index',
  '     ezproof knowledge search <query> [--limit <n>]',
  '     ezproof knowledge map [folder]',
  '     ezproof knowledge catalog [--kind <tipo>]',
  '     ezproof knowledge evaluate [--export]',
  '     ezproof knowledge questions [--dry-run]',
  '     ezproof knowledge serve',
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
  'uso: ezproof audit repair [--dry-run]',
  '     ezproof audit ship [--hub <clone-do-hub> --repo <nome> [--push]] [--dry-run]   (sem --hub: .harness/audit-hub.json)',
  '     ezproof audit sync [--dry-run]   (envia o que falta quando "auto" é "always"; usado pelos hooks de sessão)',
  '     ezproof audit archive [--hub <clone-do-hub> --repo <nome>] [--dry-run]',
  '     ezproof audit approvals [--keys <approver-keys.json do hub>]',
];

async function executarAuditoria(a: Argumentos, ctx: Contexto, _deps: Dependencias): Promise<ResultadoDoComando> {
  const [sub] = a.posicionais;
  if (sub === 'repair' && !a.hub && !a.repo) return repararLog(ctx, { dryRun: a.dryRun });
  return { code: 1, output: [], erros: USO_DA_AUDITORIA };
}

const USO_DO_WORKSPACE = [
  'uso: ezproof workspace init <nome>',
  '     ezproof workspace add <repo> <caminho-relativo> [--role <papel>] [--description <texto>]',
  '     ezproof workspace list | status | validate | context',
  '     ezproof workspace evidence [--from AAAA-MM-DD] [--to AAAA-MM-DD]',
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

/** Assina com a chave da empresa (EZPROOF_SIGNING_KEY) pelo pacote de empresa; sem ele, recusa com a explicação. */
async function assinadorDeEvidencia(deps: Dependencias): Promise<NonNullable<OpcoesDeEvidencia['assinador']>> {
  const carga = await obterExtensao(deps);
  if (!carga.ok) throw new Error(carga.mensagem);
  const chave = process.env[VARIAVEL_DA_CHAVE] ?? '';
  return { assinar: (hash) => carga.extensao.assinarEvidencia(chave, hash) };
}

async function evidenciaPelaCli(a: Argumentos, ctx: Contexto, deps: Dependencias): Promise<ResultadoDoComando> {
  if (a.posicionais.length !== 0) {
    return {
      code: 1,
      output: [],
      erros: ['uso: ezproof evidence [--from ..] [--to ..] [--output <pasta>] | evidence verify <pasta>'],
    };
  }
  if (a.main !== undefined && !a.reconcile) {
    return { code: 1, output: [], erros: ['--main só vale junto com --reconcile.'] };
  }
  return gerarEvidencia(ctx, {
    dryRun: a.dryRun,
    ...(a.sign ? { assinador: await assinadorDeEvidencia(deps) } : {}),
    ...(a.from ? { from: a.from } : {}),
    ...(a.to ? { to: a.to } : {}),
    ...(a.output ? { output: a.output } : {}),
    redactPaths: a.redactPaths,
    reconcile: a.reconcile,
    ...(a.main ? { main: a.main } : {}),
  });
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
    case 'explain':
      return Promise.resolve(explicar(a.posicionais[0]));
    case 'plan':
      return planejar(ctx, { details: a.details });
    case 'doctor':
      return diagnosticar(ctx).then(async (r) => {
        const extra = await lembretes(ctx, deps.pastaDoEstado, deps);
        return extra.length > 0 ? { ...r, output: juntarLembretes(r.output, extra) } : r;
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
      return evidenciaPelaCli(a, ctx, deps);
    case 'workspace':
      return executarWorkspace(a, ctx, deps);
    case 'hub':
    case 'login':
    case 'approver':
      // Despachados antes, pelo pacote de empresa (ehComandoDeEmpresa); aqui só para o switch ser exaustivo.
      return Promise.resolve({ code: 1, output: [], erros: ['comando de empresa não despachado'] });
    case 'matrix':
      return matrizPublica(ctx);
    case 'package':
      return comandoDePacote(ctx, a);
    case 'board':
      return comandoDeBoard(ctx, a, deps);
    case 'license':
      return executarLicenca(a, deps.licencaDeps);
    case 'learn':
      return a.posicionais[0] === 'accept' || a.posicionais[0] === 'reject'
        ? decidirProposta(ctx, a.posicionais[0], a.posicionais[1])
        : a.posicionais.length === 0
          ? proporAprendizado(ctx, { dryRun: a.dryRun })
          : Promise.resolve({ code: 1, output: [], erros: ['uso: ezproof learn [accept|reject <id>]'] });
    case 'curate':
      return curarTraces(ctx, { dryRun: a.dryRun });
    case 'state':
      return gravarEstado(ctx, a.dryRun);
    case 'verify':
      return verificar(ctx, a.posicionais[0]);
    case 'usage':
      return gravarConsumoDoTranscript(ctx, a.posicionais[0], a.output, a.dryRun);
    case 'profile':
      if (a.posicionais[0] === 'check') return conferirFichaDoProjeto(ctx);
      if (a.posicionais[0] !== undefined && a.posicionais[0] !== 'ask')
        return Promise.resolve({
          code: 1,
          output: [],
          erros: ['uso: ezproof profile [check | ask] [--scale <txt> ...]'],
        });
      return gerarFicha(ctx, {
        dryRun: a.dryRun,
        respostas: a.respostasDaFicha,
        interativo: a.posicionais[0] === 'ask',
        perguntar:
          deps.perguntarNoTerminal === undefined ? perguntarNoTerminalReal() : (deps.perguntarNoTerminal ?? undefined),
      });
    case 'mcp':
      return Promise.resolve({ code: 1, output: [], erros: ['uso: ezproof mcp serve'] });
    case 'setup':
      return configurarProjeto(ctx, {
        with: a.with ?? [],
        approve: a.approve,
        acceptPermissions: a.acceptPermissions,
        dryRun: a.dryRun,
        ...(a.environments ? { environments: a.environments } : {}),
      });
    case 'hook':
      if (a.posicionais[0] === 'guard') {
        const ambiente = ambienteDaGuarda(a.posicionais[1]);
        // Falha fechada: IA que a guarda não conhece barra (o lançador só passa nomes que o ezproof gerou).
        if (ambiente === undefined)
          return Promise.resolve({
            code: 1,
            output: [],
            erros: ['ezproof guard: IA desconhecida; barrado (falha fechada).'],
          });
        return (deps.lerEntrada ?? lerStdinDaGuarda)().then((e) => executarGuarda(ctx, e, ambiente));
      }
      return a.posicionais[0] === 'ensure'
        ? executarHookDePacotes(ctx, a.session === true)
        : executarHookDeSessao(a.posicionais[0], ctx, deps);
    case 'install':
      return garantirPacotes(ctx, {
        baixar: true,
        dryRun: a.dryRun,
        force: a.force,
        acceptPermissions: a.acceptPermissions,
      });
    case 'ensure':
      return garantirPacotes(ctx, { baixar: false, dryRun: false, force: false, acceptPermissions: false });
    case 'rollback':
      return voltarVersao(ctx, {
        nome: a.posicionais[0] ?? '',
        ...(a.to ? { para: a.to } : {}),
        dryRun: a.dryRun,
        force: a.force,
        acceptPermissions: a.acceptPermissions,
      });
    case 'migrate':
      return migrar(ctx, { dryRun: a.dryRun });
    case 'uninstall':
      return desinstalar(
        ctx,
        { dryRun: a.dryRun },
        deps.perguntarNoTerminal === undefined ? perguntarNoTerminalReal() : (deps.perguntarNoTerminal ?? undefined),
      );
    case 'import':
      return importar(ctx, {
        dryRun: a.dryRun,
        ...(a.package ? { package: a.package } : {}),
        ...(a.output ? { output: a.output } : {}),
      });
  }
}
