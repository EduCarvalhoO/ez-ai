// Seção "Mudanças" e "Conciliação" do relatório de evidência (ADR-0068). Pura: lê só os eventos do log (a ficha `change`
// e os gates G2/G3) e, na conciliação, a lista de commits que a CLI leu do Git. Tudo aqui é derivado do log: o auditor
// refaz a conta com `evidence verify`. Autor e aprovador são identidades autodeclaradas (spec de auditoria).
// A seção mostra SÓ eventos do período (é o que o trecho do log entregue ao auditor contém e o que ele consegue refazer).
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import {
  autorSeguro,
  chaveDoAutor,
  type CommitDaPrincipal,
  type DadosDaFicha,
  ocultarCaminho,
  ocultarCaminhosDaFicha,
} from '../auditoria/ficha.js';

type Json = Record<string, unknown>;
const dados = (e: EventoDeAuditoria): Json => e.data as Json;
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');
const ator = (e: EventoDeAuditoria): string => `${e.actor.type}:${e.actor.id}`;
const normalizar = (s: string): string => s.trim().toLowerCase();

export interface EventoLigado {
  readonly seq: number;
  readonly at: string;
  readonly actor: string;
  readonly name: string;
  readonly result: string;
  readonly level: string | null;
  readonly ciRun: string | null;
  /** Só na junção de várias correntes: de qual corrente (máquina ou cadastro do hub) veio o evento. */
  readonly chain?: string;
}

export type SituacaoDaAprovacao =
  | {
      readonly status: 'approved';
      readonly seq: number;
      readonly at: string;
      readonly actor: string;
      readonly channel: string | null;
      /** Há assinatura de chave externa no evento; o núcleo NÃO a confere (isso é do pacote empresa). */
      readonly keySigned: boolean;
      readonly commit: string | null;
      /** Só na junção de várias correntes: corrente do G3. */
      readonly chain?: string;
    }
  /** G3 de pessoa do item sem commit gravado (projeto sem hub): aprovou, mas não dá para dizer qual commit. */
  | {
      readonly status: 'approved-commit-not-recorded';
      readonly seq: number;
      readonly at: string;
      readonly actor: string;
      readonly channel: string | null;
      readonly keySigned: boolean;
      /** Só na junção de várias correntes: corrente do G3. */
      readonly chain?: string;
    }
  | {
      readonly status: 'not-approved';
      /** A última decisão de pessoa neste item e commit foi uma REPROVAÇÃO (pode ter havido aprovação antes). */
      readonly rejected?: {
        readonly seq: number;
        readonly at: string;
        readonly actor: string;
        /** Só na junção de várias correntes: corrente do G3. */
        readonly chain?: string;
      };
    };

export interface FichaNoRelatorio extends Omit<DadosDaFicha, 'links'> {
  readonly seq: number;
  readonly at: string;
  readonly recordedBy: string;
  /** Há ficha posterior do mesmo item e do mesmo commit: esta fica na lista, mas não entra na contagem. */
  readonly superseded: boolean;
  readonly links: {
    /** Os mais recentes, até `LIGACOES_POR_FICHA`; o total está ao lado. */
    readonly verifications: readonly EventoLigado[];
    readonly reviews: readonly EventoLigado[];
    readonly verificationsTotal: number;
    readonly reviewsTotal: number;
    /** Reprovados entre TODOS os eventos ligados (não só os da lista cortada). */
    readonly verificationsFailed: number;
    readonly reviewsFailed: number;
  };
  readonly state: {
    /** Situação da aprovação (G3 de pessoa) para o commit desta ficha. */
    readonly approval: SituacaoDaAprovacao;
    /** A ficha mais recente do item está em commit diferente do aprovado e sem nova aprovação. */
    readonly changedAfterApproval: {
      readonly currentCommit: string;
      readonly laterSeq: number;
      readonly commits: number;
      /**
       * Arquivos tocados depois da aprovação. A lista abaixo guarda só os primeiros `ARQUIVOS_DEPOIS` e para de ser
       * preenchida quando a seção inteira chega a `ARQUIVOS_DEPOIS_NA_SECAO` (o total continua exato).
       */
      readonly filesTotal: number;
      readonly files: readonly {
        readonly path: string;
        readonly status: string;
        readonly added: number;
        readonly deleted: number;
      }[];
    } | null;
    /**
     * Aprovador ou revisor (por pessoa) que não está entre os autores dos commits: `true` sim, `false` é o mesmo autor,
     * `null` não dá para comparar (lista de commits parcial ou vazia, ficha sem a chave do autor).
     */
    readonly distinctReviewer: boolean | null;
    readonly authors: readonly string[];
    readonly outsidePlan: number;
    readonly boardItems: number;
    readonly fullyLinked: boolean;
  };
}

export interface SecaoDeMudancas {
  readonly summary: {
    readonly total: number;
    readonly superseded: number;
    readonly fullyLinked: number;
    readonly withFindingsOutsidePlan: number;
    readonly changedAfterApproval: number;
    /** Sem revisor distinto COMPROVADO (inclui os que não dá para comparar). */
    readonly withoutDistinctReviewer: number;
    readonly distinctReviewerNotComparable: number;
    readonly withoutBoardItem: number;
    readonly withoutApproval: number;
    readonly approvedCommitNotRecorded: number;
    readonly withoutSpec: number;
  };
  readonly items: readonly FichaNoRelatorio[];
  /** Aprovações G3 de pessoa no período de itens sem ficha no período. */
  readonly approvalsWithoutChange: readonly {
    readonly item: string;
    readonly at: string;
    readonly actor: string;
    readonly reason: string;
  }[];
  readonly redactedPaths: boolean;
  readonly notice: string;
}

export const AVISO_DAS_MUDANCAS =
  'A ficha é derivada do log local: autor e aprovador são identidades autodeclaradas; quem controla a máquina pode refazer o log; mudança feita fora do fluxo do ezproof só aparece na conciliação com o Git. Os itens do board são cópia do momento em que foram fotografados. Só entram na conta os eventos do período: aprovação, teste ou ficha fora do período não são considerados.';

export const MOTIVO_SEM_FICHA =
  'sem ficha no período: aprovação anterior à ficha, item sem ficha gravada (projeto sem hub) ou ficha fora do período';

const gateDePessoaAprovado = (e: EventoDeAuditoria): boolean =>
  e.type === 'step' && dados(e).step === 'G3' && e.result === 'verified' && e.actor.type === 'human';
/** Decisão de pessoa no G3: aprovou ou reprovou. Para um mesmo item e commit vale a ÚLTIMA. */
const decisaoDePessoa = (e: EventoDeAuditoria): boolean =>
  e.type === 'step' &&
  dados(e).step === 'G3' &&
  e.actor.type === 'human' &&
  (e.result === 'verified' || e.result === 'failed');

/** Quantos eventos ligados (testes, revisões) cada ficha guarda; o total vai ao lado. */
export const LIGACOES_POR_FICHA = 50;
/** Quantos arquivos o alerta "alterada depois da aprovação" lista por ficha; o total vai ao lado. */
export const ARQUIVOS_DEPOIS = 100;
/** Teto de arquivos listados em "alterada depois da aprovação" somando todas as fichas de uma seção. */
export const ARQUIVOS_DEPOIS_NA_SECAO = 5_000;
/** Quantas pessoas distintas entram na comparação revisor × autor de uma ficha. */
const PESSOAS_COMPARADAS = 50;

/** Última decisão de pessoa de um item, por commit (e a última sem commit gravado). */
interface DecisoesDoItem<T> {
  readonly porCommit: Map<string, T>;
  semCommit: T | undefined;
}

/** Índice feito uma vez, com as decisões JÁ em ordem: a conta por ficha não pode percorrer o log inteiro. */
function indexarDecisoes<T>(
  emOrdem: readonly T[],
  evento: (x: T) => EventoDeAuditoria,
): Map<string, DecisoesDoItem<T>> {
  const indice = new Map<string, DecisoesDoItem<T>>();
  for (const x of emOrdem) {
    const d = dados(evento(x));
    const item = texto(d.item);
    let doItem = indice.get(item);
    if (doItem === undefined) {
      doItem = { porCommit: new Map(), semCommit: undefined };
      indice.set(item, doItem);
    }
    if (d.headCommit === undefined) doItem.semCommit = x;
    else doItem.porCommit.set(texto(d.headCommit), x);
  }
  return indice;
}

type ArquivoDaFicha = DadosDaFicha['files']['items'][number];
/** O que mudou entre a ficha aprovada e a mais recente do item: total e os primeiros arquivos. */
function arquivosDepois(
  aprovada: readonly ArquivoDaFicha[],
  ultima: readonly ArquivoDaFicha[],
  /** Quantos arquivos a seção ainda pode listar; é gasto aqui. */
  orcamento: { resta: number },
): Pick<NonNullable<FichaNoRelatorio['state']['changedAfterApproval']>, 'files' | 'filesTotal'> {
  const cabe = (): boolean => files.length < ARQUIVOS_DEPOIS && orcamento.resta > 0;
  const guardar = (a: { path: string; status: string; added: number; deleted: number }): void => {
    files.push(a);
    orcamento.resta -= 1;
  };
  const antes = new Map(aprovada.map((a) => [a.path, a.blob]));
  const agora = new Set(ultima.map((a) => a.path));
  const files: { path: string; status: string; added: number; deleted: number }[] = [];
  let filesTotal = 0;
  for (const a of ultima) {
    if (antes.has(a.path) && antes.get(a.path) === a.blob) continue;
    filesTotal += 1;
    if (cabe()) guardar({ path: a.path, status: a.status, added: a.added, deleted: a.deleted });
  }
  // Voltou ao conteúdo da base: o arquivo sumiu da lista, mas mudou em relação ao que foi aprovado.
  for (const a of aprovada) {
    if (agora.has(a.path)) continue;
    filesTotal += 1;
    if (cabe()) guardar({ path: a.path, status: 'revertido', added: 0, deleted: 0 });
  }
  return { files, filesTotal };
}

function ligado(e: EventoDeAuditoria): EventoLigado {
  const d = dados(e);
  return {
    seq: e.seq,
    at: e.at,
    actor: ator(e),
    name: e.type === 'verification' ? texto(d.name) : texto(d.step),
    result: e.result,
    level: texto(d.level) || null,
    ciRun: texto(d.ciRun) || null,
  };
}

type Comparacao = 'distinto' | 'mesmo' | 'incomparavel';

/** Compara o ator de uma aprovação ou revisão com os autores dos commits (nome declarado ou chave do e-mail). */
function compararId(idDoAtor: string, f: Pick<DadosDaFicha, 'commits'>): Comparacao {
  const lista = f.commits.items;
  if (lista.length === 0 || f.commits.total > lista.length) return 'incomparavel';
  const id = normalizar(idDoAtor);
  const chave = id.includes('@') ? chaveDoAutor(id) : undefined;
  if (chave !== undefined && lista.some((c) => c.authorKey === undefined)) return 'incomparavel';
  const igual = lista.some((c) => normalizar(c.author) === id || (chave !== undefined && c.authorKey === chave));
  return igual ? 'mesmo' : 'distinto';
}

export function montarMudancas(noPeriodo: readonly EventoDeAuditoria[], ocultar: boolean): SecaoDeMudancas {
  const porSeq = new Map(noPeriodo.map((e) => [e.seq, e]));
  const fichas = noPeriodo.filter((e) => e.type === 'change');
  const gates = noPeriodo.filter(gateDePessoaAprovado);
  // Índices feitos uma vez (a conta por ficha era quadrática): decisões por item e commit, fichas por item.
  const decisoes = indexarDecisoes(noPeriodo.filter(decisaoDePessoa), (e) => e);
  const ultimaDoItem = new Map<string, EventoDeAuditoria>();
  const ultimaDoCommit = new Map<string, number>();
  for (const x of fichas) {
    const d = dados(x);
    ultimaDoItem.set(texto(d.item), x);
    ultimaDoCommit.set(`${texto(d.item)}\u0000${texto(d.headCommit)}`, x.seq);
  }
  const itens: FichaNoRelatorio[] = [];
  const orcamento = { resta: ARQUIVOS_DEPOIS_NA_SECAO };
  for (const ev of fichas) {
    const f = ev.data as unknown as DadosDaFicha;
    const doItem = decisoes.get(f.item);
    const aprovado = (e: EventoDeAuditoria | undefined): EventoDeAuditoria | undefined =>
      e?.result === 'verified' ? e : undefined;
    // Aprovação = ÚLTIMA decisão de pessoa no G3 DESTE item e no MESMO commit da ficha, se ela aprovou (quem aprova e
    // depois reprova o mesmo commit não deixa a ficha aprovada). O `approval.seq` da ficha é só informativo.
    const decisao = doItem?.porCommit.get(f.headCommit);
    const g3 = aprovado(decisao);
    const semCommit = decisao === undefined ? aprovado(doItem?.semCommit) : undefined;
    // Só a ficha MAIS RECENTE do item conta: C1 aprovado, C2 sem aprovação e C3 aprovado não é alerta.
    const ultimaFicha = ultimaDoItem.get(f.item);
    const ultima = ultimaFicha !== undefined && ultimaFicha.seq > ev.seq ? ultimaFicha : undefined;
    const superada = (ultimaDoCommit.get(`${f.item}\u0000${f.headCommit}`) ?? ev.seq) > ev.seq;
    let depois: FichaNoRelatorio['state']['changedAfterApproval'] = null;
    if (g3 && ultima && texto(dados(ultima).headCommit) !== f.headCommit) {
      const p = ultima.data as unknown as DadosDaFicha;
      if (aprovado(doItem?.porCommit.get(p.headCommit)) === undefined) {
        const jaTinha = new Set(f.commits.items.map((c) => c.hash));
        depois = {
          currentCommit: p.headCommit,
          laterSeq: ultima.seq,
          commits: p.commits.items.filter((c) => !jaTinha.has(c.hash)).length,
          ...arquivosDepois(f.files.items, p.files.items, orcamento),
        };
      }
    }
    // Cada seq uma vez só (a lista da ficha pode repetir) e, de cada lista, os mais recentes até o limite.
    const ligar = (seqs: readonly number[]): EventoLigado[] =>
      [...new Set(seqs)].flatMap((s) => {
        const x = porSeq.get(s);
        return x ? [ligado(x)] : [];
      });
    const todasAsVerificacoes = ligar(f.links.verifications);
    const todasAsRevisoes = ligar(f.links.reviews);
    const ligacoes = {
      verifications: todasAsVerificacoes.slice(-LIGACOES_POR_FICHA),
      reviews: todasAsRevisoes.slice(-LIGACOES_POR_FICHA),
      verificationsTotal: todasAsVerificacoes.length,
      reviewsTotal: todasAsRevisoes.length,
      verificationsFailed: todasAsVerificacoes.filter((x) => x.result === 'failed').length,
      reviewsFailed: todasAsRevisoes.filter((x) => x.result === 'failed').length,
    };
    const autores = [...new Set(f.commits.items.map((c) => autorSeguro(c.author)))];
    const pessoas = [g3, ...[...new Set(f.links.reviews)].map((s) => porSeq.get(s))].filter(
      (e): e is EventoDeAuditoria => e !== undefined && e.actor.type === 'human' && e.result === 'verified',
    );
    const comparacoes = [...new Set(pessoas.map((e) => e.actor.id))]
      .slice(0, PESSOAS_COMPARADAS)
      .map((id) => compararId(id, f));
    const distinto: boolean | null = comparacoes.includes('distinto')
      ? true
      : comparacoes.includes('mesmo')
        ? false
        : null;
    // Arquivos distintos fora do plano (um arquivo citado por dois achados conta uma vez).
    const foraDoPlano = new Set(
      f.findings
        .filter((a) => a.rule === 'arquivo-fora-do-plano' || a.rule === 'fora-de-escopo')
        .flatMap((a) => a.paths),
    ).size;
    // Testes: a última verificação de cada nome precisa ter passado; revisão: o último G2 ligado precisa ter passado.
    const ultimaPorNome = new Map<string, EventoLigado>();
    for (const v of todasAsVerificacoes) ultimaPorNome.set(v.name, v);
    const testesOk = ultimaPorNome.size > 0 && [...ultimaPorNome.values()].every((v) => v.result === 'verified');
    const g2Ok = todasAsRevisoes.filter((x) => x.name === 'G2').at(-1)?.result === 'verified';
    const estado: FichaNoRelatorio['state'] = {
      approval: g3
        ? {
            status: 'approved',
            seq: g3.seq,
            at: g3.at,
            actor: ator(g3),
            channel: texto(dados(g3).channel) || null,
            keySigned: dados(g3).keyApproval !== undefined,
            commit: f.headCommit,
          }
        : semCommit
          ? {
              status: 'approved-commit-not-recorded',
              seq: semCommit.seq,
              at: semCommit.at,
              actor: ator(semCommit),
              channel: texto(dados(semCommit).channel) || null,
              keySigned: dados(semCommit).keyApproval !== undefined,
            }
          : decisao?.result === 'failed'
            ? { status: 'not-approved', rejected: { seq: decisao.seq, at: decisao.at, actor: ator(decisao) } }
            : { status: 'not-approved' },
      changedAfterApproval: depois,
      distinctReviewer: distinto,
      authors: autores,
      outsidePlan: foraDoPlano,
      boardItems: f.boardItems?.length ?? 0,
      fullyLinked: g3 !== undefined && depois === null && testesOk && g2Ok && f.dirtyFiles === 0 && !superada,
    };
    const { links: _l, ...resto } = f;
    const ficha: FichaNoRelatorio = {
      ...resto,
      seq: ev.seq,
      at: ev.at,
      recordedBy: ator(ev),
      superseded: superada,
      links: ligacoes,
      state: estado,
    };
    itens.push(
      ocultar
        ? ({
            ...ficha,
            ...(ocultarCaminhosDaFicha(ficha as unknown as Json) as unknown as Partial<FichaNoRelatorio>),
            state: {
              ...estado,
              changedAfterApproval: estado.changedAfterApproval
                ? {
                    ...estado.changedAfterApproval,
                    files: estado.changedAfterApproval.files.map((a) => ({ ...a, path: ocultarCaminho(a.path) })),
                  }
                : null,
            },
          } as FichaNoRelatorio)
        : ficha,
    );
  }
  const itensComFicha = new Set(fichas.map((e) => texto(dados(e).item)));
  const semFicha = gates
    .filter((e) => !itensComFicha.has(texto(dados(e).item)))
    .map((e) => ({ item: texto(dados(e).item), at: e.at, actor: ator(e), reason: MOTIVO_SEM_FICHA }));
  return resumir(itens, semFicha, ocultar);
}

function resumir<T extends FichaNoRelatorio>(
  itens: readonly T[],
  semFicha: SecaoDeMudancas['approvalsWithoutChange'],
  ocultar: boolean,
): Omit<SecaoDeMudancas, 'items'> & { items: readonly T[] } {
  const ativos = itens.filter((i) => !i.superseded);
  return {
    summary: {
      total: ativos.length,
      superseded: itens.length - ativos.length,
      fullyLinked: ativos.filter((i) => i.state.fullyLinked).length,
      withFindingsOutsidePlan: ativos.filter((i) => i.state.outsidePlan > 0).length,
      changedAfterApproval: ativos.filter((i) => i.state.changedAfterApproval !== null).length,
      withoutDistinctReviewer: ativos.filter((i) => i.state.distinctReviewer !== true).length,
      distinctReviewerNotComparable: ativos.filter((i) => i.state.distinctReviewer === null).length,
      withoutBoardItem: ativos.filter((i) => i.state.boardItems === 0).length,
      withoutApproval: ativos.filter((i) => i.state.approval.status === 'not-approved').length,
      approvedCommitNotRecorded: ativos.filter((i) => i.state.approval.status === 'approved-commit-not-recorded')
        .length,
      withoutSpec: ativos.filter((i) => i.spec === undefined).length,
    },
    items: itens,
    approvalsWithoutChange: semFicha,
    redactedPaths: ocultar,
    notice: AVISO_DAS_MUDANCAS,
  };
}

/** Eventos de UMA corrente (máquina ou cadastro do repositório no hub), já filtrados pelo período. */
export interface CorrenteDeEventos {
  readonly chain: string;
  readonly eventos: readonly EventoDeAuditoria[];
}

export type FichaDeCorrente = FichaNoRelatorio & { readonly chain: string };

export type SecaoDeMudancasDeCorrentes = Omit<SecaoDeMudancas, 'items'> & {
  readonly items: readonly FichaDeCorrente[];
};

const compara = (
  a: { at: string; chain: string; seq: number },
  b: { at: string; chain: string; seq: number },
): number => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.chain < b.chain ? -1 : a.chain > b.chain ? 1 : a.seq - b.seq);

/**
 * Junta fichas e aprovações de VÁRIAS correntes do MESMO repositório (a empresa: o dev grava a ficha numa máquina e a
 * pessoa aprova em outra; o hub recebe todas). Quem chama garante que as correntes são do mesmo repositório (o hub
 * identifica pelo nome cadastrado, não pelo remoto do Git): dois cadastros do mesmo repositório não se juntam.
 * A junção é por item + commit EXATO (`headCommit` do G3 igual ao da ficha), sem tolerância: squash e rebase mudam o
 * hash e a ficha precisa ser regravada. Cada ligação diz de que corrente veio (`chain`). A ficha "mais recente" do
 * item, para o alerta de alteração depois da aprovação, é a de maior (`at`, corrente, seq) entre TODAS as correntes.
 * Com uma corrente só, o resultado é o de `montarMudancas` (mais o campo `chain` em cada ficha).
 */
export function juntarCorrentes(correntes: readonly CorrenteDeEventos[], ocultar: boolean): SecaoDeMudancasDeCorrentes {
  type Cru = { readonly chain: string; readonly ev: EventoDeAuditoria };
  const ordem = (a: Cru, b: Cru): number =>
    a.ev.at < b.ev.at
      ? -1
      : a.ev.at > b.ev.at
        ? 1
        : a.chain < b.chain
          ? -1
          : a.chain > b.chain
            ? 1
            : a.ev.seq - b.ev.seq;
  const fichas: FichaDeCorrente[] = correntes
    .flatMap((c) => montarMudancas(c.eventos, ocultar).items.map((i) => ({ ...i, chain: c.chain })))
    .sort(compara);
  // Índices feitos UMA vez, já na ordem (at, corrente, seq): a conta por ficha nunca percorre os eventos todos, e as
  // fichas do mesmo item e commit compartilham o mesmo resultado em vez de cada uma copiar a lista inteira.
  const gates: Cru[] = [];
  const decisoesEmOrdem: Cru[] = [];
  const verificacoesDoCommit = new Map<string, Cru[]>();
  const revisoesDoItemECommit = new Map<string, Cru[]>();
  const guardar = (mapa: Map<string, Cru[]>, chave: string, x: Cru): void => {
    const lista = mapa.get(chave);
    if (lista === undefined) mapa.set(chave, [x]);
    else lista.push(x);
  };
  for (const c of correntes)
    for (const ev of c.eventos) {
      const x: Cru = { chain: c.chain, ev };
      const d = dados(ev);
      if (gateDePessoaAprovado(ev)) gates.push(x);
      if (decisaoDePessoa(ev)) decisoesEmOrdem.push(x);
      if (ev.type === 'verification' && typeof d.commit === 'string') guardar(verificacoesDoCommit, d.commit, x);
      if (ev.type === 'step' && (d.step === 'G2' || d.step === 'G3') && typeof d.headCommit === 'string')
        guardar(revisoesDoItemECommit, `${texto(d.item)}\u0000${d.headCommit}`, x);
    }
  gates.sort(ordem);
  const decisoes = indexarDecisoes(decisoesEmOrdem.sort(ordem), (x) => x.ev);
  const aprovado = (x: Cru | undefined): Cru | undefined => (x?.ev.result === 'verified' ? x : undefined);
  const ultimaDoItem = new Map<string, FichaDeCorrente>();
  const posicao = new Map<FichaDeCorrente, number>();
  // Ficha só é substituída por outra mais nova da MESMA corrente: outra máquina não tira a ficha de ninguém da conta.
  const ultimaDoCommit = new Map<string, number>();
  fichas.forEach((f, n) => {
    posicao.set(f, n);
    ultimaDoItem.set(f.item, f);
    ultimaDoCommit.set(`${f.chain}\u0000${f.item}\u0000${f.headCommit}`, n);
  });
  const ligar = (x: Cru): EventoLigado => ({ ...ligado(x.ev), chain: x.chain });
  interface Ligacoes {
    readonly verifications: readonly EventoLigado[];
    readonly reviews: readonly EventoLigado[];
    readonly verificationsTotal: number;
    readonly reviewsTotal: number;
    readonly verificationsFailed: number;
    readonly reviewsFailed: number;
    readonly testesOk: boolean;
    readonly g2Ok: boolean;
    /** Pessoas (sem o prefixo `human:`) que revisaram e aprovaram, sem repetição e até o limite da comparação. */
    readonly revisores: readonly string[];
  }
  const ligacoesProntas = new Map<string, Ligacoes>();
  const ligacoesDe = (item: string, commit: string): Ligacoes => {
    const chave = `${item}\u0000${commit}`;
    const pronta = ligacoesProntas.get(chave);
    if (pronta !== undefined) return pronta;
    const verificacoes = [...(verificacoesDoCommit.get(commit) ?? [])].sort(ordem);
    const revisoes = [...(revisoesDoItemECommit.get(chave) ?? [])].sort(ordem);
    // Testes: a última verificação de cada nome precisa ter passado; revisão: o último G2 precisa ter passado.
    const ultimaPorNome = new Map<string, string>();
    for (const v of verificacoes) ultimaPorNome.set(texto(dados(v.ev).name), v.ev.result);
    const revisores = new Set<string>();
    for (const r of revisoes)
      if (r.ev.actor.type === 'human' && r.ev.result === 'verified' && revisores.size < PESSOAS_COMPARADAS)
        revisores.add(r.ev.actor.id);
    const feita: Ligacoes = {
      verifications: verificacoes.slice(-LIGACOES_POR_FICHA).map(ligar),
      reviews: revisoes.slice(-LIGACOES_POR_FICHA).map(ligar),
      verificationsTotal: verificacoes.length,
      reviewsTotal: revisoes.length,
      verificationsFailed: verificacoes.filter((x) => x.ev.result === 'failed').length,
      reviewsFailed: revisoes.filter((x) => x.ev.result === 'failed').length,
      testesOk: ultimaPorNome.size > 0 && [...ultimaPorNome.values()].every((r) => r === 'verified'),
      g2Ok: revisoes.filter((r) => dados(r.ev).step === 'G2').at(-1)?.ev.result === 'verified',
      revisores: [...revisores],
    };
    ligacoesProntas.set(chave, feita);
    return feita;
  };
  const orcamento = { resta: ARQUIVOS_DEPOIS_NA_SECAO };
  const itens = fichas.map((f, n): FichaDeCorrente => {
    const doItem = decisoes.get(f.item);
    // Vale a ÚLTIMA decisão de pessoa do item neste commit, em qualquer corrente: reprovar depois desfaz a aprovação.
    const decisao = doItem?.porCommit.get(f.headCommit);
    const g3 = aprovado(decisao);
    const semCommit = decisao === undefined ? aprovado(doItem?.semCommit) : undefined;
    const aprovacao: SituacaoDaAprovacao = g3
      ? {
          status: 'approved',
          seq: g3.ev.seq,
          at: g3.ev.at,
          actor: ator(g3.ev),
          channel: texto(dados(g3.ev).channel) || null,
          keySigned: dados(g3.ev).keyApproval !== undefined,
          commit: f.headCommit,
          chain: g3.chain,
        }
      : semCommit
        ? {
            status: 'approved-commit-not-recorded',
            seq: semCommit.ev.seq,
            at: semCommit.ev.at,
            actor: ator(semCommit.ev),
            channel: texto(dados(semCommit.ev).channel) || null,
            keySigned: dados(semCommit.ev).keyApproval !== undefined,
            chain: semCommit.chain,
          }
        : decisao?.ev.result === 'failed'
          ? {
              status: 'not-approved',
              rejected: { seq: decisao.ev.seq, at: decisao.ev.at, actor: ator(decisao.ev), chain: decisao.chain },
            }
          : { status: 'not-approved' };
    const ultimaFicha = ultimaDoItem.get(f.item);
    const ultima = ultimaFicha !== undefined && (posicao.get(ultimaFicha) ?? n) > n ? ultimaFicha : undefined;
    const superada = (ultimaDoCommit.get(`${f.chain}\u0000${f.item}\u0000${f.headCommit}`) ?? n) > n;
    let depois: FichaNoRelatorio['state']['changedAfterApproval'] = null;
    if (
      g3 &&
      ultima &&
      ultima.headCommit !== f.headCommit &&
      aprovado(doItem?.porCommit.get(ultima.headCommit)) === undefined
    ) {
      const jaTinha = new Set(f.commits.items.map((c) => c.hash));
      depois = {
        currentCommit: ultima.headCommit,
        laterSeq: ultima.seq,
        commits: ultima.commits.items.filter((c) => !jaTinha.has(c.hash)).length,
        ...arquivosDepois(f.files.items, ultima.files.items, orcamento),
      };
    }
    // Ligações por item + commit exato em QUALQUER corrente (as da ficha são do seq local de quem gravou).
    const l = ligacoesDe(f.item, f.headCommit);
    const pessoas = [
      ...new Set([
        ...(aprovacao.status === 'approved' ? [aprovacao.actor.slice('human:'.length)] : []),
        ...l.revisores,
      ]),
    ];
    const comparacoes = pessoas.map((id) => compararId(id, f));
    const distinto: boolean | null = comparacoes.includes('distinto')
      ? true
      : comparacoes.includes('mesmo')
        ? false
        : null;
    return {
      ...f,
      superseded: superada,
      links: {
        verifications: l.verifications,
        reviews: l.reviews,
        verificationsTotal: l.verificationsTotal,
        reviewsTotal: l.reviewsTotal,
        verificationsFailed: l.verificationsFailed,
        reviewsFailed: l.reviewsFailed,
      },
      state: {
        ...f.state,
        approval: aprovacao,
        changedAfterApproval: depois,
        distinctReviewer: distinto,
        fullyLinked:
          aprovacao.status === 'approved' && depois === null && l.testesOk && l.g2Ok && f.dirtyFiles === 0 && !superada,
      },
    };
  });
  const itensComFicha = new Set(fichas.map((f) => f.item));
  const semFicha = gates
    .filter((g) => !itensComFicha.has(texto(dados(g.ev).item)))
    .map((g) => ({ item: texto(dados(g.ev).item), at: g.ev.at, actor: ator(g.ev), reason: MOTIVO_SEM_FICHA }));
  return resumir(itens, semFicha, ocultar);
}

export interface EntradaDeConciliacao {
  readonly ref: string;
  readonly refCommit?: string;
  readonly commits: readonly CommitDaPrincipal[];
  readonly raso: boolean;
  readonly truncado: boolean;
}

type ViaDaCobertura = 'commit' | 'merge' | 'tree' | 'pr';

export interface Conciliacao {
  readonly ref: string;
  readonly refCommit: string | null;
  readonly shallow: boolean;
  readonly truncated: boolean;
  readonly population: number;
  readonly covered: number;
  /** Cobertos pelo hash do commit ou por merge de commit coberto. */
  readonly coveredStrong: number;
  /** Cobertos só pela árvore ou pelo número do PR no assunto (squash e rebase; conferência manual). */
  readonly coveredWeak: number;
  /** Cobertos por ficha cujo commit não tem G3 de pessoa no log. */
  readonly coveredWithoutApproval: number;
  readonly orphans: readonly {
    readonly hash: string;
    readonly author: string;
    readonly at: string;
    readonly committedAt: string;
  }[];
  readonly coveredBy: readonly {
    readonly hash: string;
    readonly item: string;
    readonly changeSeq: number;
    readonly via: ViaDaCobertura;
    readonly approved: boolean;
  }[];
  readonly notice: string;
}

export const AVISO_DA_CONCILIACAO =
  'Cobertura forte = o hash do commit consta numa ficha, ou é merge de commit coberto. Cobertura fraca = só a árvore ou o número do PR no assunto bate (squash e rebase mudam o hash; um revert pode repetir a árvore; o número do PR vem do texto do commit e pode ser forjado): confira. A lista vem do Git na hora de gerar o relatório, não do log, e usa a data do committer.';

/** Cruza os commits da branch principal no período com as fichas do log inteiro. */
export function conciliar(todos: readonly EventoDeAuditoria[], e: EntradaDeConciliacao): Conciliacao {
  const fichas = todos
    .filter((x) => x.type === 'change')
    .map((x) => ({ seq: x.seq, d: x.data as unknown as DadosDaFicha }));
  // A mesma regra das fichas: vale a ÚLTIMA decisão de pessoa do item no commit.
  const decisoes = indexarDecisoes(todos.filter(decisaoDePessoa), (e) => e);
  const aprovados = {
    has: (item: string, commit: string): boolean => decisoes.get(item)?.porCommit.get(commit)?.result === 'verified',
  };
  interface Dono {
    item: string;
    seq: number;
    headCommit: string;
  }
  const porCommit = new Map<string, Dono>();
  const porArvore = new Map<string, Dono>();
  const porPr = new Map<number, Dono>();
  for (const { seq, d } of fichas) {
    const dono = { item: d.item, seq, headCommit: d.headCommit };
    porCommit.set(d.headCommit, dono);
    porArvore.set(d.headTree, dono);
    for (const c of d.commits.items) if (!porCommit.has(c.hash)) porCommit.set(c.hash, dono);
    if (d.pr?.number !== undefined) porPr.set(d.pr.number, dono);
  }
  // Do mais antigo ao mais novo: o pai de um merge já foi decidido quando o merge chega (cobertura transitiva).
  const decididos = new Map<string, { dono: Dono; via: ViaDaCobertura }>();
  for (const c of [...e.commits].reverse()) {
    const direto = porCommit.get(c.hash);
    if (direto) {
      decididos.set(c.hash, { dono: direto, via: 'commit' });
      continue;
    }
    if (c.parents.length > 1) {
      const pai = c.parents
        .slice(1)
        .map((p) => porCommit.get(p) ?? decididos.get(p)?.dono)
        .find((x) => x !== undefined);
      if (pai) {
        decididos.set(c.hash, { dono: pai, via: 'merge' });
        continue;
      }
    }
    const arvore = porArvore.get(c.tree);
    if (arvore) {
      decididos.set(c.hash, { dono: arvore, via: 'tree' });
      continue;
    }
    const pr = c.prNumber === undefined ? undefined : porPr.get(c.prNumber);
    if (pr) decididos.set(c.hash, { dono: pr, via: 'pr' });
  }
  const cobertos: Conciliacao['coveredBy'][number][] = [];
  const orfaos: Conciliacao['orphans'][number][] = [];
  for (const c of e.commits) {
    const d = decididos.get(c.hash);
    if (d) {
      cobertos.push({
        hash: c.hash,
        item: d.dono.item,
        changeSeq: d.dono.seq,
        via: d.via,
        approved: aprovados.has(d.dono.item, d.dono.headCommit),
      });
    } else {
      orfaos.push({ hash: c.hash, author: autorSeguro(c.author), at: c.at, committedAt: c.committedAt });
    }
  }
  const fortes = cobertos.filter((c) => c.via === 'commit' || c.via === 'merge').length;
  return {
    ref: e.ref,
    refCommit: e.refCommit ?? null,
    shallow: e.raso,
    truncated: e.truncado,
    population: e.commits.length,
    covered: cobertos.length,
    coveredStrong: fortes,
    coveredWeak: cobertos.length - fortes,
    coveredWithoutApproval: cobertos.filter((c) => !c.approved).length,
    orphans: orfaos,
    coveredBy: cobertos,
    notice: AVISO_DA_CONCILIACAO,
  };
}
