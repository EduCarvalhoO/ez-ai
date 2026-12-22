// Comando `learn` (Sprint 23, passo 8): aprendizado com revisão humana. Propõe gotchas a partir dos gates recusados no
// log de auditoria; nada entra na memória sem uma pessoa aceitar. O texto vem de um modelo fixo (só identificadores do
// log, nunca texto livre de conversa) e passa no scan de conteúdo antes de entrar. Agente não aceita nem rejeita:
// é o ponto contra memória envenenada (uma instrução injetada não vira regra permanente).
import { lerAuditoria } from '../auditoria/registro.js';
import { escanearTexto } from '../seguranca/scan.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { type Contexto, lerSeExiste, passoAPasso, type ResultadoDoComando } from './base.js';
import { RECUSA_DE_AGENTE } from './auditoria.js';

export const CAMINHO_DAS_PROPOSTAS = '.harness/learn/proposals.json';
export const CAMINHO_DOS_GOTCHAS = 'docs/gotchas.md';

interface Proposta {
  readonly id: string;
  readonly kind: 'gotcha';
  readonly text: string;
  readonly evidence: { readonly seq: number; readonly hash: string };
  status: 'pending' | 'accepted' | 'rejected';
}

const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

async function lerPropostas(ctx: Contexto): Promise<Proposta[] | string> {
  const texto = await lerSeExiste(ctx.arquivos, CAMINHO_DAS_PROPOSTAS);
  if (texto === undefined) return [];
  try {
    const lido = JSON.parse(texto) as { proposals?: Proposta[] };
    return Array.isArray(lido.proposals) ? lido.proposals : [];
  } catch {
    return `${CAMINHO_DAS_PROPOSTAS} não é JSON válido; corrija ou apague o arquivo.`;
  }
}

const gravarPropostas = (ctx: Contexto, propostas: readonly Proposta[]) =>
  ctx.arquivos.gravar(CAMINHO_DAS_PROPOSTAS, `${JSON.stringify({ learnVersion: 0, proposals: propostas }, null, 2)}\n`);

/** Texto de modelo fixo: só identificadores do log entram. Também serve para conferir uma proposta antes de aceitar. */
function textoDaProposta(e: { readonly seq: number; readonly hash: string; readonly data: unknown }): string {
  const d = e.data as { item?: string; step?: string; agent?: string; cycle?: number };
  return `- ${d.step} do item "${d.item}" foi recusado pelo gate (ciclo ${d.cycle ?? 0}, agente ${d.agent}). Antes de repetir esse tipo de entrega, revise o motivo da recusa. Evidência: evento ${e.seq} do log de auditoria (${e.hash.slice(0, 8)}).`;
}

/** `learn`: propõe (grava só a lista de propostas pendentes; docs/ não é tocado). */
export async function proporAprendizado(ctx: Contexto, o: { readonly dryRun: boolean }): Promise<ResultadoDoComando> {
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return falha(escaparInvisiveis(lido.mensagem));
  const existentes = await lerPropostas(ctx);
  if (typeof existentes === 'string') return falha(existentes);
  const porId = new Map(existentes.map((p) => [p.id, p]));
  let novas = 0;
  for (const e of lido.eventos) {
    if (e.type !== 'step' || e.result !== 'failed') continue;
    const d = e.data as { item?: string; step?: string; agent?: string; cycle?: number };
    if (typeof d.item !== 'string' || typeof d.step !== 'string' || typeof d.agent !== 'string') continue;
    const id = e.hash.slice(0, 8);
    if (porId.has(id)) continue;
    porId.set(id, {
      id,
      kind: 'gotcha',
      text: textoDaProposta(e),
      evidence: { seq: e.seq, hash: e.hash },
      status: 'pending',
    });
    novas++;
  }
  const todas = [...porId.values()];
  const pendentes = todas.filter((p) => p.status === 'pending');
  if (!o.dryRun && novas > 0) await gravarPropostas(ctx, todas);
  return {
    code: 0,
    output: [
      o.dryRun
        ? 'dry-run: nada foi gravado.'
        : `${novas} proposta(s) nova(s); ${pendentes.length} pendente(s) em ${CAMINHO_DAS_PROPOSTAS}`,
      ...pendentes.map((p) => `  ${p.id}: ${escaparInvisiveis(p.text)}`),
      ...(pendentes.length > 0
        ? [
            'para decidir (só uma pessoa, no terminal, dentro da pasta do projeto):',
            '  ezproof learn accept <id>   grava a linha em docs/gotchas.md',
            '  ezproof learn reject <id>   descarta a proposta',
            'esperado: "aceita" ou "rejeitada"; depois revise o diff do docs/gotchas.md antes de commitar.',
          ]
        : []),
    ],
    erros: [],
  };
}

/** `learn accept|reject <id>`: só pessoa. Aceitar passa o texto pelo scan e acrescenta a linha ao docs/gotchas.md. */
export async function decidirProposta(
  ctx: Contexto,
  acao: 'accept' | 'reject',
  id: string | undefined,
): Promise<ResultadoDoComando> {
  if (ctx.tipoDeAtor === 'agent') return falha(`learn ${acao}: ${RECUSA_DE_AGENTE}`);
  if (!id) return falha(`uso: ezproof learn ${acao} <id>`);
  const propostas = await lerPropostas(ctx);
  if (typeof propostas === 'string') return falha(propostas);
  const p = propostas.find((x) => x.id === id);
  if (!p)
    return falha(
      `proposta "${escaparInvisiveis(id)}" não existe; rode "ezproof learn" para listar.\n${passoAPasso(ctx.arquivos.raiz, ['ezproof learn'], 'a lista de propostas com o id de cada uma; depois repita o comando com o id certo')}`,
    );
  if (p.status !== 'pending') return falha(`proposta ${p.id} já está ${p.status}.`);
  if (acao === 'accept') {
    // A proposta mora num arquivo editável: o texto é refeito a partir do evento do log e precisa ser idêntico (memória envenenada).
    const log = await lerAuditoria(ctx.arquivos);
    if (!log.ok) return falha(escaparInvisiveis(log.mensagem));
    const evento = log.eventos.find((x) => x.hash === p.evidence.hash && x.type === 'step' && x.result === 'failed');
    if (!evento || textoDaProposta(evento) !== p.text) {
      return falha(
        `proposta ${p.id} recusada: o texto não confere com o evento do log de auditoria (arquivo de propostas alterado?). Rode "ezproof learn" de novo ou apague ${CAMINHO_DAS_PROPOSTAS}.`,
      );
    }
    const achados = escanearTexto(CAMINHO_DOS_GOTCHAS, p.text);
    if (achados.length > 0) {
      return falha(`proposta ${p.id} recusada pelo scan de conteúdo: ${achados.map((a) => a.mensagem).join('; ')}`);
    }
    const base =
      (await lerSeExiste(ctx.arquivos, CAMINHO_DOS_GOTCHAS)) ??
      '# Gotchas do projeto\n\n> Status: Rascunho · Linhas aceitas por uma pessoa via "ezproof learn accept".\n';
    await ctx.arquivos.gravar(CAMINHO_DOS_GOTCHAS, `${base.replace(/\n*$/, '\n')}${p.text}\n`);
  }
  p.status = acao === 'accept' ? 'accepted' : 'rejected';
  await gravarPropostas(ctx, propostas);
  return {
    code: 0,
    output:
      acao === 'accept'
        ? [`aceita: linha acrescentada a ${CAMINHO_DOS_GOTCHAS}:`, `  ${escaparInvisiveis(p.text)}`]
        : ['rejeitada'],
    erros: [],
  };
}
