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
} as const;

export interface CommitDaFicha {
  readonly hash: string;
  readonly author: string;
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
  readonly spec: {
    readonly spec: string;
    readonly plan: string;
    readonly tasks: string;
    readonly criteria: number;
  };
  readonly links: { readonly verifications: readonly number[]; readonly reviews: readonly number[] };
  readonly pr?: { readonly url: string; readonly number?: number };
  readonly approval?: { readonly seq: number; readonly headCommit: string };
  readonly boardItems?: readonly ItemDeBoardDaFicha[];
}

const sha256 = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');
const HASH_DE_CAMINHO = /^sha256:[0-9a-f]{64}$/;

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
  readonly spec: DadosDaFicha['spec'];
  readonly links: DadosDaFicha['links'];
  readonly pr?: DadosDaFicha['pr'];
  readonly approval?: DadosDaFicha['approval'];
  readonly boardItems?: readonly ItemDeBoardDaFicha[];
}

/**
 * Monta o `data` do evento `change`. Arquivos em ordem de caminho; passando de 400, guarda os 400 primeiros e o
 * `digest` de TODOS (a lista é parcial, e o relatório diz). Totais de linhas somam todos os arquivos.
 */
export function montarDadosDaFicha(e: EntradaDaFicha): DadosDaFicha {
  const todos = [...e.arquivos]
    .map((a) => ({ ...a, path: caminhoSeguro(a.path) }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const digest = hashCanonico(todos.map((a) => [a.path, a.status, a.added, a.deleted, a.blob ?? null]));
  const itens: ArquivoDaFicha[] = todos.slice(0, LIMITES_DA_FICHA.arquivos).map((a) => ({
    path: a.path,
    status: a.status,
    added: a.added,
    deleted: a.deleted,
    ...(a.binary ? { binary: true } : {}),
    ...(a.blob !== undefined ? { blob: a.blob } : {}),
    inPlan: e.noPlano(a.path),
  }));
  return {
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
        author: limparTexto(c.author, 100) || 'desconhecido',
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
    planned: [...new Set(e.planejados.map(caminhoSeguro))].sort().slice(0, LIMITES_DA_FICHA.planejados),
    findings: e.achados.slice(0, LIMITES_DA_FICHA.achados).map((a) => ({
      rule: a.rule,
      severity: a.severidade,
      paths: [...new Set((a.caminhos ?? []).map(caminhoSeguro))].slice(0, LIMITES_DA_FICHA.caminhosPorAchado),
    })),
    spec: e.spec,
    links: e.links,
    ...(e.pr ? { pr: e.pr } : {}),
    ...(e.approval ? { approval: e.approval } : {}),
    ...(e.boardItems && e.boardItems.length > 0 ? { boardItems: e.boardItems } : {}),
  };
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

/** Limite de bytes da linha, repetido aqui para o comando avisar antes de tentar gravar. */
export const BYTES_DA_LINHA = LIMITES_DA_AUDITORIA.bytesDaLinha;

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
  readonly at: string;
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
  ) => Promise<{ readonly commits: readonly CommitDaPrincipal[]; readonly raso: boolean; readonly truncado: boolean }>;
}
