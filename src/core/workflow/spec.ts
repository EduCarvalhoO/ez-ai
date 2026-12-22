// Spec-Driven Development no ezproof (ADR-0046). Funções puras, sem I/O: nota de qualidade da spec (rubrica objetiva e
// reproduzível, sem modelo de IA), perguntas de clarificação geradas das lacunas e rastreabilidade entre critérios de
// aceite (AC-n), plano técnico, tarefas e testes. Mesmo texto e mesma configuração dão sempre a mesma nota.
import type { ModoDeWorkflow } from './modos.js';

export interface ConfiguracaoDeSpec {
  /** Nota mínima (0 a 100) por modo para a spec seguir ao G1. */
  readonly minScore: Readonly<Record<ModoDeWorkflow, number>>;
  /** Rodadas de clarificação com a pessoa antes de escalar o impasse (padrão 3). */
  readonly maxRounds: number;
  /** Quando verdadeiro, G1 exige spec versionada mesmo que o arquivo ainda não exista. */
  readonly required: boolean;
}

export const SPEC_PADRAO: ConfiguracaoDeSpec = {
  minScore: { light: 85, medium: 85, complex: 85 },
  maxRounds: 3,
  required: false,
};

export const PASTA_DE_SPECS = 'specs';
export const ARQUIVOS_DA_SPEC = { spec: 'spec.md', plano: 'plan.md', tarefas: 'tasks.md' } as const;
export const caminhoDaSpec = (item: string, arquivo: keyof typeof ARQUIVOS_DA_SPEC): string =>
  `${PASTA_DE_SPECS}/${item}/${ARQUIVOS_DA_SPEC[arquivo]}`;

export interface Dimensao {
  readonly id: 'estrutura' | 'criterios' | 'clareza' | 'pendencias' | 'testabilidade';
  readonly rotulo: string;
  readonly pontos: number;
  readonly maximo: number;
}

export interface NotaDaSpec {
  readonly score: number;
  readonly dimensoes: readonly Dimensao[];
  /** Perguntas para a pessoa, uma por lacuna, em texto fixo (nada inventado por modelo). */
  readonly perguntas: readonly string[];
  /** Critérios `AC-n` encontrados, na ordem. */
  readonly criterios: readonly string[];
}

export const semAcento = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const AC = /\bAC-(\d+)\b/g;
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/;
export const VAGO =
  /\betc\b\.?|\btalvez\b|\bprovavelmente\b|\bse necessario\b|\bquando possivel\b|\bde forma adequada\b|\bconforme (o )?necessario\b|\be assim por diante\b|\brapido\b|\bamigavel\b|\bintuitivo\b|\bflexivel\b|\brobusto\b|\bfuncionar bem\b|\bbem feito\b|\bbem organizad[oa]s?\b|\bbonit[oa]s?\b|\bmoderno\b|\bmelhor(ar|es|ia)?\b|\bmais (seguro|limpo|organizado|simples|facil|agil|estavel)\b|\bseguro contra\b|\bde todo tipo\b|\bqualquer coisa\b|\bvarios\b|\bdiversos\b|\balguns\b|\bgostar\b|\bbom para\b|\bsempre\b|\bnao sei\b|\bacha(r|mos)\b/;
const PENDENCIA_SIGLA = /\b(?:TODO|TBD|FIXME|XXX)\b/; // só em maiúsculas: "todo" é palavra comum
const PENDENCIA_TEXTO = /a definir|a preencher|<preencher[^>]*>|\[preencher[^\]]*\]/i;
// Âncora verificável: comando ou código entre crases, caminho de arquivo, número, ou verbo de efeito observável.
const VERIFICAVEL =
  /`[^`]+`|\b[\w./-]+\.(?:ts|js|mjs|json|md|yml|yaml)\b|\d|\b(?:retorna|exibe|mostra|recusa|grava|falha|aceita|lista|gera|cria|registra|bloqueia|devolve)\b/;
// Âncora de teste: arquivo ou comando entre crases. "Revisão do time" ou "manual" não é teste previsto.
const ANCORA_DE_TESTE = /`[^`]+`|\b[\w./-]+\.(?:ts|js|mjs|json|md|yml|yaml|sh)\b/;
const RESPONDIDO = /resposta|respondid|decis(ao|ão)|decidido|resolvid|\[x\]/;
const NENHUMA = /^(nenhum[a]?|nada|n\/a|-|—)\.?$/i;

export interface Bloco {
  readonly nome: string;
  readonly nivel: number;
  readonly linhas: readonly string[];
}

export function blocos(texto: string): Bloco[] {
  const saida: { nome: string; nivel: number; linhas: string[] }[] = [];
  let codigo = false;
  for (const l of texto.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(l)) {
      codigo = !codigo;
      continue;
    }
    if (codigo) continue;
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) saida.push({ nome: semAcento(h[2] ?? ''), nivel: (h[1] ?? '#').length, linhas: [] });
    else saida.at(-1)?.linhas.push(l);
  }
  return saida;
}

/** Corpo da primeira seção cujo título casa, incluindo subseções. */
export function corpoDa(bs: readonly Bloco[], casa: RegExp): string[] | undefined {
  const i = bs.findIndex((b) => b.nivel > 1 && casa.test(b.nome));
  const base = bs[i];
  if (!base) return undefined;
  const linhas = [...base.linhas];
  for (let j = i + 1; j < bs.length; j++) {
    const b = bs[j];
    if (!b || b.nivel <= base.nivel) break;
    linhas.push(...b.linhas);
  }
  return linhas;
}

export function itens(linhas: readonly string[]): string[] {
  const saida: string[] = [];
  for (const l of linhas) {
    const m = ITEM.exec(l);
    if (m) saida.push(m[1] ?? '');
    else if (/^\s{2,}\S/.test(l) && saida.length > 0) saida[saida.length - 1] += ` ${l.trim()}`;
  }
  return saida;
}

const SECOES: readonly { rotulo: string; casa: RegExp }[] = [
  { rotulo: 'Objetivo', casa: /objetivo|contexto|problema/ },
  { rotulo: 'Critérios de aceite', casa: /criterios? de aceite|aceite/ },
  { rotulo: 'Fora de escopo', casa: /fora de escopo|nao objetivos|nao inclui/ },
  { rotulo: 'Testes previstos', casa: /testes?|verificacao|validacao/ },
  { rotulo: 'Riscos', casa: /riscos?/ },
];

// Linha que é só comentário HTML (instrução de modelo) não conta como conteúdo; sem regex, para não sanear pela metade.
const ehComentario = (l: string): boolean => {
  const x = l.trim();
  return x.startsWith('<!--') && x.endsWith('-->');
};

const arredonda = (n: number): number => Math.round(n * 10) / 10;

/**
 * Nota da spec de 0 a 100 em cinco dimensões fixas (20 estrutura, 30 critérios, 15 clareza, 15 pendências,
 * 20 testabilidade). A rubrica está em `docs/specs/sdd.md`; mudar pesos exige novo ADR.
 */
export function pontuarSpec(texto: string): NotaDaSpec {
  const bs = blocos(texto);
  const perguntas: string[] = [];

  // 1. Estrutura (20): 4 pontos por seção exigida.
  let estrutura = 0;
  for (const s of SECOES) {
    const corpo = corpoDa(bs, s.casa);
    if (
      corpo !== undefined &&
      corpo
        .filter((l) => !ehComentario(l))
        .join(' ')
        .trim().length >= 10
    )
      estrutura += 4;
    else perguntas.push(`Falta a seção "${s.rotulo}". O que deve entrar nela?`);
  }

  // 2. Critérios (30): fração dos critérios com ID `AC-n`, texto com 15+ caracteres e âncora verificável.
  const criterios = itens(corpoDa(bs, SECOES[1]?.casa ?? /^$/) ?? []);
  const ids: string[] = [];
  let bons = 0;
  for (const c of criterios) {
    const id = /\bAC-\d+\b/.exec(c)?.[0];
    if (id === undefined) {
      perguntas.push(`O critério "${c.slice(0, 50)}" não tem identificador. Qual ID (AC-n) ele recebe?`);
      continue;
    }
    ids.push(id);
    const sem = c.replace(AC, '').trim();
    if (sem.length < 15) {
      perguntas.push(`${id} é curto demais. Como alguém confere que ele foi cumprido?`);
    } else if (!VERIFICAVEL.test(sem)) {
      perguntas.push(`${id} não aponta uma prova (comando, arquivo, número ou efeito observável). Qual é a prova?`);
    } else bons++;
  }
  if (new Set(ids).size !== ids.length)
    perguntas.push('Há identificadores AC-n repetidos; cada critério precisa de um ID único.');
  if (criterios.length === 0)
    perguntas.push('Não há critérios de aceite em lista. Quais condições provam que o pedido foi atendido?');
  const pontosCriterios = criterios.length === 0 ? 0 : (bons / criterios.length) * 30;

  // 3. Clareza (15): perde 3 pontos por linha vaga; marcador de pendência zera.
  let vagas = 0;
  let pendencia = false;
  let emCodigo = false;
  for (const l of texto.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(l)) {
      emCodigo = !emCodigo;
      continue;
    }
    if (emCodigo) continue;
    if (PENDENCIA_SIGLA.test(l) || PENDENCIA_TEXTO.test(l)) pendencia = true;
    else if (VAGO.test(semAcento(l))) {
      vagas++;
      perguntas.push(`Termo vago em "${l.trim().slice(0, 60)}". Qual é o valor, limite ou comportamento exato?`);
    }
  }
  if (pendencia) perguntas.push('Há marcador de pendência (TODO, TBD, "a definir"). O que deve ficar no lugar?');
  const clareza = pendencia ? 0 : Math.max(0, 15 - 3 * vagas);

  // 4. Pendências (15): proporção das perguntas "Em aberto" já respondidas; sem a seção ou "nenhuma" vale 15.
  let pendencias = 15;
  const aberto = corpoDa(bs, /em aberto|duvidas|perguntas/);
  if (aberto !== undefined) {
    const texto = aberto.join(' ').trim();
    if (texto.length > 0 && !NENHUMA.test(texto)) {
      const lista = itens(aberto);
      const alvo = lista.length > 0 ? lista : [texto];
      const respondidas = alvo.filter((i) => NENHUMA.test(i.trim()) || RESPONDIDO.test(semAcento(i))).length;
      for (const i of alvo) {
        if (!(NENHUMA.test(i.trim()) || RESPONDIDO.test(semAcento(i)))) {
          perguntas.push(`Pergunta em aberto sem resposta: "${i.slice(0, 60)}". Qual é a decisão?`);
        }
      }
      pendencias = (respondidas / alvo.length) * 15;
    }
  }

  // 5. Testabilidade (20): fração dos critérios citados (AC-n) na seção de testes.
  // Só linhas com âncora de teste contam: citar o AC-n numa linha "validado em revisão" não prova nada.
  const testes = (corpoDa(bs, SECOES[3]?.casa ?? /^$/) ?? []).filter((l) => ANCORA_DE_TESTE.test(l)).join(' ');
  const citados = new Set([...testes.matchAll(AC)].map((m) => `AC-${m[1]}`));
  const unicos = [...new Set(ids)];
  const cobertos = unicos.filter((i) => citados.has(i));
  for (const i of unicos) if (!citados.has(i)) perguntas.push(`Que teste prova ${i}? Cite "${i}" na seção de testes.`);
  const testabilidade = unicos.length === 0 ? 0 : (cobertos.length / unicos.length) * 20;

  const dimensoes: Dimensao[] = [
    { id: 'estrutura', rotulo: 'Estrutura (seções exigidas)', pontos: arredonda(estrutura), maximo: 20 },
    { id: 'criterios', rotulo: 'Critérios verificáveis com ID', pontos: arredonda(pontosCriterios), maximo: 30 },
    { id: 'clareza', rotulo: 'Clareza (sem termo vago ou pendência)', pontos: arredonda(clareza), maximo: 15 },
    { id: 'pendencias', rotulo: 'Perguntas em aberto respondidas', pontos: arredonda(pendencias), maximo: 15 },
    { id: 'testabilidade', rotulo: 'Cada critério com teste previsto', pontos: arredonda(testabilidade), maximo: 20 },
  ];
  const score = Math.round(dimensoes.reduce((s, d) => s + d.pontos, 0));
  return { score, dimensoes, perguntas, criterios: ids };
}

export type VeredictoDaClarificacao = 'satisfatoria' | 'perguntar' | 'escalar';

export interface Clarificacao {
  readonly nota: NotaDaSpec;
  readonly minimo: number;
  readonly veredicto: VeredictoDaClarificacao;
}

/** Decide o próximo passo: segue ao G1, volta com perguntas ou, esgotadas as rodadas, escala ao humano. */
export function clarificar(texto: string, modo: ModoDeWorkflow, cfg: ConfiguracaoDeSpec, rodada: number): Clarificacao {
  const nota = pontuarSpec(texto);
  const minimo = cfg.minScore[modo];
  const veredicto: VeredictoDaClarificacao =
    nota.score >= minimo ? 'satisfatoria' : rodada >= cfg.maxRounds ? 'escalar' : 'perguntar';
  return { nota, minimo, veredicto };
}

export interface RelatorioDeRastreio {
  readonly criterios: readonly string[];
  /** Critérios que o plano técnico não cita. */
  readonly semPlano: readonly string[];
  /** Critérios que nenhuma tarefa cita. */
  readonly semTarefa: readonly string[];
  /** Critérios que nenhum arquivo de teste cita. */
  readonly semTeste: readonly string[];
  /** Referências AC-n em plano ou tarefas que não existem na spec. */
  readonly desconhecidos: readonly string[];
}

const acs = (texto: string): Set<string> => new Set([...texto.matchAll(AC)].map((m) => `AC-${m[1]}`));

/** Confere que cada critério da spec aparece no plano, nas tarefas e em algum teste, e que nada cita critério inexistente. */
export function rastrear(spec: string, plano: string, tarefas: string, testes: readonly string[]): RelatorioDeRastreio {
  const criterios = pontuarSpec(spec).criterios;
  const doPlano = acs(plano);
  const dasTarefas = acs(tarefas);
  const dosTestes = new Set(testes.flatMap((t) => [...acs(t)]));
  const conhecidos = new Set(criterios);
  return {
    criterios,
    semPlano: criterios.filter((c) => !doPlano.has(c)),
    semTarefa: criterios.filter((c) => !dasTarefas.has(c)),
    semTeste: criterios.filter((c) => !dosTestes.has(c)),
    desconhecidos: [...new Set([...doPlano, ...dasTarefas])].filter((c) => !conhecidos.has(c)),
  };
}
