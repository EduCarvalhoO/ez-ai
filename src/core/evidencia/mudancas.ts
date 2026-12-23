// Seção "Mudanças" e "Conciliação" do relatório de evidência (ADR-0068). Pura: lê só os eventos do log (a ficha `change`
// e os gates G2/G3) e, na conciliação, a lista de commits que a CLI leu do Git. Tudo aqui é derivado do log: o auditor
// refaz a conta com `evidence verify`. Autor e aprovador são identidades autodeclaradas (spec de auditoria).
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import {
  type DadosDaFicha,
  type CommitDaPrincipal,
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
}

export interface FichaNoRelatorio extends Omit<DadosDaFicha, 'links'> {
  readonly seq: number;
  readonly at: string;
  readonly recordedBy: string;
  readonly links: {
    readonly verifications: readonly EventoLigado[];
    readonly reviews: readonly EventoLigado[];
  };
  readonly state: {
    /** Situação da aprovação (G3 de pessoa) para o commit desta ficha. */
    readonly approval:
      | {
          readonly status: 'approved';
          readonly seq: number;
          readonly at: string;
          readonly actor: string;
          readonly channel: string | null;
          readonly keySigned: boolean;
          readonly commit: string | null;
        }
      | { readonly status: 'not-approved' };
    /** Há ficha posterior do mesmo item em commit diferente do aprovado e sem novo G3 de pessoa. */
    readonly changedAfterApproval: {
      readonly currentCommit: string;
      readonly laterSeq: number;
      readonly commits: number;
      readonly files: readonly {
        readonly path: string;
        readonly status: string;
        readonly added: number;
        readonly deleted: number;
      }[];
    } | null;
    /** Revisão/aprovação por pessoa cujo nome declarado não está entre os autores dos commits (autodeclarado). */
    readonly distinctReviewer: boolean;
    readonly authors: readonly string[];
    readonly outsidePlan: number;
    readonly boardItems: number;
    readonly fullyLinked: boolean;
  };
}

export interface SecaoDeMudancas {
  readonly summary: {
    readonly total: number;
    readonly fullyLinked: number;
    readonly withFindingsOutsidePlan: number;
    readonly changedAfterApproval: number;
    readonly withoutDistinctReviewer: number;
    readonly withoutBoardItem: number;
    readonly withoutApproval: number;
  };
  readonly items: readonly FichaNoRelatorio[];
  /** Aprovações G3 de pessoa no período de itens sem nenhuma ficha: mudança anterior à ficha, sem detalhe. */
  readonly beforeChangeRecord: readonly { readonly item: string; readonly at: string; readonly actor: string }[];
  readonly redactedPaths: boolean;
  readonly notice: string;
}

export const AVISO_DAS_MUDANCAS =
  'A ficha é derivada do log local: autor e aprovador são identidades autodeclaradas; quem controla a máquina pode refazer o log; mudança feita fora do fluxo do ezproof só aparece na conciliação com o Git. Os itens do board são cópia do momento em que foram fotografados.';

const gateDePessoaAprovado = (e: EventoDeAuditoria): boolean =>
  e.type === 'step' && dados(e).step === 'G3' && e.result === 'verified' && e.actor.type === 'human';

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

export function montarMudancas(
  todos: readonly EventoDeAuditoria[],
  noPeriodo: readonly EventoDeAuditoria[],
  ocultar: boolean,
): SecaoDeMudancas {
  const porSeq = new Map(todos.map((e) => [e.seq, e]));
  const fichasTodas = todos.filter((e) => e.type === 'change');
  const itens: FichaNoRelatorio[] = [];
  for (const ev of noPeriodo.filter((e) => e.type === 'change')) {
    const f = ev.data as unknown as DadosDaFicha;
    const aprovacoesDoItem = todos.filter((e) => gateDePessoaAprovado(e) && dados(e).item === f.item);
    const aprovada = (commit: string, seqDaFicha?: number): EventoDeAuditoria | undefined => {
      const pelaFicha = seqDaFicha === undefined ? undefined : porSeq.get(seqDaFicha);
      if (pelaFicha && gateDePessoaAprovado(pelaFicha)) return pelaFicha;
      return aprovacoesDoItem.filter((a) => dados(a).headCommit === commit).at(-1);
    };
    const g3 = aprovada(f.headCommit, f.approval?.seq);
    const aprovadoCommit = g3 ? texto(dados(g3).headCommit) || f.approval?.headCommit || null : null;
    // Ficha posterior do mesmo item em commit diferente do aprovado e que ninguém aprovou depois.
    let depois: FichaNoRelatorio['state']['changedAfterApproval'] = null;
    if (g3 && aprovadoCommit) {
      const posteriores = fichasTodas.filter(
        (x) => x.seq > ev.seq && texto(dados(x).item) === f.item && texto(dados(x).headCommit) !== aprovadoCommit,
      );
      const pendente = posteriores
        .filter(
          (x) =>
            aprovada(texto(dados(x).headCommit), (dados(x).approval as Json | undefined)?.seq as number | undefined) ===
            undefined,
        )
        .at(-1);
      if (pendente) {
        const p = pendente.data as unknown as DadosDaFicha;
        const antes = new Map(f.files.items.map((a) => [a.path, a.blob]));
        const jaTinha = new Set(f.commits.items.map((c) => c.hash));
        depois = {
          currentCommit: p.headCommit,
          laterSeq: pendente.seq,
          commits: p.commits.items.filter((c) => !jaTinha.has(c.hash)).length,
          files: p.files.items
            .filter((a) => !antes.has(a.path) || antes.get(a.path) !== a.blob)
            .map((a) => ({ path: a.path, status: a.status, added: a.added, deleted: a.deleted })),
        };
      }
    }
    const ligacoes = {
      verifications: f.links.verifications.flatMap((s) =>
        porSeq.get(s) ? [ligado(porSeq.get(s) as EventoDeAuditoria)] : [],
      ),
      reviews: f.links.reviews.flatMap((s) => (porSeq.get(s) ? [ligado(porSeq.get(s) as EventoDeAuditoria)] : [])),
    };
    const autores = [...new Set(f.commits.items.map((c) => c.author))];
    const nomesDosAutores = new Set(autores.map(normalizar));
    const pessoas = [g3, ...f.links.reviews.map((s) => porSeq.get(s))].filter(
      (e): e is EventoDeAuditoria => e !== undefined && e.actor.type === 'human' && e.result === 'verified',
    );
    const distinto = pessoas.some((e) => !nomesDosAutores.has(normalizar(e.actor.id)));
    const foraDoPlano = f.findings.filter(
      (a) => a.rule === 'arquivo-fora-do-plano' || a.rule === 'fora-de-escopo',
    ).length;
    const aprovadoNoCommit = g3 !== undefined;
    const estado: FichaNoRelatorio['state'] = {
      approval: g3
        ? {
            status: 'approved',
            seq: g3.seq,
            at: g3.at,
            actor: ator(g3),
            channel: texto(dados(g3).channel) || null,
            keySigned: dados(g3).keyApproval !== undefined,
            commit: aprovadoCommit,
          }
        : { status: 'not-approved' },
      changedAfterApproval: depois,
      distinctReviewer: distinto,
      authors: autores,
      outsidePlan: foraDoPlano,
      boardItems: f.boardItems?.length ?? 0,
      fullyLinked:
        aprovadoNoCommit &&
        depois === null &&
        ligacoes.verifications.length > 0 &&
        ligacoes.reviews.some((r) => r.name === 'G2'),
    };
    const { links: _l, ...resto } = f;
    const ficha: FichaNoRelatorio = {
      ...resto,
      seq: ev.seq,
      at: ev.at,
      recordedBy: ator(ev),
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
  const itensComFicha = new Set(fichasTodas.map((e) => texto(dados(e).item)));
  const anteriores = noPeriodo
    .filter((e) => gateDePessoaAprovado(e) && !itensComFicha.has(texto(dados(e).item)))
    .map((e) => ({ item: texto(dados(e).item), at: e.at, actor: ator(e) }));
  return {
    summary: {
      total: itens.length,
      fullyLinked: itens.filter((i) => i.state.fullyLinked).length,
      withFindingsOutsidePlan: itens.filter((i) => i.state.outsidePlan > 0).length,
      changedAfterApproval: itens.filter((i) => i.state.changedAfterApproval !== null).length,
      withoutDistinctReviewer: itens.filter((i) => !i.state.distinctReviewer).length,
      withoutBoardItem: itens.filter((i) => i.state.boardItems === 0).length,
      withoutApproval: itens.filter((i) => i.state.approval.status === 'not-approved').length,
    },
    items: itens,
    beforeChangeRecord: anteriores,
    redactedPaths: ocultar,
    notice: AVISO_DAS_MUDANCAS,
  };
}

export interface EntradaDeConciliacao {
  readonly ref: string;
  readonly commits: readonly CommitDaPrincipal[];
  readonly raso: boolean;
  readonly truncado: boolean;
}

export interface Conciliacao {
  readonly ref: string;
  readonly shallow: boolean;
  readonly truncated: boolean;
  readonly population: number;
  readonly covered: number;
  readonly orphans: readonly { readonly hash: string; readonly author: string; readonly at: string }[];
  readonly coveredBy: readonly {
    readonly hash: string;
    readonly item: string;
    readonly changeSeq: number;
    readonly via: 'commit' | 'tree' | 'pr' | 'merge';
  }[];
  readonly notice: string;
}

export const AVISO_DA_CONCILIACAO =
  'Cobertura = o commit consta numa ficha (hash, árvore, número do PR no assunto, ou merge de commit conhecido). Squash e rebase mudam o hash: sem número do PR na ficha, aparecem como órfãos para o auditor conferir. A lista vem do Git na hora de gerar o relatório, não do log.';

/** Cruza os commits da branch principal no período com as fichas do log inteiro. */
export function conciliar(todos: readonly EventoDeAuditoria[], e: EntradaDeConciliacao): Conciliacao {
  const fichas = todos
    .filter((x) => x.type === 'change')
    .map((x) => ({ seq: x.seq, d: x.data as unknown as DadosDaFicha }));
  const porCommit = new Map<string, { item: string; seq: number }>();
  const porArvore = new Map<string, { item: string; seq: number }>();
  const porPr = new Map<number, { item: string; seq: number }>();
  for (const { seq, d } of fichas) {
    const dono = { item: d.item, seq };
    porCommit.set(d.headCommit, dono);
    porArvore.set(d.headTree, dono);
    for (const c of d.commits.items) if (!porCommit.has(c.hash)) porCommit.set(c.hash, dono);
    if (d.pr?.number !== undefined) porPr.set(d.pr.number, dono);
  }
  const cobertos: Conciliacao['coveredBy'][number][] = [];
  const orfaos: Conciliacao['orphans'][number][] = [];
  for (const c of e.commits) {
    let via: 'commit' | 'tree' | 'pr' | 'merge' = 'commit';
    let dono = porCommit.get(c.hash);
    if (!dono) {
      dono = porArvore.get(c.tree);
      via = 'tree';
    }
    if (!dono && c.prNumber !== undefined) {
      dono = porPr.get(c.prNumber);
      via = 'pr';
    }
    if (!dono && c.parents.length > 1) {
      dono = c.parents
        .slice(1)
        .map((p) => porCommit.get(p))
        .find((x) => x !== undefined);
      via = 'merge';
    }
    if (dono) cobertos.push({ hash: c.hash, item: dono.item, changeSeq: dono.seq, via });
    else orfaos.push({ hash: c.hash, author: c.author, at: c.at });
  }
  return {
    ref: e.ref,
    shallow: e.raso,
    truncated: e.truncado,
    population: e.commits.length,
    covered: cobertos.length,
    orphans: orfaos,
    coveredBy: cobertos,
    notice: AVISO_DA_CONCILIACAO,
  };
}
