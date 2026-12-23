// Comandos de Spec-Driven Development (ADR-0046): `workflow clarify` (nota da spec e perguntas de clarificação),
// `workflow trace` (critério → plano → tarefas → testes) e a conferência que o G1 exige. Leem só arquivos do projeto.
import { lerAuditoria } from '../auditoria/registro.js';
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import { escaparInvisiveis, problemaNoCaminhoDoProjeto } from '../seguranca/caminhos.js';
import { ehModo, type ModoDeWorkflow } from '../workflow/modos.js';
import { modoDoItem, type ConfiguracaoDoWorkflow } from '../workflow/motor.js';
import { analisarCoerencia, type LaudoDaAnalise } from '../workflow/analise.js';
import { perguntasDeDominio } from '../workflow/dominio.js';
import { CAMINHO_DOS_PRINCIPIOS, lerPrincipios } from '../workflow/principios.js';
import { caminhoDaSpec, clarificar, rastrear, SPEC_PADRAO } from '../workflow/spec.js';
import type { Contexto, ResultadoDoComando } from './base.js';
import { carregarConfiguracaoDoWorkflow } from './workflow.js';

const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });
export const NOME_DO_ITEM = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const PASTAS_DE_TESTE = ['test', 'tests', '__tests__'];
const ARQUIVO_DE_TESTE = /(\.test\.|\.spec\.|_test\.|(^|\/)test_[^/]*$)/;
const LIMITE_DE_ARQUIVOS = 2000;
const LIMITE_DE_BYTES = 262144;

async function ler(ctx: Contexto, caminho: string): Promise<string | undefined> {
  if (problemaNoCaminhoDoProjeto(caminho)) return undefined;
  try {
    return await ctx.arquivos.read(caminho);
  } catch {
    return undefined;
  }
}

type Leitura =
  | { readonly tipo: 'ausente' }
  | { readonly tipo: 'ilegivel' }
  | { readonly tipo: 'ok'; readonly texto: string };

/** Como `ler`, mas separa arquivo ausente de arquivo que existe e não pôde ser lido (UTF-8 inválido, link, grande demais). */
async function lerComEstado(ctx: Contexto, caminho: string): Promise<Leitura> {
  if (problemaNoCaminhoDoProjeto(caminho)) return { tipo: 'ilegivel' };
  try {
    return { tipo: 'ok', texto: await ctx.arquivos.read(caminho) };
  } catch (erro: unknown) {
    const codigo = typeof erro === 'object' && erro !== null && 'code' in erro ? erro.code : undefined;
    return codigo === 'ENOENT' || codigo === 'ENOTDIR' ? { tipo: 'ausente' } : { tipo: 'ilegivel' };
  }
}

const PRINCIPIOS_ILEGIVEIS = `${CAMINHO_DOS_PRINCIPIOS} existe mas não pôde ser lido (precisa ser texto UTF-8 comum, sem link simbólico). Salve-o de novo como UTF-8.`;

const rodadasDe = (eventos: readonly EventoDeAuditoria[], item: string): number =>
  eventos.filter(
    (e) =>
      e.type === 'step' &&
      (e.data as { item?: unknown; step?: unknown }).item === item &&
      (e.data as { step?: unknown }).step === 'E1' &&
      e.result === 'executed',
  ).length;

/** `workflow clarify <item> [--round n]`: nota da spec, mínimo do modo e perguntas até a nota ficar satisfatória. */
export async function clarificarSpec(
  ctx: Contexto,
  item: string,
  rodadaInformada?: number,
  dominio = false,
): Promise<ResultadoDoComando> {
  if (!NOME_DO_ITEM.test(item))
    return falha(`item inválido: ${escaparInvisiveis(item)} (use letras, números, ponto, hífen)`);
  const cfg = await carregarConfiguracaoDoWorkflow(ctx);
  if (!cfg.ok) return falha(...cfg.erros);
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return falha(escaparInvisiveis(lido.mensagem));
  const caminho = caminhoDaSpec(item, 'spec');
  const texto = await ler(ctx, caminho);
  if (texto === undefined) {
    return falha(
      `não encontrei a spec em ${caminho}. Passo a passo, na pasta do projeto (${ctx.arquivos.raiz}):`,
      `  1. Crie o arquivo ${caminho} com as seções Objetivo, Critérios de aceite (AC-1, AC-2...), Fora de escopo, Testes previstos e Riscos.`,
      `  2. Rode de novo: ezproof workflow clarify ${escaparInvisiveis(item)}`,
    );
  }
  const modo: ModoDeWorkflow = modoDoItem(lido.eventos, item);
  const spec = cfg.cfg.spec ?? SPEC_PADRAO;
  const rodada = rodadaInformada ?? rodadasDe(lido.eventos, item) + 1;
  const c = clarificar(texto, modo, spec, rodada);
  const saida = [
    `spec ${caminho}: nota ${c.nota.score}/100 (mínimo do modo ${modo}: ${c.minimo}); rodada ${rodada} de ${spec.maxRounds}`,
    ...c.nota.dimensoes.map((d) => `  ${d.rotulo}: ${d.pontos}/${d.maximo}`),
  ];
  if (dominio) {
    // Opcional (ADR-0055): perguntas de negócio, fora da nota e do veredito.
    const d = perguntasDeDominio(texto);
    saida.push(
      d.perguntas.length === 0
        ? 'perguntas de domínio (opcionais, não mudam a nota): nenhuma sugerida; ainda assim, pergunte à pessoa o que o negócio dela exige.'
        : 'perguntas de domínio (opcionais, não mudam a nota; use como ponto de partida e acrescente as do negócio da pessoa):',
      ...d.perguntas.map((p, i) => `  D${i + 1}. ${escaparInvisiveis(p)}`),
    );
  }
  if (c.veredicto === 'satisfatoria') {
    saida.push('satisfatória: pode seguir ao G1 (aprovação humana).');
    return { code: 0, output: saida, erros: [] };
  }
  if (c.veredicto === 'escalar') {
    return {
      code: 1,
      output: saida,
      erros: [
        `a nota continua abaixo do mínimo depois de ${spec.maxRounds} rodadas: leve o impasse à pessoa (replanejar, reduzir o escopo ou baixar o mínimo em .harness/workflow.json).`,
        ...c.nota.perguntas.map((p) => `  pergunta: ${escaparInvisiveis(p)}`),
      ],
    };
  }
  return {
    code: 1,
    output: saida,
    erros: [
      'nota abaixo do mínimo: faça estas perguntas à pessoa, atualize a spec com as respostas e rode de novo (ezproof workflow clarify):',
      ...c.nota.perguntas.map((p, i) => `  ${i + 1}. ${escaparInvisiveis(p)}`),
    ],
  };
}

const escaparRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Testes do projeto que dizem ser do item: o nome do item (palavra inteira) aparece no caminho ou no texto do arquivo.
 * Sem isso, um `AC-1` de outro item faria o rastreio passar antes de existirem testes deste item.
 */
async function testesDoProjeto(
  ctx: Contexto,
  item: string,
): Promise<{ readonly caminho: string; readonly texto: string }[]> {
  const cita = new RegExp(`(?<![A-Za-z0-9._-])${escaparRegex(item)}(?![A-Za-z0-9_-])`);
  const textos: { caminho: string; texto: string }[] = [];
  let vistos = 0;
  for (const pasta of PASTAS_DE_TESTE) {
    for (const c of await ctx.arquivos.listar(pasta)) {
      if (!ARQUIVO_DE_TESTE.test(c) || ++vistos > LIMITE_DE_ARQUIVOS) continue;
      const t = await ler(ctx, c);
      if (t !== undefined && t.length <= LIMITE_DE_BYTES && (cita.test(c) || cita.test(t)))
        textos.push({ caminho: c, texto: t });
    }
  }
  return textos;
}

/** `workflow trace <item>`: cada AC-n precisa estar no plano, nas tarefas e em algum teste. */
export async function rastrearSpec(ctx: Contexto, item: string): Promise<ResultadoDoComando> {
  if (!NOME_DO_ITEM.test(item)) return falha(`item inválido: ${escaparInvisiveis(item)}`);
  const [spec, plano, tarefas] = await Promise.all(
    (['spec', 'plano', 'tarefas'] as const).map((a) => ler(ctx, caminhoDaSpec(item, a))),
  );
  const faltam = (
    [
      ['spec', spec],
      ['plano', plano],
      ['tarefas', tarefas],
    ] as const
  )
    .filter(([, t]) => t === undefined)
    .map(([a]) => caminhoDaSpec(item, a));
  if (spec === undefined || plano === undefined || tarefas === undefined) {
    return falha(
      `faltam arquivos da spec: ${faltam.join(', ')}. Crie-os na pasta do projeto (${ctx.arquivos.raiz}), cada um citando os critérios (AC-n) que atende, e rode: ezproof workflow trace ${escaparInvisiveis(item)}`,
    );
  }
  const r = rastrear(
    spec,
    plano,
    tarefas,
    (await testesDoProjeto(ctx, item)).map((t) => t.texto),
  );
  const erros: string[] = [];
  if (r.criterios.length === 0) erros.push(`${caminhoDaSpec(item, 'spec')}: nenhum critério AC-n encontrado`);
  for (const [rotulo, lista] of [
    ['sem plano técnico', r.semPlano],
    ['sem tarefa', r.semTarefa],
    [
      `sem teste do item (o arquivo de teste precisa citar "${escaparInvisiveis(item)}" e o AC-n; AC-n de outro item não vale)`,
      r.semTeste,
    ],
    ['citado mas ausente da spec', r.desconhecidos],
  ] as const) {
    if (lista.length > 0) erros.push(`${rotulo}: ${lista.join(', ')}`);
  }
  return {
    code: erros.length === 0 ? 0 : 1,
    output: [
      `rastreabilidade de ${escaparInvisiveis(item)}: ${r.criterios.length} critério(s)`,
      ...(erros.length === 0 ? ['OK: todo critério tem plano, tarefa e teste'] : []),
    ],
    erros,
  };
}

/** `workflow principles`: valida `specs/principios.md` e lista os princípios para o revisor conferir no diff. */
export async function verificarPrincipios(ctx: Contexto): Promise<ResultadoDoComando> {
  const lidoP = await lerComEstado(ctx, CAMINHO_DOS_PRINCIPIOS);
  if (lidoP.tipo === 'ilegivel') return falha(PRINCIPIOS_ILEGIVEIS);
  const texto = lidoP.tipo === 'ok' ? lidoP.texto : undefined;
  if (texto === undefined) {
    return falha(
      `não encontrei ${CAMINHO_DOS_PRINCIPIOS}. Passo a passo, na pasta do projeto (${ctx.arquivos.raiz}):`,
      `  1. Crie o arquivo ${CAMINHO_DOS_PRINCIPIOS} com uma lista: "- P-1: <regra da empresa, conferível>".`,
      '  2. Rode de novo: ezproof workflow principles',
    );
  }
  const l = lerPrincipios(texto);
  const saida = [
    `${l.principios.length} princípio(s) em ${CAMINHO_DOS_PRINCIPIOS}; o revisor confere cada um no diff e o CI recusa o arquivo inválido:`,
    ...l.principios.map((p) => `  ${p.id}: ${escaparInvisiveis(p.texto)}`),
  ];
  return { code: l.problemas.length === 0 ? 0 : 1, output: saida, erros: l.problemas.map((p) => escaparInvisiveis(p)) };
}

/**
 * `workflow analyze <item>`: cruza spec, plano e tarefas com os arquivos que mudaram (ADR-0055). `alterados` vem do
 * git (CLI) ou de `--changed`; o núcleo não executa git. Erros bloqueiam (código 1); avisos orientam.
 */
export async function analisarItem(
  ctx: Contexto,
  item: string,
  alterados: readonly string[],
): Promise<ResultadoDoComando> {
  const r = await laudoDoItem(ctx, item, alterados);
  if ('falha' in r) return r.falha;
  return resultadoDaAnalise(item, alterados, r.laudo, r.principios);
}

export interface LaudoCompleto {
  readonly laudo: LaudoDaAnalise;
  readonly principios: readonly { readonly id: string; readonly texto: string }[];
  /** Textos lidos, para a ficha de mudança gravar o hash deles. */
  readonly textos: { readonly spec: string; readonly plano: string; readonly tarefas: string };
}

/** Lê spec, plano, tarefas e princípios do item e roda a análise de coerência contra os arquivos alterados. */
export async function laudoDoItem(
  ctx: Contexto,
  item: string,
  alterados: readonly string[],
): Promise<LaudoCompleto | { readonly falha: ResultadoDoComando; readonly semSpec?: true }> {
  if (!NOME_DO_ITEM.test(item)) return { falha: falha(`item inválido: ${escaparInvisiveis(item)}`), semSpec: true };
  const [spec, plano, tarefas] = await Promise.all(
    (['spec', 'plano', 'tarefas'] as const).map((a) => ler(ctx, caminhoDaSpec(item, a))),
  );
  if (spec === undefined || plano === undefined || tarefas === undefined) {
    return {
      semSpec: true,
      falha: falha(
        `faltam arquivos da spec: ${(['spec', 'plano', 'tarefas'] as const)
          .filter((_, i) => [spec, plano, tarefas][i] === undefined)
          .map((a) => caminhoDaSpec(item, a))
          .join(', ')}. Crie-os e rode: ezproof workflow analyze ${escaparInvisiveis(item)}`,
      ),
    };
  }
  const lidoP = await lerComEstado(ctx, CAMINHO_DOS_PRINCIPIOS);
  if (lidoP.tipo === 'ilegivel') return { falha: falha(PRINCIPIOS_ILEGIVEIS) };
  const principios = lidoP.tipo === 'ok' ? lerPrincipios(lidoP.texto).principios : [];
  const laudo = analisarCoerencia({
    spec,
    plano,
    tarefas,
    alterados,
    testes: await testesDoProjeto(ctx, item),
    principios: principios.map((p) => p.id),
  });
  return { laudo, principios, textos: { spec, plano, tarefas } };
}

function resultadoDaAnalise(
  item: string,
  alterados: readonly string[],
  laudo: LaudoDaAnalise,
  principios: readonly { readonly id: string; readonly texto: string }[],
): ResultadoDoComando {
  const erros = laudo.achados.filter((a) => a.severidade === 'erro');
  const avisos = laudo.achados.filter((a) => a.severidade === 'aviso');
  const linha = (a: { severidade: string; rule: string; mensagem: string }): string =>
    `${a.severidade} [${a.rule}] ${escaparInvisiveis(a.mensagem)}`;
  const saida = [
    `análise de ${escaparInvisiveis(item)}: ${laudo.criterios.length} critério(s), ${alterados.length} arquivo(s) alterado(s), ${erros.length} erro(s), ${avisos.length} aviso(s)`,
    ...avisos.map(linha),
    ...(principios.length > 0
      ? [
          'princípios a conferir no diff (revisor):',
          ...principios.map((p) => `  ${p.id}: ${escaparInvisiveis(p.texto)}`),
        ]
      : []),
    ...(erros.length === 0 ? ['OK: spec, plano, tarefas e código estão coerentes'] : []),
  ];
  return { code: erros.length === 0 ? 0 : 1, output: saida, erros: erros.map(linha) };
}

/**
 * Conferência do G1 (ADR-0046): se a spec do item existe (ou `spec.required`), a nota precisa estar no mínimo do modo.
 * Devolve as recusas; vazio = pode registrar.
 */
export async function conferirSpecDoG1(
  ctx: Contexto,
  item: string,
  cfg: ConfiguracaoDoWorkflow,
  modo: ModoDeWorkflow,
): Promise<string[]> {
  // Princípios do projeto (ADR-0055): se o arquivo existe, precisa estar legível e válido para o G1 seguir. Vem antes
  // de qualquer saída antecipada, para o nome do item não desligar a trava.
  const principios = await lerComEstado(ctx, CAMINHO_DOS_PRINCIPIOS);
  if (principios.tipo === 'ilegivel') return [`G1 recusado: ${PRINCIPIOS_ILEGIVEIS}`];
  if (principios.tipo === 'ok') {
    const p = lerPrincipios(principios.texto).problemas;
    if (p.length > 0) {
      return [
        `G1 recusado: ${CAMINHO_DOS_PRINCIPIOS} está inválido. Rode: ezproof workflow principles`,
        ...p.map((x) => `  ${escaparInvisiveis(x)}`),
      ];
    }
  }
  if (!NOME_DO_ITEM.test(item) || !ehModo(modo)) return [];
  const spec = cfg.spec ?? SPEC_PADRAO;
  const caminho = caminhoDaSpec(item, 'spec');
  const texto = await ler(ctx, caminho);
  if (texto === undefined) {
    return spec.required
      ? [
          `G1 exige a spec versionada em ${caminho} (spec.required). Crie-a e rode: ezproof workflow clarify ${escaparInvisiveis(item)}`,
        ]
      : [];
  }
  const c = clarificar(texto, modo, spec, 0);
  if (c.nota.score >= c.minimo) return [];
  return [
    `G1 recusado: a spec ${caminho} tem nota ${c.nota.score}/100 e o modo ${modo} exige ${c.minimo}. Rode: ezproof workflow clarify ${escaparInvisiveis(item)} e responda as perguntas antes de aprovar.`,
  ];
}
