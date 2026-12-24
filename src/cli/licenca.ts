// Comandos de licença (`ezproof license ...`) e o portão dos recursos pagos (ADR-0053). Só compõe: formato e decisão
// ficam em src/core/licenca; arquivo, máquina e rede ficam em src/plataforma/licenca.ts.
import { hostname } from 'node:os';
import {
  type ChavePublicaDaLicenca,
  CHAVES_PUBLICAS_DA_LICENCA,
  type DadosDaLicenca,
  type DecisaoDoPortao,
  avaliarLicenca,
  decidirPortao,
  impressaoDaMaquina,
  lerLicenca,
  type Contexto,
  type Recurso,
  type ResultadoDoComando,
} from '../core/index.js';
import { CAMINHO_DA_CONFIGURACAO, CAMINHO_DO_LOCKFILE } from '../core/comandos/base.js';
import {
  apagarArquivoDaLicenca,
  type ArquivoDaLicenca,
  type ChamarServidorDeLicencas,
  chamarServidorDeLicencas,
  gravarArquivoDaLicenca,
  identificadorDaMaquina,
  lerArquivoDaLicenca,
  pastaDoEzProof,
} from '../plataforma/licenca.js';
import { canonizarRepositorio } from '../core/configuracao/origem.js';
import { validarConfiguracao } from '../core/configuracao/configuracao.js';
import { CATALOGO_OFICIAL } from '../core/comandos/setup.js';
import type { Argumentos } from './args.js';

/** Endereço do servidor de licenças de fábrica. Vazio até o domínio existir; `--server` ou EZPROOF_LICENSE_SERVER vencem. */
export const SERVIDOR_DE_LICENCAS_PADRAO = '';
/** Começa a tentar renovar quando faltam este tanto de dias (ou já está em tolerância). */
export const RENOVAR_COM_ATE_DIAS = 10;
const ENTRE_TENTATIVAS_MS = 6 * 3_600_000;
const ESPERA_MAXIMA_DA_RENOVACAO_MS = 3000;

export interface PortaDeLicenca {
  /** Decide se o recurso pago pode rodar agora. Renova em segundo plano quando está perto de vencer. */
  readonly exigir: (recurso: Recurso) => Promise<DecisaoDoPortao>;
}

export interface DependenciasDeLicenca {
  readonly pasta?: string;
  readonly agora?: () => Date;
  readonly maquina?: () => Promise<string>;
  readonly chamar?: ChamarServidorDeLicencas;
  readonly chaves?: readonly ChavePublicaDaLicenca[];
  readonly env?: NodeJS.ProcessEnv;
  readonly nomeDaMaquina?: string;
}

interface Resolvidas {
  readonly pasta: string;
  readonly agora: () => Date;
  readonly maquina: () => Promise<string>;
  readonly chamar: ChamarServidorDeLicencas;
  readonly chaves: readonly ChavePublicaDaLicenca[];
  readonly env: NodeJS.ProcessEnv;
  readonly nomeDaMaquina: string;
}

function resolver(d: DependenciasDeLicenca = {}): Resolvidas {
  const env = d.env ?? process.env;
  const pasta = d.pasta ?? pastaDoEzProof(env);
  return {
    pasta,
    agora: d.agora ?? (() => new Date()),
    maquina: d.maquina ?? (async () => impressaoDaMaquina(await identificadorDaMaquina(pasta))),
    chamar: d.chamar ?? chamarServidorDeLicencas,
    chaves: d.chaves ?? CHAVES_PUBLICAS_DA_LICENCA,
    env,
    nomeDaMaquina: d.nomeDaMaquina ?? hostname().slice(0, 100),
  };
}

type Carregada =
  | { readonly ok: true; readonly arquivo: ArquivoDaLicenca; readonly dados: DadosDaLicenca }
  | { readonly ok: false; readonly motivo?: string };

async function carregar(r: Resolvidas): Promise<Carregada> {
  const arquivo = await lerArquivoDaLicenca(r.pasta);
  if (arquivo === undefined) return { ok: false };
  const lida = lerLicenca(arquivo.token, r.chaves);
  return lida.ok ? { ok: true, arquivo, dados: lida.dados } : { ok: false, motivo: lida.motivo };
}

function mensagemDoServidor(corpo: unknown, padrao: string): string {
  if (typeof corpo === 'object' && corpo !== null && 'erro' in corpo && typeof corpo.erro === 'string') {
    // O texto vem do servidor (que pode ser falso): sem caracteres de controle, para não injetar sequências no terminal.
    return Array.from(corpo.erro.slice(0, 300))
      .filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127)
      .join('');
  }
  return padrao;
}

function falha(...erros: string[]): ResultadoDoComando {
  return { code: 1, output: [], erros };
}

/** Pede ao servidor uma licença nova para a mesma máquina; grava só se a assinatura e a máquina conferem. */
async function renovarComServidor(
  r: Resolvidas,
  atual: { readonly arquivo: ArquivoDaLicenca; readonly dados: DadosDaLicenca },
): Promise<{ readonly ok: true; readonly dados: DadosDaLicenca } | { readonly ok: false; readonly erro: string }> {
  const agora = r.agora().toISOString();
  await gravarArquivoDaLicenca(r.pasta, { ...atual.arquivo, ultimaTentativaEm: agora });
  let resposta: Awaited<ReturnType<ChamarServidorDeLicencas>>;
  try {
    resposta = await r.chamar(atual.arquivo.servidor, '/v1/renew', { licenca: atual.arquivo.token });
  } catch (e: unknown) {
    return {
      ok: false,
      erro: `sem contato com o servidor de licenças (${e instanceof Error ? e.message : String(e)})`,
    };
  }
  const token =
    typeof resposta.corpo === 'object' && resposta.corpo !== null && 'licenca' in resposta.corpo
      ? resposta.corpo.licenca
      : undefined;
  if (resposta.status !== 200 || typeof token !== 'string') {
    return {
      ok: false,
      erro: mensagemDoServidor(resposta.corpo, `o servidor recusou a renovação (HTTP ${resposta.status})`),
    };
  }
  const lida = lerLicenca(token, r.chaves);
  if (!lida.ok) return { ok: false, erro: `o servidor devolveu uma licença que não confere: ${lida.motivo}` };
  if (lida.dados.maquina !== atual.dados.maquina)
    return { ok: false, erro: 'o servidor devolveu licença de outra máquina' };
  await gravarArquivoDaLicenca(r.pasta, { token, servidor: atual.arquivo.servidor, ultimoVistoEm: agora });
  return { ok: true, dados: lida.dados };
}

async function comPrazo<T>(promessa: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const espera = new Promise<undefined>((ok) => {
    timer = setTimeout(() => ok(undefined), ms);
    timer.unref();
  });
  try {
    return await Promise.race([promessa, espera]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Portão real: lê a licença do disco, confere offline e, perto do fim, tenta renovar sem travar o comando. */
export function criarPortaoDeLicenca(deps: DependenciasDeLicenca = {}): PortaDeLicenca {
  const r = resolver(deps);
  return {
    exigir: async (recurso) => {
      const carregada = await carregar(r);
      if (!carregada.ok) return decidirPortao(recurso, undefined, carregada.motivo);
      const maquina = await r.maquina();
      let { dados } = carregada;
      let avaliacao = avaliarLicenca(dados, {
        agora: r.agora(),
        maquina,
        ultimoVistoEm: carregada.arquivo.ultimoVistoEm,
      });
      const perto =
        avaliacao.estado === 'tolerancia' ||
        (avaliacao.estado === 'valida' && avaliacao.diasRestantes <= RENOVAR_COM_ATE_DIAS);
      const ultima =
        carregada.arquivo.ultimaTentativaEm === undefined
          ? Number.NaN
          : Date.parse(carregada.arquivo.ultimaTentativaEm);
      const podeTentar =
        Number.isNaN(ultima) || r.agora().getTime() - ultima >= ENTRE_TENTATIVAS_MS || ultima > r.agora().getTime();
      if (perto && podeTentar) {
        const nova = await comPrazo(renovarComServidor(r, carregada), ESPERA_MAXIMA_DA_RENOVACAO_MS).catch(
          () => undefined,
        );
        if (nova?.ok) {
          dados = nova.dados;
          avaliacao = avaliarLicenca(dados, { agora: r.agora(), maquina });
        }
      }
      if (avaliacao.estado === 'valida' || avaliacao.estado === 'tolerancia') {
        // Guarda a maior data vista: voltar o relógio para ganhar tempo é detectado (avaliarLicenca).
        const visto = carregada.arquivo.ultimoVistoEm;
        const agora = r.agora().toISOString();
        if (visto === undefined || Date.parse(agora) > Date.parse(visto)) {
          const atual = await lerArquivoDaLicenca(r.pasta);
          if (atual) await gravarArquivoDaLicenca(r.pasta, { ...atual, ultimoVistoEm: agora }).catch(() => undefined);
        }
      }
      return decidirPortao(recurso, { dados, avaliacao });
    },
  };
}

let portaoPadrao: PortaDeLicenca | undefined;
/** Portão com as dependências reais, criado uma vez. */
export function portaoDeLicencaPadrao(deps?: DependenciasDeLicenca): PortaDeLicenca {
  if (deps !== undefined) return criarPortaoDeLicenca(deps);
  portaoPadrao ??= criarPortaoDeLicenca();
  return portaoPadrao;
}

const PACOTES_DE_CONFORMIDADE = [
  'policy-owasp-agentic',
  'policy-iso27001',
  'policy-soc2',
  'policy-lgpd',
  'policy-bacen',
];

/** `add https://github.com/<dono>/policy-iso27001`, `add local:../policy-soc2` ou o nome puro. */
export function ehPacoteDeConformidade(texto: string): boolean {
  const ultimo = texto
    .replace(/[\\/]+$/, '')
    .split(/[\\/:]/)
    .pop()
    ?.replace(/\.git$/i, '')
    .toLowerCase();
  return ultimo !== undefined && PACOTES_DE_CONFORMIDADE.includes(ultimo);
}

const SUBCOMANDOS_PAGOS_DO_HUB = ['init', 'add', 'dashboard', 'serve', 'token', 'fetch', 'setup'];

/**
 * Pacotes de norma que o `apply`/`update` vão adquirir agora: citados na configuração e ainda fora do lockfile.
 * Quem já os tem instalados segue usando (o portão é na aquisição, ADR-0053). Reconhece pelo nome, não por fork.
 */
export async function normasNovas(ctx: Contexto): Promise<boolean> {
  const ler = async (c: string) => (await ctx.arquivos.read(c).catch(() => undefined)) ?? '';
  const config = await ler(CAMINHO_DA_CONFIGURACAO);
  const trava = await ler(CAMINHO_DO_LOCKFILE);
  const nomes = (t: string) =>
    new Set((t.match(/policy-(?:owasp-agentic|iso27001|soc2|lgpd|bacen)/gi) ?? []).map((n) => n.toLowerCase()));
  const noLock = nomes(trava);
  return [...nomes(config)].some((n) => !noLock.has(n));
}

/** O projeto fixou um catálogo que não é o oficial (o da empresa): pesquisar nele é compartilhar pacotes (ADR-0054). */
export async function catalogoProprio(ctx: Contexto): Promise<boolean> {
  const texto = (await ctx.arquivos.read(CAMINHO_DA_CONFIGURACAO).catch(() => undefined)) ?? '';
  const lido = validarConfiguracao(texto);
  const catalogo = lido.ok ? lido.valor.catalog : undefined;
  return catalogo !== undefined && catalogo.repository !== canonizarRepositorio(CATALOGO_OFICIAL.repository);
}

/** Qual recurso pago o comando usa, se algum. Função pura: só olha os argumentos. */
export function recursoExigido(a: Argumentos): Recurso | undefined {
  const [sub] = a.posicionais;
  switch (a.command) {
    case 'hub':
      // Conferir o que já existe (status, verify, evidence) é grátis: o auditor e o CI do hub não pagam para ler.
      return sub !== undefined && SUBCOMANDOS_PAGOS_DO_HUB.includes(sub) ? 'hub' : undefined;
    case 'audit':
      // `audit sync` fica de fora: sem licença o envio automático só avisa (enviarAutomaticamente), nunca falha.
      return sub === 'ship' || sub === 'archive' ? 'hub' : undefined;
    case 'login':
      return sub === undefined ? 'oidc' : undefined;
    case 'approver':
      return sub === 'enroll' ? 'chave-externa' : undefined;
    case 'evidence':
      return a.sign && sub !== 'verify' ? 'relatorio-assinado' : undefined;
    case 'package':
      // Compartilhar pacote na empresa: assinar com a chave da empresa (ADR-0054). Criar, conferir e usar é grátis.
      // Enviar para a fila de aprovação do hub (ADR-0065) é recurso do hub.
      return sub === 'sign' ? 'pacotes-da-empresa' : sub === 'submit' ? 'hub' : undefined;
    case 'add':
      return a.posicionais.some(ehPacoteDeConformidade) ? 'pacotes-de-conformidade' : undefined;
    case 'setup':
      return a.with?.some(ehPacoteDeConformidade) ? 'pacotes-de-conformidade' : undefined;
    default:
      return undefined;
  }
}

function dataLegivel(iso: string): string {
  return iso.slice(0, 10);
}

async function ativar(a: Argumentos, r: Resolvidas): Promise<ResultadoDoComando> {
  const existente = await lerArquivoDaLicenca(r.pasta);
  const servidor =
    a.licenseServer ?? r.env.EZPROOF_LICENSE_SERVER ?? existente?.servidor ?? SERVIDOR_DE_LICENCAS_PADRAO;
  const codigo = a.code ?? r.env.EZPROOF_LICENSE_CODE;
  if (!servidor)
    return falha('informe o servidor: ezproof license activate --server https://<endereço-do-servidor-de-licenças>');
  if (!codigo)
    return falha('informe o código da conta na variável EZPROOF_LICENSE_CODE (evita ficar no histórico do terminal).');
  const maquina = await r.maquina();
  let resposta: Awaited<ReturnType<ChamarServidorDeLicencas>>;
  try {
    resposta = await r.chamar(servidor, '/v1/activate', { codigo, maquina, nome: r.nomeDaMaquina });
  } catch (e: unknown) {
    return falha(`sem contato com o servidor de licenças: ${e instanceof Error ? e.message : String(e)}`);
  }
  const token =
    typeof resposta.corpo === 'object' && resposta.corpo !== null && 'licenca' in resposta.corpo
      ? resposta.corpo.licenca
      : undefined;
  if (resposta.status !== 200 || typeof token !== 'string') {
    return falha(mensagemDoServidor(resposta.corpo, `o servidor recusou a ativação (HTTP ${resposta.status})`));
  }
  const lida = lerLicenca(token, r.chaves);
  if (!lida.ok) return falha(`o servidor devolveu uma licença que não confere: ${lida.motivo}`);
  if (lida.dados.maquina !== maquina) return falha('o servidor devolveu licença de outra máquina; nada foi gravado.');
  await gravarArquivoDaLicenca(r.pasta, { token, servidor, ultimoVistoEm: r.agora().toISOString() });
  return {
    code: 0,
    output: [
      `licença ativada: plano ${lida.dados.plano}, válida até ${dataLegivel(lida.dados.expiraEm)}.`,
      `recursos: ${lida.dados.recursos.join(', ')}.`,
      'ela renova sozinha em segundo plano enquanto o pagamento estiver em dia.',
    ],
    erros: [],
  };
}

async function status(r: Resolvidas): Promise<ResultadoDoComando> {
  const c = await carregar(r);
  if (!c.ok) {
    return {
      code: 0,
      output: [
        'sem licença ativa: o núcleo do ezproof segue grátis; os recursos de empresa estão parados.',
        ...(c.motivo ? [`motivo: ${c.motivo}`] : []),
      ],
      erros: [],
    };
  }
  const a = avaliarLicenca(c.dados, {
    agora: r.agora(),
    maquina: await r.maquina(),
    ultimoVistoEm: c.arquivo.ultimoVistoEm,
  });
  const rotulo: Record<typeof a.estado, string> = {
    valida: `válida (faltam ${a.diasRestantes} dia(s))`,
    tolerancia: `vencida, em tolerância (mais ${a.diasRestantes} dia(s))`,
    expirada: 'vencida',
    invalida: `inválida: ${a.motivo ?? ''}`,
  };
  return {
    code: a.estado === 'valida' || a.estado === 'tolerancia' ? 0 : 1,
    output: [
      `licença: ${rotulo[a.estado]}`,
      `plano: ${c.dados.plano}; cliente: ${c.dados.cliente}`,
      `válida até: ${dataLegivel(c.dados.expiraEm)} (tolerância de ${c.dados.toleranciaDias} dia(s))`,
      `recursos: ${c.dados.recursos.join(', ')}`,
      `servidor: ${c.arquivo.servidor}`,
    ],
    erros: [],
  };
}

async function renovar(r: Resolvidas): Promise<ResultadoDoComando> {
  const c = await carregar(r);
  if (!c.ok) return falha(c.motivo ?? 'sem licença ativa: rode "ezproof license activate".');
  const nova = await renovarComServidor(r, c);
  if (!nova.ok) return falha(nova.erro);
  return { code: 0, output: [`licença renovada: válida até ${dataLegivel(nova.dados.expiraEm)}.`], erros: [] };
}

async function desativar(a: Argumentos, r: Resolvidas): Promise<ResultadoDoComando> {
  const arquivo = await lerArquivoDaLicenca(r.pasta);
  if (arquivo === undefined) return { code: 0, output: ['nenhuma licença ativa nesta máquina.'], erros: [] };
  let liberada = false;
  let motivo = '';
  try {
    const resposta = await r.chamar(arquivo.servidor, '/v1/deactivate', { licenca: arquivo.token });
    liberada = resposta.status === 200;
    if (!liberada) motivo = mensagemDoServidor(resposta.corpo, `HTTP ${resposta.status}`);
  } catch (e: unknown) {
    motivo = e instanceof Error ? e.message : String(e);
  }
  if (!liberada && !a.force) {
    return falha(
      `o servidor não liberou a vaga (${motivo}); a licença continua aqui para você não perder a ativação.`,
      'sem internet e quer tirar mesmo assim? use --force (a vaga só volta quando o suporte liberar).',
    );
  }
  await apagarArquivoDaLicenca(r.pasta);
  return {
    code: 0,
    output: [
      liberada
        ? 'licença desativada e vaga devolvida ao servidor.'
        : 'licença removida só desta máquina (a vaga continua ocupada no servidor).',
    ],
    erros: [],
  };
}

export const USO_DA_LICENCA = [
  'uso: ezproof license activate [--server <https://...>] [--code <código>]   (código também em EZPROOF_LICENSE_CODE)',
  '     ezproof license status | renew | deactivate [--force]',
];

export async function executarLicenca(a: Argumentos, deps: DependenciasDeLicenca = {}): Promise<ResultadoDoComando> {
  const r = resolver(deps);
  const [sub] = a.posicionais;
  if (a.posicionais.length === 1) {
    if (sub === 'activate') return ativar(a, r);
    if (sub === 'status') return status(r);
    if (sub === 'renew') return renovar(r);
    if (sub === 'deactivate') return desativar(a, r);
  }
  return falha(...USO_DA_LICENCA);
}

/** Resposta padrão quando o portão nega. Os avisos de tolerância vão para o stderr, uma linha. */
export function negar(decisao: Extract<DecisaoDoPortao, { ok: false }>): ResultadoDoComando {
  return { code: 1, output: [], erros: [decisao.mensagem] };
}
