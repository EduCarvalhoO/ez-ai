// Gravação da ficha de mudança (ADR-0068): `workflow analyze --record` e o registro do G3. Junta o que o Git diz (commits,
// arquivos, linhas), o laudo da análise de coerência, os hashes da spec e as ligações com eventos já no log. Não grava
// código, diff nem mensagem de commit. Falha ao gravar a ficha nunca desfaz uma aprovação já registrada.
import { createHash } from 'node:crypto';
import {
  CAMINHO_DO_DESTINO_DO_HUB,
  type ItemDeBoardDaFicha,
  LIMITES_DA_FICHA,
  montarDadosDaFicha,
} from '../auditoria/ficha.js';
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import { lerAuditoria, registrarEvento } from '../auditoria/registro.js';
import { CAMINHO_DA_CONEXAO, lerConexao } from '../conectores/boards.js';
import { lerFotografiaDoBoard } from '../conectores/fotografia.js';
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import { escaparInvisiveis, problemaNoCaminhoDoProjeto } from '../seguranca/caminhos.js';
import { arquivoNoPlano } from '../workflow/analise.js';
import type { Contexto, ResultadoDoComando } from './base.js';
import { carregarConfiguracao, lerSeExiste } from './base.js';
import { laudoDoItem } from './spec.js';

export interface OpcoesDaFicha {
  readonly item: string;
  readonly trigger: 'analyze' | 'g3';
  readonly base?: string;
  /** Link do PR, informado pela pessoa ou pelo CI (o núcleo não chama a rede). */
  readonly pr?: string;
  /** Arquivo JSON (dentro do projeto) com a fotografia dos itens do board. */
  readonly itensDoBoard?: string;
  /** Seq e commit do G3 recém-gravado; sem ele, a ficha procura um G3 de pessoa no mesmo commit. */
  readonly aprovacao?: { readonly seq: number };
  /** HEAD que a pessoa viu ao aprovar (G3); se o git estiver em outro commit na hora de gravar, a ficha recusa. */
  readonly headEsperado?: string;
}

/** Mesmo padrão do nome do item no log (schema); `registrarEtapa` aceita o mesmo. */
const ITEM_DO_LOG = /^[a-z0-9][a-z0-9._/-]{0,63}$/;

const sha = (t: string): string => `sha256:${createHash('sha256').update(t, 'utf8').digest('hex')}`;
const PR_URL = /^https:\/\/[^\s/@]+\/[^\s]{1,250}$/;
const NUMERO_DO_PR = /\/(?:pull|pullrequest|pull-requests|merge_requests)\/(\d{1,9})(?:[/?#]|$)/;

/**
 * O EZProof grava a ficha sozinho em dois casos: a empresa configurou o hub (ADR-0068), ou o projeto ligou
 * `changeRecord: auto` na configuração (ADR-0069; o `init` liga em projeto novo). Projeto antigo sem a chave continua
 * como estava: um log com o evento `change` não abre em ezproof antigo, então quem liga é o dono do projeto.
 */
export async function fichaAutomaticaAtiva(ctx: Contexto): Promise<boolean> {
  if (ctx.leitorDeGit === undefined) return false;
  if (await ctx.arquivos.existe(CAMINHO_DO_DESTINO_DO_HUB)) return true;
  try {
    const config = await carregarConfiguracao(ctx.arquivos);
    return config.ok && config.valor.changeRecord === 'auto';
  } catch {
    // Configuração ilegível não pode impedir o gate de ser registrado; só não há ficha automática.
    return false;
  }
}

export function lerPr(pr: string): { ok: true; valor: { url: string; number?: number } } | { ok: false; erro: string } {
  const url = pr.trim();
  if (!PR_URL.test(url) || url.length > 300) {
    return { ok: false, erro: '--pr deve ser o link https do pull request (sem usuário nem senha nem token)' };
  }
  const n = NUMERO_DO_PR.exec(url)?.[1];
  return { ok: true, valor: { url, ...(n !== undefined ? { number: Number(n) } : {}) } };
}

const dadosDe = (e: EventoDeAuditoria): Record<string, unknown> => e.data as Record<string, unknown>;

/** Eventos já no log que dizem respeito a este commit: verificações com `commit` e gates G2/G3 do item com `headCommit`. */
export function ligacoesDoCommit(
  eventos: readonly EventoDeAuditoria[],
  item: string,
  commit: string,
): { verifications: number[]; reviews: number[]; omitidas: number } {
  const todas = {
    verifications: eventos.filter((e) => e.type === 'verification' && dadosDe(e).commit === commit).map((e) => e.seq),
    reviews: eventos
      .filter(
        (e) =>
          e.type === 'step' &&
          dadosDe(e).item === item &&
          (dadosDe(e).step === 'G2' || dadosDe(e).step === 'G3') &&
          dadosDe(e).headCommit === commit,
      )
      .map((e) => e.seq),
  };
  // O schema aceita até 100 por lista: ficam as mais recentes (o que vale é a última de cada nome).
  const cortar = (l: number[]): number[] => l.slice(-LIMITES_DA_FICHA.ligacoes);
  return {
    verifications: cortar(todas.verifications),
    reviews: cortar(todas.reviews),
    omitidas:
      todas.verifications.length -
      cortar(todas.verifications).length +
      (todas.reviews.length - cortar(todas.reviews).length),
  };
}

async function lerItensDoBoard(
  ctx: Contexto,
  caminho: string,
): Promise<{ ok: true; itens: readonly ItemDeBoardDaFicha[] } | { ok: false; erros: string[] }> {
  const problema = problemaNoCaminhoDoProjeto(caminho);
  if (problema) return { ok: false, erros: [`--board-items: ${escaparInvisiveis(problema)}`] };
  const texto = await lerSeExiste(ctx.arquivos, caminho).catch(() => undefined);
  if (texto === undefined)
    return { ok: false, erros: [`--board-items: não consegui ler "${escaparInvisiveis(caminho)}"`] };
  const lido = lerJsonSeguro(texto, { bytes: 256 * 1024, profundidade: 6 });
  if (!lido.ok)
    return { ok: false, erros: [`--board-items: ${escaparInvisiveis(lido.erros[0]?.mensagem ?? 'JSON inválido')}`] };
  const conexaoTexto = await lerSeExiste(ctx.arquivos, CAMINHO_DA_CONEXAO).catch(() => undefined);
  const conexao = conexaoTexto === undefined ? undefined : lerConexao(conexaoTexto);
  const r = lerFotografiaDoBoard(
    lido.valor,
    conexao?.ok ? conexao.conexao.board : undefined,
    ctx.relogio.agora().toISOString(),
  );
  return r.ok ? r : { ok: false, erros: r.erros.map((e) => `--board-items: ${escaparInvisiveis(e)}`) };
}

/** Monta e grava o evento `change`. Devolve a linha de resumo ou os erros (nada é gravado nesse caso). */
export async function gravarFicha(ctx: Contexto, o: OpcoesDaFicha): Promise<ResultadoDoComando> {
  const erro = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });
  if (!ITEM_DO_LOG.test(o.item)) {
    return erro(
      `item inválido para a ficha: "${escaparInvisiveis(o.item)}" (use letras minúsculas, números, ponto, hífen, barra ou sublinhado, até 64).`,
    );
  }
  if (ctx.leitorDeGit === undefined)
    return erro('este ambiente não lê o git; a ficha de mudança precisa dele (use a CLI).');
  let pr: { url: string; number?: number } | undefined;
  if (o.pr !== undefined) {
    const lido = lerPr(o.pr);
    if (!lido.ok) return erro(lido.erro);
    pr = lido.valor;
  }
  let boardItems: readonly ItemDeBoardDaFicha[] | undefined;
  if (o.itensDoBoard !== undefined) {
    const lido = await lerItensDoBoard(ctx, o.itensDoBoard);
    if (!lido.ok) return erro(...lido.erros);
    boardItems = lido.itens;
  }
  let git: Awaited<ReturnType<NonNullable<Contexto['leitorDeGit']>['mudanca']>>;
  try {
    git = await ctx.leitorDeGit.mudanca(o.base);
  } catch (e) {
    return erro(escaparInvisiveis(e instanceof Error ? e.message : String(e)));
  }
  if (o.headEsperado !== undefined && git.headCommit !== o.headEsperado) {
    return erro(
      `o commit mudou depois da aprovação (era ${o.headEsperado.slice(0, 7)}, agora ${git.headCommit.slice(0, 7)}); a ficha não foi gravada. Rode: ezproof workflow analyze ${escaparInvisiveis(o.item)} --record`,
    );
  }
  if (git.arquivos.length === 0 && git.commits.total === 0) {
    return erro(
      `nenhuma mudança em relação a "${escaparInvisiveis(git.baseRef)}"; a ficha ficaria vazia. Informe a base certa com --base <ref>.`,
    );
  }
  const paraAnalise = await laudoDoItem(
    ctx,
    o.item,
    git.arquivos.map((a) => a.path),
  );
  // Item sem spec, plano e tarefas (ou de nome que não vira pasta de spec) também tem ficha, marcada "sem spec";
  // só a análise explícita (`workflow analyze --record`) exige a spec.
  const semSpec = 'falha' in paraAnalise && paraAnalise.semSpec === true && o.trigger === 'g3';
  if ('falha' in paraAnalise && !semSpec) return paraAnalise.falha;
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return erro(escaparInvisiveis(lido.mensagem));
  const links = ligacoesDoCommit(lido.eventos, o.item, git.headCommit);
  // A aprovação precisa ser deste item, de pessoa, verificada e no MESMO commit da ficha.
  const g3 = lido.eventos
    .filter(
      (e) =>
        (o.aprovacao === undefined || e.seq === o.aprovacao.seq) &&
        e.type === 'step' &&
        e.result === 'verified' &&
        e.actor.type === 'human' &&
        dadosDe(e).item === o.item &&
        dadosDe(e).step === 'G3' &&
        dadosDe(e).headCommit === git.headCommit,
    )
    .map((e) => ({ seq: e.seq }))
    .at(-1);
  if (o.aprovacao !== undefined && g3 === undefined) {
    return erro(
      'a aprovação informada não é um G3 de pessoa deste item no commit atual; a ficha não foi gravada. Rode: ezproof workflow analyze --record',
    );
  }
  const laudo = 'laudo' in paraAnalise ? paraAnalise.laudo : undefined;
  const textos = 'textos' in paraAnalise ? paraAnalise.textos : undefined;
  const lf = (t: string): string => t.replace(/\r\n/g, '\n');
  const dados = montarDadosDaFicha({
    item: o.item,
    trigger: o.trigger,
    baseRef: git.baseRef,
    baseCommit: git.baseCommit,
    headCommit: git.headCommit,
    headTree: git.headTree,
    dirtyFiles: git.dirtyFiles,
    commits: git.commits,
    arquivos: git.arquivos,
    planejados: laudo?.citados ?? [],
    achados: laudo?.achados ?? [],
    noPlano: (c) => (laudo ? arquivoNoPlano(laudo.citados, c) : false),
    ...(laudo && textos
      ? {
          spec: {
            // CRLF e LF dão o mesmo hash: o mesmo texto no Windows e no Linux não vira "spec alterada".
            spec: sha(lf(textos.spec)),
            plan: sha(lf(textos.plano)),
            tasks: sha(lf(textos.tarefas)),
            criteria: laudo.criterios.length,
          },
        }
      : {}),
    ligacoesOmitidas: links.omitidas,
    links: { verifications: links.verifications, reviews: links.reviews },
    ...(pr ? { pr } : {}),
    ...(g3 ? { approval: { seq: g3.seq, headCommit: git.headCommit } } : {}),
    ...(boardItems ? { boardItems } : {}),
  });
  let gravado: EventoDeAuditoria;
  try {
    gravado = await registrarEvento(ctx, {
      type: 'change',
      result: 'executed',
      data: dados as unknown as Record<string, unknown>,
    });
  } catch (e) {
    return erro(`não consegui gravar a ficha: ${escaparInvisiveis(e instanceof Error ? e.message : String(e))}`);
  }
  const avisos = [
    ...(semSpec ? [`aviso: o item não tem spec, plano e tarefas; a ficha sai marcada "sem spec".`] : []),
    ...(dados.omitted !== undefined
      ? [
          'aviso: a ficha passou do limite da linha do log; listas cortadas e contadas em "omitted" (o digest cobre todos).',
        ]
      : []),
    ...(git.dirtyFiles > 0
      ? [
          `aviso: ${git.dirtyFiles} arquivo(s) com mudança não commitada ou novo; a ficha cobre só o commit ${git.headCommit.slice(0, 7)}.`,
        ]
      : []),
    ...(dados.files.total > dados.files.items.length
      ? [
          `aviso: ${dados.files.total} arquivos; a ficha lista os ${dados.files.items.length} primeiros e guarda o hash de todos.`,
        ]
      : []),
    ...(boardItems === undefined
      ? [
          'aviso: nenhum item do board ligado (use --board-items <arquivo.json>); o relatório mostra "sem item vinculado".',
        ]
      : []),
  ];
  return {
    code: 0,
    output: [
      `ficha de mudança gravada (evento ${gravado.seq}): ${o.item} no commit ${git.headCommit.slice(0, 7)}, ${dados.files.total} arquivo(s), +${dados.files.added} -${dados.files.deleted}, ${dados.findings.length} achado(s).`,
    ],
    erros: avisos,
  };
}
