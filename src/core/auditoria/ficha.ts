// Ficha de mudança (ADR-0068): tipos e funções puras do evento `change`. Sem I/O. A ficha liga uma mudança entregue
// (commit, arquivos, linhas), o que foi combinado (plano), os achados da análise de coerência e as aprovações do log.
// Nunca leva código, diff nem mensagem de commit. Todo texto que vem de fora (caminho, autor, título de item do board)
// passa por `limparTexto`/`caminhoSeguro` antes de virar campo: o filtro de segredos recusa o evento inteiro, e uma
// ficha perdida por causa de um nome de arquivo hostil seria pior do que ocultar o nome.
import { createHash } from 'node:crypto';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { hashCanonico } from './canonico.js';
import type { BOARDS_DA_FICHA, ORIGENS_DA_FICHA, REGRAS_DA_ANALISE, STATUS_DE_ARQUIVO } from './schema.js';
import { LIMITES_DA_AUDITORIA } from './schema.js';
import { pareceSegredo } from './segredos.js';

/** Destino do hub (ADR-0051): a existência dele diz que a empresa envia a auditoria. */
export const CAMINHO_DO_DESTINO_DO_HUB = '.harness/audit-hub.json';

export const LIMITES_DA_FICHA = {
  arquivos: 400,
  commits: 200,
  planejados: 200,
  achados: 100,
  caminhosPorAchado: 20,
  itensDeBoard: 20,
  historicoDoItem: 50,
  caminho: 300,
  ligacoes: 100,
} as const;

/** A ref pedida não existe (diferente de falha do git): só nesse caso o relatório tenta a próxima candidata. */
export class RefInexistente extends Error {}

export interface CommitDaFicha {
  readonly hash: string;
  readonly author: string;
  /** sha256 do e-mail em minúsculas (o e-mail não entra na ficha); compara com o ator da aprovação. */
  readonly authorKey?: string;
  readonly at: string;
}

export interface ArquivoDaFicha {
  readonly path: string;
  readonly status: (typeof STATUS_DE_ARQUIVO)[number];
  readonly added: number;
  readonly deleted: number;
  readonly binary?: boolean;
  readonly blob?: string;
  readonly inPlan: boolean;
}

export interface AchadoDaFicha {
  readonly rule: (typeof REGRAS_DA_ANALISE)[number];
  readonly severity: 'erro' | 'aviso';
  readonly paths: readonly string[];
}

export interface ItemDeBoardDaFicha {
  readonly id: string;
  readonly board: (typeof BOARDS_DA_FICHA)[number];
  readonly url: string;
  readonly kind: string;
  readonly title: string;
  readonly status: string;
  readonly summary?: string;
  readonly history: readonly { readonly status: string; readonly at: string }[];
  readonly capturedAt: string;
}

export interface DadosDaFicha {
  readonly item: string;
  readonly trigger: (typeof ORIGENS_DA_FICHA)[number];
  readonly baseRef: string;
  readonly baseCommit: string;
  readonly headCommit: string;
  readonly headTree: string;
  readonly dirtyFiles: number;
  readonly commits: { readonly total: number; readonly items: readonly CommitDaFicha[] };
  readonly files: {
    readonly total: number;
    readonly added: number;
    readonly deleted: number;
    readonly digest: string;
    readonly items: readonly ArquivoDaFicha[];
  };
  readonly planned: readonly string[];
  readonly findings: readonly AchadoDaFicha[];
  readonly spec?: {
    readonly spec: string;
    readonly plan: string;
    readonly tasks: string;
    readonly criteria: number;
  };
  readonly omitted?: {
    readonly planned?: number;
    readonly findings?: number;
    readonly commits?: number;
    readonly files?: number;
    readonly links?: number;
  };
  readonly links: { readonly verifications: readonly number[]; readonly reviews: readonly number[] };
  readonly pr?: { readonly url: string; readonly number?: number };
  readonly approval?: { readonly seq: number; readonly headCommit: string };
  readonly boardItems?: readonly ItemDeBoardDaFicha[];
}

const sha256 = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');
const HASH_DE_CAMINHO = /^sha256:[0-9a-f]{64}$/;

/** Chave do autor: sha256 do e-mail em minúsculas. O e-mail é lido em memória e nunca vai para a ficha. */
export const chaveDoAutor = (email: string): string => `sha256:${sha256(email.trim().toLowerCase())}`;

/** `sha256:<hex>` do caminho em UTF-8; é o que o relatório com `--redact-paths` mostra no lugar do nome. */
export const hashDoCaminho = (caminho: string): string => `sha256:${sha256(caminho)}`;
export const ehHashDeCaminho = (valor: string): boolean => HASH_DE_CAMINHO.test(valor);
/** Valor do caminho para o hash do evento: o caminho claro vira o hash dele; quem já é hash fica como está. */
const paraOHash = (valor: string): string => (ehHashDeCaminho(valor) ? valor : hashDoCaminho(valor));

type Objeto = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Troca cada caminho do `data` da ficha por `f` (o hash dele, ou o próprio valor). Os campos de caminho são
 * `files.items[].path`, `planned[]` e `findings[].paths[]`. Defensivo: dado fora da forma passa como veio, porque a
 * forma é conferida pelo schema.
 */
export function mapearCaminhos(data: Objeto, f: (caminho: string) => string): Objeto {
  const mapa = (v: unknown): unknown => (typeof v === 'string' ? f(v) : v);
  const lista = (v: unknown, g: (x: unknown) => unknown): unknown => (Array.isArray(v) ? v.map(g) : v);
  const saida: Objeto = { ...data };
  if (ehObjeto(data.files)) {
    saida.files = {
      ...data.files,
      items: lista(data.files.items, (a) => (ehObjeto(a) ? { ...a, path: mapa(a.path) } : a)),
    };
  }
  if (data.planned !== undefined) saida.planned = lista(data.planned, mapa);
  if (data.findings !== undefined) {
    saida.findings = lista(data.findings, (a) => (ehObjeto(a) ? { ...a, paths: lista(a.paths, mapa) } : a));
  }
  return saida;
}

/**
 * Corpo do evento `change` como entra no hash da corrente: caminhos pelo hash deles. Por isso o relatório pode
 * oferecer `--redact-paths` (o trecho do log sai com o hash no lugar do nome) e a corrente continua fechando.
 */
export const dadosParaOHash = (data: Objeto): Objeto => mapearCaminhos(data, paraOHash);

/** Mostra o hash do caminho no relatório oculto. */
export const ocultarCaminho = (caminho: string): string => paraOHash(caminho);
export const ocultarCaminhosDaFicha = (data: Objeto): Objeto => mapearCaminhos(data, ocultarCaminho);

/** Texto de uma linha só, sem caractere invisível ou de controle, no máximo `max` caracteres. */
export function limparTexto(texto: string, max: number): string {
  return escaparInvisiveis(texto.replace(/[\r\n\t]+/g, ' '))
    .trim()
    .slice(0, max);
}

/**
 * Caminho que pode ir para a ficha. Nome muito longo, que parece segredo ou que imita um hash de caminho vira um
 * marcador `[ocultado:<12 hex>]`, que ainda permite à pessoa achar o arquivo (o hash é do nome inteiro) sem arriscar a
 * ficha inteira.
 */
export function caminhoSeguro(caminho: string): string {
  const limpo = limparTexto(caminho, LIMITES_DA_FICHA.caminho + 1);
  const hostil =
    limpo === '' ||
    limpo.length > LIMITES_DA_FICHA.caminho ||
    pareceSegredo(limpo) !== undefined ||
    ehHashDeCaminho(limpo);
  return hostil ? `[ocultado:${sha256(caminho).slice(0, 12)}]` : limpo;
}

export interface ArquivoBruto {
  readonly path: string;
  readonly status: (typeof STATUS_DE_ARQUIVO)[number];
  readonly added: number;
  readonly deleted: number;
  readonly binary: boolean;
  readonly blob?: string;
}

export interface EntradaDaFicha {
  readonly item: string;
  readonly trigger: (typeof ORIGENS_DA_FICHA)[number];
  readonly baseRef: string;
  readonly baseCommit: string;
  readonly headCommit: string;
  readonly headTree: string;
  readonly dirtyFiles: number;
  readonly commits: { readonly total: number; readonly items: readonly CommitDaFicha[] };
  readonly arquivos: readonly ArquivoBruto[];
  readonly planejados: readonly string[];
  readonly achados: readonly {
    readonly rule: (typeof REGRAS_DA_ANALISE)[number];
    readonly severidade: 'erro' | 'aviso';
    readonly caminhos?: readonly string[];
  }[];
  readonly noPlano: (caminho: string) => boolean;
  readonly spec?: DadosDaFicha['spec'];
  /** Ligações cortadas antes de chegar aqui (cap de 100 por lista). */
  readonly ligacoesOmitidas?: number;
  readonly links: DadosDaFicha['links'];
  readonly pr?: DadosDaFicha['pr'];
  readonly approval?: DadosDaFicha['approval'];
  readonly boardItems?: readonly ItemDeBoardDaFicha[];
}

const bytesDe = (v: unknown): number => Buffer.byteLength(JSON.stringify(v), 'utf8');
/** Folga para o resto da linha (`at`, `actor`, corrente) e para o JSON do evento. */
const FOLGA_DA_LINHA = 4096;

/** Nome de autor que vai para a ficha: e-mail, segredo ou texto vazio viram um marcador (nunca recusam a ficha). */
export function autorSeguro(nome: string): string {
  const limpo = limparTexto(nome, 100);
  if (limpo === '' || /\S@\S/.test(limpo) || pareceSegredo(limpo) !== undefined) {
    return `[ocultado:${sha256(nome).slice(0, 12)}]`;
  }
  return limpo;
}

/**
 * Corta as listas (planejados, achados, commits, arquivos, nessa ordem) até a linha caber no limite, medindo o evento
 * com o caminho claro e com o hash dele (o relatório oculto pode ter linha MAIOR para caminhos curtos). O que foi
 * cortado fica em `omitted`; o `digest` e os totais seguem cobrindo tudo.
 */
function caberNaLinha(d: DadosDaFicha): DadosDaFicha {
  const limite = LIMITES_DA_AUDITORIA.bytesDaLinha - FOLGA_DA_LINHA;
  const tamanho = (x: DadosDaFicha): number => Math.max(bytesDe(x), bytesDe(dadosParaOHash(x as unknown as Objeto)));
  let atual = d;
  const omitido: Record<string, number> = {};
  const cortar = (
    nome: 'planned' | 'findings' | 'commits' | 'files',
    com: (x: DadosDaFicha, n: number) => DadosDaFicha,
    tam: (x: DadosDaFicha) => number,
  ): void => {
    while (tamanho(atual) > limite && tam(atual) > 0) {
      const n = Math.max(1, Math.ceil(tam(atual) * 0.1));
      atual = com(atual, tam(atual) - n);
      omitido[nome] = (omitido[nome] ?? 0) + n;
    }
  };
  cortar(
    'planned',
    (x, k) => ({ ...x, planned: x.planned.slice(0, k) }),
    (x) => x.planned.length,
  );
  cortar(
    'findings',
    (x, k) => ({ ...x, findings: x.findings.slice(0, k) }),
    (x) => x.findings.length,
  );
  cortar(
    'commits',
    (x, k) => ({ ...x, commits: { ...x.commits, items: x.commits.items.slice(0, k) } }),
    (x) => x.commits.items.length,
  );
  cortar(
    'files',
    (x, k) => ({ ...x, files: { ...x.files, items: x.files.items.slice(0, k) } }),
    (x) => x.files.items.length,
  );
  return Object.keys(omitido).length > 0 ? { ...atual, omitted: { ...atual.omitted, ...omitido } } : atual;
}

/**
 * Monta o `data` do evento `change`. Arquivos em ordem de caminho; passando de 400 (ou do limite de bytes da linha),
 * guarda os primeiros e o `digest` de TODOS (a lista é parcial, e o relatório diz). Totais de linhas somam todos.
 */
export function montarDadosDaFicha(e: EntradaDaFicha): DadosDaFicha {
  const todos = [...e.arquivos]
    .map((a) => ({ ...a, bruto: a.path, path: caminhoSeguro(a.path) }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const digest = hashCanonico(todos.map((a) => [a.path, a.status, a.added, a.deleted, a.blob ?? null]));
  const itens: ArquivoDaFicha[] = todos.slice(0, LIMITES_DA_FICHA.arquivos).map((a) => ({
    path: a.path,
    status: a.status,
    added: a.added,
    deleted: a.deleted,
    ...(a.binary ? { binary: true } : {}),
    ...(a.blob !== undefined ? { blob: a.blob } : {}),
    // O plano cita o caminho real; o marcador `[ocultado:…]` nunca casaria.
    inPlan: e.noPlano(a.bruto),
  }));
  const planejados = [...new Set(e.planejados.map(caminhoSeguro))].sort();
  const omitidoNaLista = {
    ...(planejados.length > LIMITES_DA_FICHA.planejados
      ? { planned: planejados.length - LIMITES_DA_FICHA.planejados }
      : {}),
    ...(e.achados.length > LIMITES_DA_FICHA.achados ? { findings: e.achados.length - LIMITES_DA_FICHA.achados } : {}),
    ...(e.commits.items.length > LIMITES_DA_FICHA.commits
      ? { commits: e.commits.items.length - LIMITES_DA_FICHA.commits }
      : {}),
    ...(todos.length > LIMITES_DA_FICHA.arquivos ? { files: todos.length - LIMITES_DA_FICHA.arquivos } : {}),
    ...((e.ligacoesOmitidas ?? 0) > 0 ? { links: e.ligacoesOmitidas as number } : {}),
  };
  return caberNaLinha({
    item: e.item,
    trigger: e.trigger,
    baseRef: e.baseRef,
    baseCommit: e.baseCommit,
    headCommit: e.headCommit,
    headTree: e.headTree,
    dirtyFiles: e.dirtyFiles,
    commits: {
      total: e.commits.total,
      items: e.commits.items.slice(0, LIMITES_DA_FICHA.commits).map((c) => ({
        hash: c.hash,
        author: autorSeguro(c.author),
        ...(c.authorKey !== undefined ? { authorKey: c.authorKey } : {}),
        at: c.at,
      })),
    },
    files: {
      total: todos.length,
      added: todos.reduce((n, a) => n + a.added, 0),
      deleted: todos.reduce((n, a) => n + a.deleted, 0),
      digest,
      items: itens,
    },
    planned: planejados.slice(0, LIMITES_DA_FICHA.planejados),
    findings: e.achados.slice(0, LIMITES_DA_FICHA.achados).map((a) => ({
      rule: a.rule,
      severity: a.severidade,
      paths: [...new Set((a.caminhos ?? []).map(caminhoSeguro))].slice(0, LIMITES_DA_FICHA.caminhosPorAchado),
    })),
    ...(e.spec ? { spec: e.spec } : {}),
    links: e.links,
    ...(Object.keys(omitidoNaLista).length > 0 ? { omitted: omitidoNaLista } : {}),
    ...(e.pr ? { pr: e.pr } : {}),
    ...(e.approval ? { approval: e.approval } : {}),
    ...(e.boardItems && e.boardItems.length > 0 ? { boardItems: e.boardItems } : {}),
  });
}

/** Regras do evento `change` que o schema não expressa: totais coerentes com as listas. */
export function problemasDaFicha(
  d: DadosDaFicha,
): { readonly caminho: string; readonly regra: string; readonly mensagem: string }[] {
  const problemas: { caminho: string; regra: string; mensagem: string }[] = [];
  if (d.files.items.length > d.files.total) {
    problemas.push({
      caminho: '/data/files',
      regra: 'total-menor-que-lista',
      mensagem: '"total" é menor que a lista de arquivos',
    });
  }
  if (d.commits.items.length > d.commits.total) {
    problemas.push({
      caminho: '/data/commits',
      regra: 'total-menor-que-lista',
      mensagem: '"total" é menor que a lista de commits',
    });
  }
  return problemas;
}

/** O que a CLI lê do Git para a ficha (o núcleo não executa git). Commit sem mensagem e arquivo sem conteúdo. */
export interface MudancaDoGit {
  readonly baseRef: string;
  readonly baseCommit: string;
  readonly headCommit: string;
  readonly headTree: string;
  /** Arquivos com mudança não commitada ou não rastreados agora. */
  readonly dirtyFiles: number;
  readonly commits: { readonly total: number; readonly items: readonly CommitDaFicha[] };
  readonly arquivos: readonly ArquivoBruto[];
}

export interface CommitDaPrincipal {
  readonly hash: string;
  readonly parents: readonly string[];
  readonly tree: string;
  readonly author: string;
  /** Data do autor (`%aI`); a data do committer, usada para o período, vem em `committedAt`. */
  readonly at: string;
  readonly committedAt: string;
  /** Número do PR achado no assunto do commit ("(#142)", "Merge pull request #142"); o assunto em si não sai do Git. */
  readonly prNumber?: number;
}

export interface LeitorDeGit {
  /** Mudança em relação à base (padrão: origin/develop, develop, origin/main, main). Lança com mensagem acionável. */
  readonly mudanca: (base?: string) => Promise<MudancaDoGit>;
  /** HEAD atual e a árvore dele; `undefined` fora de um repositório. */
  readonly cabeca: () => Promise<{ readonly commit: string; readonly tree: string } | undefined>;
  /** Commits da branch principal no período (`AAAA-MM-DD`, inclusive). Lança se a ref não existir. */
  readonly commitsDaPrincipal: (
    ref: string,
    de: string | undefined,
    ate: string | undefined,
  ) => Promise<{
    readonly commits: readonly CommitDaPrincipal[];
    readonly raso: boolean;
    readonly truncado: boolean;
    /** Commit para o qual a ref apontava ao ler (a ref pode andar depois). */
    readonly refCommit: string;
  }>;
}
