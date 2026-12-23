// Comandos `workflow` (ADR-0031): `status` mostra onde o item está e `etapa` registra uma etapa ou gate na auditoria.
// O estado vem do log; `ciclo` e `rodada` do evento são calculados pelo motor, nunca informados pelo chamador.
import type { AssinaturaDoGate } from '../auditoria/evento.js';
import type { Consumo, EventoDeAuditoria } from '../auditoria/evento.js';
import { lerAuditoria, registrarEvento } from '../auditoria/registro.js';
import { ETAPAS, RESULTADOS } from '../auditoria/schema.js';
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import { escaparInvisiveis, problemaNoCaminhoDoProjeto } from '../seguranca/caminhos.js';
import { type ProblemaDeDocumento, tipoPeloCaminho, verificarCompletude } from '../workflow/completude.js';
import { CAMINHO_DO_ESTADO_JSON, CAMINHO_DO_ESTADO_MD, estadoEmMarkdown, montarEstado } from '../workflow/estado.js';
import { CAMINHO_DO_WORKFLOW, validarConfiguracaoDoWorkflow } from '../workflow/configuracao.js';
import {
  avancar,
  type ConfiguracaoDoWorkflow,
  type EstadoDoWorkflow,
  type Etapa,
  estadoDoItem,
  modoDoItem,
  classeDeModelo,
  type ResultadoDaEtapa,
  WORKFLOW_PADRAO,
} from '../workflow/motor.js';
import { aplicarModo, DEFINICAO_DOS_MODOS, ehModo, sugerirModo, type ModoDeWorkflow } from '../workflow/modos.js';
import { conferirSpecDoG1 } from './spec.js';
import { type Contexto, lerSeExiste, type ResultadoDoComando } from './base.js';
import { fichaAutomaticaAtiva, gravarFicha } from './ficha.js';

const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

export async function carregarConfiguracaoDoWorkflow(
  ctx: Contexto,
): Promise<{ ok: true; cfg: ConfiguracaoDoWorkflow } | { ok: false; erros: string[] }> {
  const texto = await lerSeExiste(ctx.arquivos, CAMINHO_DO_WORKFLOW);
  if (texto === undefined) return { ok: true, cfg: WORKFLOW_PADRAO };
  const r = validarConfiguracaoDoWorkflow(texto);
  if (r.ok) return { ok: true, cfg: r.valor };
  return {
    ok: false,
    erros: r.erros.map((e) => `${CAMINHO_DO_WORKFLOW}${e.caminho}: ${escaparInvisiveis(e.mensagem)} [${e.rule}]`),
  };
}

function descrever(e: EstadoDoWorkflow, cfg: ConfiguracaoDoWorkflow = WORKFLOW_PADRAO): string[] {
  const linhas = [
    `item ${escaparInvisiveis(e.item)}: ${e.situacao} (modo ${e.modo}: ${DEFINICAO_DOS_MODOS[e.modo].resumo})`,
    e.permitidas.length > 0 ? `próximas etapas aceitas: ${e.permitidas.join(' ou ')}` : 'nenhuma etapa pendente',
    `ciclos de documentação: ${e.ciclosDeDocumentacao}; ciclos de código: ${e.ciclosDeCodigo}; rodadas humanas: ${e.round}; ajustes do G1: ${e.ajustesDoG1}`,
  ];
  const classes = e.permitidas.flatMap((p) => {
    const c = classeDeModelo(p, cfg);
    return c ? [`${p}=${c}`] : [];
  });
  if (classes.length > 0)
    linhas.push(
      `classe de modelo sugerida: ${classes.join(', ')} (light, standard ou strong; o ambiente escolhe o modelo)`,
    );
  if (e.situacao === 'aguarda-decisao-humana') {
    linhas.push('decisão humana pendente: registre E1 (recomendado, volta ao plano) ou E3 (ajuste dentro do plano).');
  }
  if (e.motivoDaEscala !== undefined) {
    linhas.push(`disjuntor aberto: ${escaparInvisiveis(e.motivoDaEscala)}; nenhum agente avança até a decisão humana.`);
  }
  linhas.push(
    `janela desde a última decisão humana: ${e.janela.passos} passos, ${e.janela.tokens} tokens, ${Math.round(e.janela.minutosAtivos)} min ativos`,
  );
  if (e.propoeReplanejar) linhas.push('recomendação: replanejar o item (ajustes ou rodadas demais).');
  if (e.ignorados.length > 0) linhas.push(`ignoradas (não contam como aprovadas): ${e.ignorados.join(', ')}`);
  for (const d of e.desvios) linhas.push(`aviso: evento fora da ordem no log (${escaparInvisiveis(d)})`);
  return linhas;
}

export async function statusDoWorkflow(ctx: Contexto, item: string): Promise<ResultadoDoComando> {
  const cfg = await carregarConfiguracaoDoWorkflow(ctx);
  if (!cfg.ok) return falha(...cfg.erros);
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return falha(escaparInvisiveis(lido.mensagem));
  return { code: 0, output: descrever(estadoDoItem(lido.eventos, item, cfg.cfg), cfg.cfg), erros: [] };
}

export interface OpcoesDeEtapa {
  readonly item: string;
  readonly step: string;
  readonly result: string;
  readonly agent: string;
  /** Caminho (dentro do projeto) de um JSON com o consumo do ambiente; sem ele o consumo é "indisponivel". */
  readonly consumoArquivo?: string;
  /** Documento (ficha, spec, ADR) que precisa passar no verificador de completude, quando a etapa o exige. */
  readonly document?: string;
  /** Arquivo de evidência não vazio (por exemplo o relatório de testes), quando a etapa o exige. */
  readonly evidence?: string;
  /** Modo escolhido pela pessoa (light, medium ou complex); só no primeiro evento do item. */
  readonly mode?: string;
  /** Modo que o agente sugeriu, gravado junto para medir divergências. */
  readonly suggestedMode?: string;
  /** Canal da aprovação humana (ADR-0045, ADR-0048, ADR-0051). */
  readonly canal?: 'mcp-elicitation' | 'cli-tty' | 'webauthn';
  /** Assinatura da chave externa e a cabeça do log sobre a qual foi feita (ADR-0051). */
  readonly assinatura?: { readonly dados: AssinaturaDoGate; readonly cabeca: string | null };
  /** Commit que a pessoa viu ao aprovar (G2/G3, projeto com hub): se o HEAD mudou até a gravação, nada é gravado. */
  readonly headEsperado?: string;
}

const CICLO_DE_DOCUMENTACAO: readonly Etapa[] = ['E1', 'E2', 'G0'];
const CICLO_DE_CODIGO: readonly Etapa[] = ['E3', 'G2', 'E4'];

async function lerConsumo(ctx: Contexto, caminho: string | undefined): Promise<Consumo | string> {
  if (caminho === undefined) return { source: 'unavailable' };
  const problema = problemaNoCaminhoDoProjeto(caminho);
  if (problema) return `--usage: ${escaparInvisiveis(problema)}`;
  const conteudo = await lerSeExiste(ctx.arquivos, caminho);
  if (conteudo === undefined) return `--usage: "${escaparInvisiveis(caminho)}" não existe`;
  const lido = lerJsonSeguro(conteudo, { bytes: 4096, profundidade: 3 });
  if (!lido.ok) return `--usage: ${escaparInvisiveis(lido.erros[0]?.mensagem ?? 'JSON inválido')}`;
  if (typeof lido.valor !== 'object' || lido.valor === null || Array.isArray(lido.valor)) {
    return '--usage: o arquivo deve ser um objeto JSON';
  }
  return lido.valor as Consumo; // o contrato do evento confere os campos ao gravar
}

/** Apelidos em português que a ajuda mostra; o log guarda sempre o valor em inglês. */
const APELIDOS_DE_RESULTADO: Readonly<Record<string, ResultadoDaEtapa>> = {
  solicitado: 'requested',
  executado: 'executed',
  verificado: 'verified',
  falhou: 'failed',
  ignorado: 'skipped',
};

/** Resultado em português vira o valor em inglês do log; qualquer outro texto passa como veio. */
export function normalizarResultado(resultado: string): string {
  return Object.hasOwn(APELIDOS_DE_RESULTADO, resultado) ? (APELIDOS_DE_RESULTADO[resultado] as string) : resultado;
}

export async function registrarEtapa(ctx: Contexto, entrada: OpcoesDeEtapa): Promise<ResultadoDoComando> {
  const o: OpcoesDeEtapa = { ...entrada, result: normalizarResultado(entrada.result) };
  if (!(ETAPAS as readonly string[]).includes(o.step)) {
    return falha(`etapa desconhecida: ${escaparInvisiveis(o.step)}`, `Etapas válidas: ${ETAPAS.join(', ')}.`);
  }
  if (!(RESULTADOS as readonly string[]).includes(o.result)) {
    return falha(
      `resultado desconhecido: ${escaparInvisiveis(o.result)}`,
      `Resultados válidos: ${RESULTADOS.join(', ')} (também aceitos em português: ${Object.keys(APELIDOS_DE_RESULTADO).join(', ')}).`,
    );
  }
  if (!/^[a-z0-9][a-z0-9._/-]{0,63}$/.test(o.item)) {
    return falha(
      `item inválido: "${escaparInvisiveis(o.item)}". Use só letras minúsculas, números, ponto, hífen, barra ou sublinhado, começando por letra ou número (até 64 caracteres).`,
      'Exemplos: login, 1.1, pagamento-pix',
    );
  }
  const etapa = o.step as Etapa;
  const resultado = o.result as ResultadoDaEtapa;
  const cfg = await carregarConfiguracaoDoWorkflow(ctx);
  if (!cfg.ok) return falha(...cfg.erros);
  if (
    cfg.cfg.approval?.requireKey === true &&
    (o.step === 'G1' || o.step === 'G3') &&
    o.result !== 'requested' &&
    (o.canal !== 'webauthn' || o.assinatura === undefined)
  ) {
    return falha(
      `${o.step} neste projeto exige a chave externa da pessoa (approval.requireKey em ${CAMINHO_DO_WORKFLOW}); nada foi gravado.`,
      `Peça à pessoa responsável que rode no terminal dela: ezproof workflow step ${escaparInvisiveis(o.item)} ${o.step} ${escaparInvisiveis(o.result)} --agent human --with-key`,
    );
  }
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return falha(escaparInvisiveis(lido.mensagem));
  const primeiro = !lido.eventos.some((e) => e.type === 'step' && (e.data as { item?: unknown }).item === o.item);
  for (const [rotulo, valor] of [
    ['--mode', o.mode],
    ['--suggested-mode', o.suggestedMode],
  ] as const) {
    if (valor !== undefined && !ehModo(valor)) return falha(`${rotulo}: use light, medium ou complex`);
    if (valor !== undefined && !primeiro) {
      return falha(
        `${rotulo} só vale no primeiro evento do item; o modo de "${escaparInvisiveis(o.item)}" já é ${modoDoItem(lido.eventos, o.item)}. Para mudar de modo, abra um item novo.`,
      );
    }
  }
  const modo: ModoDeWorkflow = primeiro && ehModo(o.mode) ? o.mode : modoDoItem(lido.eventos, o.item);
  const efetiva = aplicarModo(cfg.cfg, modo);
  const antes = { ...estadoDoItem(lido.eventos, o.item, cfg.cfg), modo };
  const base = primeiro ? { ...antes, permitidas: estadoDoItem([], o.item, efetiva).permitidas } : antes;
  const t = avancar(base, etapa, resultado, efetiva);
  if (!t.ok) {
    const item = escaparInvisiveis(o.item);
    const proximas = antes.permitidas;
    return falha(
      `${item}: ${t.reason}`,
      ...(proximas.length > 0
        ? [
            `falta registrar ${proximas.join(' ou ')} antes de ${escaparInvisiveis(o.step)}. Passo a passo, no terminal, dentro da pasta do projeto (${ctx.arquivos.raiz}):`,
            `  1. Rode: ezproof workflow step ${item} ${proximas[0]} <requested|executed|verified|failed|skipped> --agent <id>`,
            '  2. Esperado: uma linha "registrado: ..." e o estado novo; depois repita o comando que foi recusado.',
            `  3. Para ver o estado a qualquer momento: ezproof workflow status ${item}`,
            ...(proximas.some((p) => p === 'G1' || p === 'G3')
              ? ['  G1 e G3 são aprovação humana: só uma pessoa os registra, no próprio terminal, não um agente.']
              : []),
          ]
        : []),
    );
  }
  if (etapa === 'G1' && resultado === 'verified') {
    const recusaSpec = await conferirSpecDoG1(ctx, o.item, cfg.cfg, modo);
    if (recusaSpec.length > 0) return falha(...recusaSpec);
  }
  const exigida = (resultado === 'executed' || resultado === 'verified') && cfg.cfg.outputs?.[etapa];
  if (exigida) {
    const recusa = await conferirSaida(ctx, etapa, exigida, o);
    if (recusa.length > 0) return falha(...recusa);
  }
  // Ficha de mudança (ADR-0068): em projeto com hub, G2/G3 guardam o commit exato em que foram dados.
  const fichaAtiva = (etapa === 'G2' || etapa === 'G3') && (await fichaAutomaticaAtiva(ctx));
  const cabeca = fichaAtiva ? await ctx.leitorDeGit?.cabeca() : undefined;
  if (cabeca !== undefined && o.headEsperado !== undefined && cabeca.commit !== o.headEsperado) {
    return falha(
      `o commit mudou enquanto você confirmava (era ${o.headEsperado.slice(0, 7)}, agora ${cabeca.commit.slice(0, 7)}); nada foi gravado.`,
      'Rode o comando de novo para aprovar o commit atual.',
    );
  }
  const consumo = await lerConsumo(ctx, o.consumoArquivo);
  if (typeof consumo === 'string') return falha(consumo);
  const agora = ctx.relogio.agora().toISOString();
  const ciclo = CICLO_DE_DOCUMENTACAO.includes(etapa)
    ? antes.ciclosDeDocumentacao
    : CICLO_DE_CODIGO.includes(etapa)
      ? antes.ciclosDeCodigo
      : 0;
  let gravado: EventoDeAuditoria;
  try {
    gravado = await registrarEvento(ctx, {
      type: 'step',
      result: resultado,
      ...(resultado === 'failed' ? { reasonCode: 'validation-rejected' as const } : {}),
      ...(resultado === 'skipped' ? { reasonCode: 'skipped-by-user' as const } : {}),
      ...(o.assinatura ? { previousEsperado: o.assinatura.cabeca } : {}),
      data: {
        item: o.item,
        step: etapa,
        agent: o.agent,
        ...(primeiro && ehModo(o.mode) ? { mode: o.mode } : {}),
        ...(primeiro && ehModo(o.suggestedMode) ? { suggestedMode: o.suggestedMode } : {}),
        ...(o.canal ? { channel: o.canal } : {}),
        ...(o.assinatura ? { keyApproval: o.assinatura.dados } : {}),
        ...(cabeca ? { headCommit: cabeca.commit } : {}),
        cycle: ciclo,
        round: antes.round,
        start: agora,
        end: agora,
        usage: consumo,
      },
    });
  } catch (erro: unknown) {
    return falha(escaparInvisiveis(erro instanceof Error ? erro.message : String(erro)));
  }
  // Um log lido por comando (M3): se ninguém gravou entre a leitura e a trava, a corrente é a lida mais o evento novo.
  const todos =
    gravado.previous === (lido.eventos.at(-1)?.hash ?? null)
      ? [...lido.eventos, gravado]
      : await lerAuditoria(ctx.arquivos).then((r) => (r.ok ? r.eventos : []));
  await gravarEstado(ctx, false, todos).catch(() => undefined);
  const depois = estadoDoItem(todos, o.item, cfg.cfg);
  // G3 de pessoa aprovado: a ficha da mudança vai para o log logo depois. Se não der, a aprovação já registrada fica e o aviso explica.
  const avisos: string[] = [];
  if (cabeca !== undefined && etapa === 'G3' && resultado === 'verified') {
    const ficha = await gravarFicha(ctx, {
      item: o.item,
      trigger: 'g3',
      aprovacao: { seq: gravado.seq },
      headEsperado: cabeca.commit,
    }).catch((e: unknown) => ({ code: 1 as const, output: [], erros: [e instanceof Error ? e.message : String(e)] }));
    avisos.push(
      ...(ficha.code === 0
        ? ficha.output
        : [
            `aviso: a aprovação foi registrada, mas a ficha de mudança não: ${escaparInvisiveis(ficha.erros.join('; '))}. Rode: ezproof workflow analyze ${escaparInvisiveis(o.item)} --record`,
          ]),
    );
  }
  return {
    code: 0,
    output: [`registrado: ${etapa} ${resultado}`, ...descrever(depois, cfg.cfg), ...avisos],
    erros: [],
  };
}

/**
 * Pergunta algo à pessoa no terminal interativo e devolve a linha digitada. A CLI só a fornece quando stdin e stderr
 * são um terminal (TTY); `undefined` = não há terminal (agente, pipe, CI).
 */
export type PerguntarNoTerminal = (pergunta: string) => Promise<string | undefined>;

const ETAPAS_DE_PESSOA: readonly string[] = ['G1', 'G3'];

/**
 * `workflow step` pela CLI (A2, ADR-0048). G1 e G3 (exceto `requested`) são de pessoa: o ator autodeclarado por
 * variável de ambiente não basta (um agente fora do Claude Code vira `human`), então exige terminal interativo e a
 * confirmação digitada do nome do item. É uma barreira, não uma prova: quem controla um pseudo-terminal ainda pode
 * digitar. O canal fica no evento (`cli-tty`).
 */
export async function registrarEtapaPelaCli(
  ctx: Contexto,
  o: OpcoesDeEtapa,
  perguntar: PerguntarNoTerminal | undefined,
): Promise<ResultadoDoComando> {
  o = { ...o, result: normalizarResultado(o.result) };
  if (!ETAPAS_DE_PESSOA.includes(o.step) || o.result === 'requested') return registrarEtapa(ctx, o);
  const item = escaparInvisiveis(o.item);
  if (ctx.tipoDeAtor !== 'human') {
    return falha(
      `${o.step} é aprovação de pessoa e o ambiente indica ${ctx.tipoDeAtor === 'ci' ? 'CI' : 'um agente'}; nada foi gravado.`,
      'Peça à pessoa responsável que rode o comando no terminal dela (ou que aprove pelo clique na IDE).',
    );
  }
  if (perguntar === undefined) {
    return falha(
      `${o.step} pela CLI exige terminal interativo (a entrada não é um terminal); nada foi gravado.`,
      'Peça à pessoa responsável que rode o comando no terminal dela (ou que aprove pelo clique na IDE).',
    );
  }
  // Projeto com hub: o commit aprovado é o HEAD de AGORA, mostrado antes da confirmação e conferido depois dela.
  const cabeca = o.step === 'G3' && (await fichaAutomaticaAtiva(ctx)) ? await ctx.leitorDeGit?.cabeca() : undefined;
  const resposta = await perguntar(
    `Registrar ${o.step} ${o.result} do item "${item}" como decisão SUA, gravada no log de auditoria.${cabeca ? `\nCommit aprovado: ${cabeca.commit.slice(0, 12)} (HEAD de agora).` : ''}\nPara confirmar, digite o nome do item (${item}): `,
  );
  if (resposta?.trim() !== o.item) return falha('a confirmação não confere com o nome do item; nada foi gravado.');
  return registrarEtapa(
    { ...ctx, tipoDeAtor: 'human' },
    { ...o, canal: 'cli-tty', ...(cabeca ? { headEsperado: cabeca.commit } : {}) },
  );
}

/** Lê um arquivo do projeto numa só operação (sem checar antes), com mensagem clara quando falha. */
async function lerDoProjeto(
  ctx: Contexto,
  rotulo: string,
  caminho: string,
): Promise<{ texto: string } | { erro: string }> {
  const problema = problemaNoCaminhoDoProjeto(caminho);
  if (problema) return { erro: `${rotulo}: ${escaparInvisiveis(problema)}` };
  try {
    return { texto: await ctx.arquivos.read(caminho) };
  } catch {
    return { erro: `${rotulo}: não consegui ler "${escaparInvisiveis(caminho)}"` };
  }
}

function linhasDoProblema(caminho: string, p: ProblemaDeDocumento): string {
  return `${escaparInvisiveis(caminho)}:${p.linha} ${p.severidade} [${p.rule}] ${p.mensagem}`;
}

async function conferirSaida(
  ctx: Contexto,
  etapa: Etapa,
  exigida: { readonly document?: boolean; readonly evidence?: boolean },
  o: OpcoesDeEtapa,
): Promise<string[]> {
  const erros: string[] = [];
  if (exigida.document) {
    if (!o.document) erros.push(`${etapa} exige --document <arquivo> (regra de saída do .harness/workflow.json)`);
    else {
      const lido = await lerDoProjeto(ctx, '--document', o.document);
      if ('erro' in lido) erros.push(lido.erro);
      else {
        const graves = verificarCompletude(lido.texto, tipoPeloCaminho(o.document)).filter(
          (p) => p.severidade === 'erro',
        );
        for (const p of graves) erros.push(linhasDoProblema(o.document, p));
        if (graves.length > 0)
          erros.push(`${etapa} recusada: documentação incompleta ou pouco clara (${graves.length} erro(s))`);
      }
    }
  }
  if (exigida.evidence) {
    if (!o.evidence) erros.push(`${etapa} exige --evidence <arquivo> (regra de saída do .harness/workflow.json)`);
    else {
      const lido = await lerDoProjeto(ctx, '--evidence', o.evidence);
      if ('erro' in lido) erros.push(lido.erro);
      else if (lido.texto.trim().length === 0) erros.push(`--evidence: "${escaparInvisiveis(o.evidence)}" está vazio`);
    }
  }
  return erros;
}

/** `workflow docs <arquivo>`: confere a completude de uma ficha, spec ou ADR (erros bloqueiam; avisos não). */
export async function verificarDocumento(ctx: Contexto, caminho: string): Promise<ResultadoDoComando> {
  const lido = await lerDoProjeto(ctx, 'document', caminho);
  if ('erro' in lido) return falha(lido.erro);
  const problemas = verificarCompletude(lido.texto, tipoPeloCaminho(caminho));
  const erros = problemas.filter((p) => p.severidade === 'erro');
  const avisos = problemas.filter((p) => p.severidade === 'aviso');
  const saida = [
    ...avisos.map((p) => linhasDoProblema(caminho, p)),
    erros.length === 0 ? 'OK: documentação completa' : `${erros.length} erro(s) de completude`,
  ];
  return { code: erros.length === 0 ? 0 : 1, output: saida, erros: erros.map((p) => linhasDoProblema(caminho, p)) };
}

/**
 * `workflow resume`: lista os itens ainda abertos (o log é o ponto de retomada), há quanto tempo estão sem evento, o
 * que cada um espera e o que a próxima etapa exige. Item sem evento há mais de `stalledMinutes` aparece como parado.
 */
/** Regenera `.harness/state/` a partir do log. `dryRun` só descreve; sem log legível, nada é gravado. */
export async function gravarEstado(
  ctx: Contexto,
  dryRun: boolean,
  eventosJaLidos?: readonly EventoDeAuditoria[],
): Promise<ResultadoDoComando> {
  const cfg = await carregarConfiguracaoDoWorkflow(ctx);
  if (!cfg.ok) return falha(...cfg.erros);
  let eventos = eventosJaLidos;
  if (eventos === undefined) {
    const lido = await lerAuditoria(ctx.arquivos);
    if (!lido.ok) return falha(escaparInvisiveis(lido.mensagem));
    eventos = lido.eventos;
  }
  const estado = montarEstado(eventos, cfg.cfg, ctx.relogio.agora().toISOString());
  if (!dryRun) {
    await ctx.arquivos.gravar(CAMINHO_DO_ESTADO_JSON, `${JSON.stringify(estado, null, 2)}\n`);
    await ctx.arquivos.gravar(CAMINHO_DO_ESTADO_MD, estadoEmMarkdown(estado));
  }
  return {
    code: 0,
    output: [
      dryRun ? 'dry-run: nada foi gravado.' : `estado gravado em ${CAMINHO_DO_ESTADO_MD} e ${CAMINHO_DO_ESTADO_JSON}`,
      `itens: ${estado.items.length}`,
    ],
    erros: [],
  };
}

/**
 * Motivo pelo qual o próximo passo do item é só de pessoa (decisão humana após escala ou só G1/G3 aceitos), ou
 * `undefined` se um agente pode seguir. Usado pelo MCP para não destravar o disjuntor sem pessoa (Sprint 23).
 */
export async function motivoDeSoPessoa(ctx: Contexto, item: string): Promise<string | undefined> {
  const cfg = await carregarConfiguracaoDoWorkflow(ctx);
  if (!cfg.ok) return undefined;
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return undefined;
  const e = estadoDoItem(lido.eventos, item, cfg.cfg);
  if (e.situacao === 'aguarda-decisao-humana') {
    return 'o item aguarda decisão humana (disjuntor aberto ou rodada de revisão): só uma pessoa destrava, na CLI';
  }
  if (e.permitidas.length > 0 && e.permitidas.every((p) => p === 'G1' || p === 'G3')) {
    return `a próxima etapa (${e.permitidas.join(' ou ')}) é aprovação humana`;
  }
  return undefined;
}

export async function retomarWorkflow(ctx: Contexto): Promise<ResultadoDoComando> {
  const cfg = await carregarConfiguracaoDoWorkflow(ctx);
  if (!cfg.ok) return falha(...cfg.erros);
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return falha(escaparInvisiveis(lido.mensagem));
  const itens: string[] = [];
  for (const e of lido.eventos) {
    const item = e.type === 'step' ? (e.data as { item?: unknown }).item : undefined;
    if (typeof item === 'string' && !itens.includes(item)) itens.push(item);
  }
  const limite = cfg.cfg.stalledMinutes ?? 120;
  const agora = ctx.relogio.agora().getTime();
  const saida: string[] = [];
  for (const item of itens) {
    const estado = estadoDoItem(lido.eventos, item, cfg.cfg);
    if (estado.situacao === 'concluido') continue;
    const parado =
      estado.janela.ultimoEm === undefined ? 0 : Math.max(0, (agora - Date.parse(estado.janela.ultimoEm)) / 60000);
    const rotulo =
      estado.situacao === 'aguarda-decisao-humana'
        ? 'aguarda decisão humana'
        : parado > limite
          ? 'parado'
          : 'em andamento';
    saida.push(`${escaparInvisiveis(item)}: ${rotulo} (sem evento há ${Math.round(parado)} min)`);
    saida.push(`  próximas etapas aceitas: ${estado.permitidas.join(' ou ') || 'nenhuma'}`);
    if (estado.motivoDaEscala !== undefined)
      saida.push(`  disjuntor aberto: ${escaparInvisiveis(estado.motivoDaEscala)}`);
    for (const p of estado.permitidas) {
      const s = cfg.cfg.outputs?.[p];
      if (s?.document || s?.evidence) {
        const pedidos = [s.document ? '--document' : '', s.evidence ? '--evidence' : ''].filter(Boolean).join(' e ');
        saida.push(`  ${p} exige ${pedidos}`);
      }
    }
    saida.push(`  retome com: ezproof workflow status ${escaparInvisiveis(item)}`);
  }
  return { code: 0, output: saida.length > 0 ? saida : ['nenhum item aberto'], erros: [] };
}

/** `workflow pending`: itens à espera de G1/G3 (decisão de pessoa), com o comando exato para aprovar ou reprovar. */
export async function aguardandoVoce(ctx: Contexto): Promise<ResultadoDoComando> {
  const cfg = await carregarConfiguracaoDoWorkflow(ctx);
  if (!cfg.ok) return falha(...cfg.erros);
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return falha(escaparInvisiveis(lido.mensagem));
  const itens: string[] = [];
  for (const e of lido.eventos) {
    const item = e.type === 'step' ? (e.data as { item?: unknown }).item : undefined;
    if (typeof item === 'string' && !itens.includes(item)) itens.push(item);
  }
  const chave = cfg.cfg.approval?.requireKey === true ? ' --with-key' : '';
  const saida: string[] = [];
  for (const item of itens) {
    const estado = estadoDoItem(lido.eventos, item, cfg.cfg);
    if (estado.situacao === 'concluido') continue;
    const nome = escaparInvisiveis(item);
    for (const p of estado.permitidas) {
      if (p !== 'G1' && p !== 'G3') continue;
      saida.push(`${nome}: aguarda ${p} (${p === 'G1' ? 'aprovar o plano' : 'aprovar a entrega'})`);
      const s = cfg.cfg.outputs?.[p];
      const pedidos = [s?.document ? ' --document <arquivo>' : '', s?.evidence ? ' --evidence <arquivo>' : ''].join('');
      saida.push(`  aprovar:  ezproof workflow step ${nome} ${p} verified --agent human${pedidos}${chave}`);
      saida.push(`  reprovar: ezproof workflow step ${nome} ${p} failed --agent human${pedidos}${chave}`);
      if (p === 'G1') saida.push(`  antes de aprovar, confira as dúvidas da spec: ezproof workflow clarify ${nome}`);
    }
    if (estado.situacao === 'aguarda-decisao-humana' && !estado.permitidas.some((p) => p === 'G1' || p === 'G3')) {
      saida.push(
        `${nome}: parado à espera de decisão sua (próximas etapas aceitas: ${estado.permitidas.join(' ou ') || 'nenhuma'})`,
      );
      saida.push(`  veja o motivo: ezproof workflow status ${nome}`);
    }
  }
  if (saida.length === 0)
    return { code: 0, output: ['Aguardando você: nada. Nenhum item espera por G1 ou G3.'], erros: [] };
  saida.push('Pela CLI só em terminal real (ADR-0048); na IDE, pelo clique. O que são G1/G3: ezproof explain gates');
  return { code: 0, output: ['Aguardando você:', ...saida], erros: [] };
}

/**
 * `workflow suggest "<pedido>"`: lê o pedido, sugere um modo e explica o porquê, sem gravar nada. Quem decide é a
 * pessoa, que registra a escolha no primeiro passo do item com `--mode` (ADR-0043).
 */
export function sugerirModoDoWorkflow(pedido: string): ResultadoDoComando {
  if (pedido.trim().length === 0) return falha('workflow suggest: informe o pedido entre aspas.');
  const s = sugerirModo(pedido);
  const linhas = [
    `modo sugerido: ${s.mode}`,
    ...s.reasons.map((r) => `  por quê: ${escaparInvisiveis(r)}`),
    'modos disponíveis (a decisão é sua; os gates G1, G2 e G3 valem em todos):',
    ...(['light', 'medium', 'complex'] as const).map(
      (m) =>
        `  ${m === s.mode ? '*' : ' '} ${m}: ${DEFINICAO_DOS_MODOS[m].resumo}. Subagentes: ${DEFINICAO_DOS_MODOS[m].subagentes}.`,
    ),
    'para escolher, registre o primeiro passo do item com a sua decisão:',
    `  ezproof workflow step <item> E1 requested --agent <id> --mode <light|medium|complex> --suggested-mode ${s.mode}`,
    'o modo vale só para este item e não muda depois; sem --mode vale o complexo.',
  ];
  return { code: 0, output: linhas, erros: [] };
}
