// `workflow analyze` (ADR-0055): cruza a spec, o plano e as tarefas de um item com o que realmente mudou no código.
// O `trace` só confere os documentos e os testes; aqui se confere a coerência com o diff: o plano promete um arquivo
// que não mudou, mudou-se um arquivo que o plano não cita, um arquivo fora de escopo foi tocado, um critério com
// código alterado não tem teste. Puro e determinístico: sem modelo de IA, mesmo insumo dá o mesmo laudo.
import type { REGRAS_DA_ANALISE } from '../auditoria/schema.js';
import { principiosCitados } from './principios.js';
import { AC, blocos, corpoDa } from './spec.js';

export interface AchadoDeAnalise {
  readonly severidade: 'erro' | 'aviso';
  readonly rule: (typeof REGRAS_DA_ANALISE)[number];
  readonly mensagem: string;
  /** Caminhos do projeto a que o achado se refere (sem texto livre): é o que a ficha de mudança grava. */
  readonly caminhos?: readonly string[];
}

export interface EntradaDaAnalise {
  readonly spec: string;
  readonly plano: string;
  readonly tarefas: string;
  /** Caminhos alterados em relação à base, relativos à raiz do projeto. */
  readonly alterados: readonly string[];
  /** Texto de todos os testes do projeto que dizem ser do item (mesma regra do `trace`). */
  readonly testes: readonly { readonly caminho: string; readonly texto: string }[];
  /** IDs `P-n` definidos em `specs/principios.md`; vazio quando o arquivo não existe. */
  readonly principios: readonly string[];
}

export interface LaudoDaAnalise {
  readonly criterios: readonly string[];
  readonly achados: readonly AchadoDeAnalise[];
  /** Caminhos que o plano e as tarefas citam (arquivos e pastas), para a ficha de mudança marcar o que está no plano. */
  readonly citados: readonly string[];
}

/** O arquivo alterado está coberto por algum caminho citado no plano ou nas tarefas (igual ou dentro da pasta citada). */
export const arquivoNoPlano = (citados: readonly string[], arquivo: string): boolean =>
  citados.some((c) => cobre(c, normaliza(arquivo)));

const CAMINHO = /`([^`\n]{1,200})`/g;
const ARQUIVO_SEM_EXTENSAO = /^(Dockerfile|Makefile|Jenkinsfile|Procfile|Gemfile|Rakefile|LICENSE)$/;
const ARQUIVO_DE_TESTE = /(\.test\.|\.spec\.|_test\.|(^|\/)test_[^/]*$|(^|\/)(test|tests|__tests__)\/)/;
const SO_DOCUMENTO = /^(docs\/|specs\/|\.tmp\/|README|CHANGELOG|LICENSE|package-lock\.json$)/i;
const ARQUIVO_GERADO = /(^|\/)(dist|node_modules|coverage)\//;
const TAREFA = /^\s*[-*+]\s+\[( |x|X)\]\s+(.*)$/;

const normaliza = (c: string): string => c.replaceAll('\\', '/').replace(/^\.\//, '');

/** Caminhos entre crases que parecem arquivo ou pasta (têm `/` ou extensão). */
function caminhosDe(linha: string): string[] {
  return [...linha.matchAll(CAMINHO)]
    .map((m) => normaliza((m[1] ?? '').trim()).replace(/\/\*\*?$/, '/'))
    .filter(
      (c) =>
        c !== '' &&
        !/^(https?:|-)/.test(c) &&
        !/[<>|;&$]/.test(c) &&
        // Espaço só é aceito em caminho com pasta ("docs/meu guia.md"); comando entre crases ("npm run x") fica de fora.
        (/\s/.test(c) ? c.includes('/') : true) &&
        (c.includes('/') || /\.[A-Za-z0-9]{1,5}$/.test(c) || ARQUIVO_SEM_EXTENSAO.test(c)),
    );
}

/** O caminho citado cobre o arquivo alterado: igual, ou pasta (com ou sem `/` final) que o contém. */
const cobre = (citado: string, alterado: string): boolean =>
  citado === alterado || alterado.startsWith(`${citado.replace(/\/$/, '')}/`);

const ehTeste = (c: string): boolean => ARQUIVO_DE_TESTE.test(c);

const criteriosDa = (texto: string): string[] => [...new Set([...texto.matchAll(AC)].map((m) => `AC-${m[1]}`))];

/** Linhas (com continuação indentada) agrupadas por critério citado nelas. */
function linhasPorCriterio(texto: string): Map<string, string[]> {
  const mapa = new Map<string, string[]>();
  let dono: string[] = [];
  let recuoDoDono = 0;
  for (const l of texto.split(/\r?\n/)) {
    if (l.trim() === '') continue;
    const recuo = l.length - l.trimStart().length;
    const proprios = criteriosDa(l);
    let ids: string[];
    if (proprios.length > 0) {
      dono = proprios;
      recuoDoDono = recuo;
      ids = proprios;
    } else if (dono.length > 0 && recuo > recuoDoDono) {
      ids = dono; // sub-item ou continuação: herda o critério da linha-mãe
    } else {
      dono = [];
      ids = [];
    }
    for (const id of ids) {
      const lista = mapa.get(id);
      if (lista === undefined) mapa.set(id, [l]);
      else lista.push(l);
    }
  }
  return mapa;
}

export function analisarCoerencia(e: EntradaDaAnalise): LaudoDaAnalise {
  const achados: AchadoDeAnalise[] = [];
  const add = (
    severidade: AchadoDeAnalise['severidade'],
    rule: AchadoDeAnalise['rule'],
    mensagem: string,
    caminhos: readonly string[] = [],
  ): void => {
    achados.push({ severidade, rule, mensagem, ...(caminhos.length > 0 ? { caminhos } : {}) });
  };
  const alterados = e.alterados.map(normaliza).filter((c) => !ARQUIVO_GERADO.test(c));
  const codigo = alterados.filter((c) => !ARQUIVO_DE_TESTE.test(c) && !SO_DOCUMENTO.test(c));
  const testesAlterados = alterados.filter((c) => ARQUIVO_DE_TESTE.test(c));
  // Critérios vêm da seção de critérios de aceitação; sem seção, da spec inteira.
  const secaoDeCriterios = corpoDa(blocos(e.spec), /criterio|aceit/);
  const criterios = criteriosDa(secaoDeCriterios === undefined ? e.spec : secaoDeCriterios.join('\n'));
  const conhecidos = new Set(criteriosDa(e.spec));
  if (criterios.length === 0) {
    add('erro', 'criterio-desconhecido', 'a spec não tem nenhum critério AC-n. Escreva os critérios de aceitação.');
  }

  const doPlano = linhasPorCriterio(e.plano);
  const dasTarefas = linhasPorCriterio(e.tarefas);
  // O plano promete o código; as tarefas só entram quando o plano não diz nada sobre o critério.
  const citadosPorCriterio = (id: string): string[] => {
    const noPlano = [...new Set((doPlano.get(id) ?? []).flatMap(caminhosDe))];
    return noPlano.length > 0 ? noPlano : [...new Set((dasTarefas.get(id) ?? []).flatMap(caminhosDe))];
  };

  for (const id of new Set([...doPlano.keys(), ...dasTarefas.keys()])) {
    if (!conhecidos.has(id))
      add('erro', 'criterio-desconhecido', `${id} aparece no plano ou nas tarefas, mas não existe na spec.`);
  }

  for (const id of criterios) {
    const citados = citadosPorCriterio(id);
    if (citados.length === 0) {
      add(
        'aviso',
        'criterio-sem-arquivo',
        `${id}: o plano e as tarefas não dizem em qual arquivo ele é cumprido. Cite o caminho entre crases na linha do ${id}.`,
      );
      continue;
    }
    // Só vale como cumprido o caminho citado cujo arquivo mudou; mudar apenas um teste não cumpre promessa de código.
    const cumpre = (c: string): boolean => alterados.some((a) => cobre(c, a) && (ehTeste(c) || !ehTeste(a)));
    const alteradosDoCriterio = citados.filter(cumpre);
    if (alteradosDoCriterio.length === 0) {
      add(
        'erro',
        'plano-fora-do-diff',
        `${id}: o plano promete ${citados.map((c) => `\`${c}\``).join(', ')}, mas nenhum desses arquivos mudou. Falta implementar, ou o plano está desatualizado.`,
        citados,
      );
    } else {
      for (const c of citados.filter((x) => !alteradosDoCriterio.includes(x))) {
        add('aviso', 'plano-fora-do-diff', `${id}: o plano cita \`${c}\`, que não mudou.`, [c]);
      }
      // Código (não só documento) do critério mudou: precisa de teste que cite o AC-n.
      const mudouCodigo = alterados.some(
        (a) => !ehTeste(a) && !SO_DOCUMENTO.test(a) && citados.some((c) => cobre(c, a)),
      );
      const testesDoCriterio = e.testes.filter((t) => new RegExp(`\\b${id}\\b`).test(t.texto));
      if (!mudouCodigo) {
        // critério só de documentação: não exige teste
      } else if (testesDoCriterio.length === 0) {
        add(
          'erro',
          'criterio-sem-teste',
          `${id}: o código mudou, mas nenhum teste do item cita ${id}.`,
          alteradosDoCriterio,
        );
      } else if (!testesDoCriterio.some((t) => testesAlterados.some((a) => cobre(normaliza(t.caminho), a)))) {
        add(
          'aviso',
          'teste-fora-do-diff',
          `${id}: os testes que o citam não mudaram neste diff. Eles ainda provam a mudança?`,
          testesDoCriterio.map((t) => normaliza(t.caminho)),
        );
      }
    }
  }

  // Arquivo de código alterado que nenhum plano ou tarefa cita: escopo que cresceu sem aviso.
  const todosOsCitados = [...new Set([e.plano, e.tarefas].flatMap((t) => t.split(/\r?\n/).flatMap(caminhosDe)))];
  for (const c of codigo) {
    if (!todosOsCitados.some((x) => cobre(x, c))) {
      add(
        'aviso',
        'arquivo-fora-do-plano',
        `\`${c}\` mudou, mas nenhum plano ou tarefa o cita. Atualize o plano ou tire a mudança.`,
        [c],
      );
    }
  }

  // Fora de escopo da spec tocado no diff.
  const fora = corpoDa(blocos(e.spec), /fora de escopo|nao objetivos|nao inclui/) ?? [];
  const foraCitados = fora.flatMap(caminhosDe);
  if (fora.some((l) => l.trim() !== '') && foraCitados.length === 0) {
    add(
      'aviso',
      'fora-de-escopo',
      'a seção "fora de escopo" não cita nenhum caminho entre crases (ex.: `src/legado/`), então não dá para conferir o diff contra ela.',
    );
  }
  for (const a of alterados) {
    const casado = foraCitados.find((x) => cobre(x, a));
    if (casado) add('erro', 'fora-de-escopo', `\`${a}\` mudou, mas a spec declara \`${casado}\` fora de escopo.`, [a]);
  }

  // Tarefas: concluída sem mudança no que cita; aberta enquanto o diff já existe.
  for (const l of e.tarefas.split(/\r?\n/)) {
    const m = TAREFA.exec(l);
    if (m === null) continue;
    const feita = m[1] !== ' ';
    const texto = m[2] ?? '';
    const caminhos = caminhosDe(texto);
    if (feita && caminhos.length > 0 && !caminhos.some((c) => alterados.some((a) => cobre(c, a)))) {
      add(
        'erro',
        'tarefa-sem-mudanca',
        `tarefa marcada como feita, mas ${caminhos.map((c) => `\`${c}\``).join(', ')} não mudou: "${texto.slice(0, 60)}"`,
        caminhos,
      );
    }
    if (!feita && alterados.length > 0 && caminhos.some((c) => alterados.some((a) => cobre(c, a)))) {
      add(
        'aviso',
        'tarefa-aberta',
        `tarefa ainda aberta, mas o arquivo que ela cita já mudou: "${texto.slice(0, 60)}"`,
        caminhos,
      );
    }
  }

  // Princípios citados que não existem.
  const definidos = new Set(e.principios);
  for (const id of principiosCitados(`${e.spec}\n${e.plano}\n${e.tarefas}`)) {
    if (!definidos.has(id)) {
      add('erro', 'principio-desconhecido', `${id} é citado, mas não existe em specs/principios.md.`);
    }
  }
  return { criterios, achados, citados: todosOsCitados };
}
