// Relatório de evidência para auditor (ADR-0047): função pura que monta o relatório a partir do log de auditoria, do
// lockfile, das regras de policy ativas e, se existir, do lockfile do APM. Sem I/O: quem lê e grava é o comando.
import { createHash } from 'node:crypto';
import type { LockfileApm } from '../apm/lockfile-apm.js';
import { verificarCadeia } from '../auditoria/cadeia.js';
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import type { Lockfile } from '../lockfile/lockfile.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { AVISO_DO_MAPA, CONTROLES, FRAMEWORKS, type Framework, NOME_DO_FRAMEWORK, type Secao } from './controles.js';

export const VERSAO_DO_RELATORIO = 0;

/** G1/G3 só valem como decisão quando o ator registrado é uma pessoa: `verified` aprova e `failed` reprova. */
export function contarDecisoesDeGate(
  gates: readonly { readonly actor: string; readonly step: string; readonly result: string }[],
): { readonly aprovadas: number; readonly reprovadas: number } {
  const dePessoa = gates.filter((g) => (g.step === 'G1' || g.step === 'G3') && g.actor.startsWith('human:'));
  return {
    aprovadas: dePessoa.filter((g) => g.result === 'verified').length,
    reprovadas: dePessoa.filter((g) => g.result === 'failed').length,
  };
}
export const ARQUIVO_DO_RELATORIO = 'evidence-report.json';
export const ARQUIVO_LEGIVEL = 'evidence-report.md';
export const ARQUIVO_DO_LOG = 'audit-excerpt.jsonl';
export const ARQUIVO_DO_MANIFESTO = 'manifest.json';

export interface RegraAtiva {
  readonly id: string;
  readonly effect: string;
  readonly category: string;
  readonly level: 'project' | 'package' | 'organization';
  /** `project` ou `login/pacote`. */
  readonly source: string;
}

export type EntradaApm =
  | { readonly ok: true; readonly valor: LockfileApm }
  | { readonly ok: false; readonly erro: string }
  | undefined;

export interface EntradaDoRelatorio {
  /** Todos os eventos do log, já com a corrente conferida. */
  readonly eventos: readonly EventoDeAuditoria[];
  readonly lockfile: Lockfile;
  readonly regras: readonly RegraAtiva[];
  readonly apm?: EntradaApm;
  /** `AAAA-MM-DD`, inclusive. */
  readonly from?: string;
  readonly to?: string;
  readonly geradoEm: string;
  readonly harness: string;
}

type Json = Record<string, unknown>;

export interface StatusDoControle {
  readonly framework: Framework;
  readonly control: string;
  readonly label: string;
  readonly section: Secao;
  readonly status: 'evidenced' | 'no-evidence-in-period';
  readonly count: number;
}

export interface Relatorio {
  readonly reportVersion: 0;
  readonly generatedAt: string;
  readonly harness: string;
  readonly period: { readonly from: string | null; readonly to: string | null };
  readonly disclaimer: string;
  readonly auditLog: {
    readonly events: number;
    readonly firstSeq: number | null;
    readonly lastSeq: number | null;
    readonly headHash: string | null;
    /** Último evento anterior ao período; a corrente do trecho continua dele. `null` se o trecho começa no seq 1. */
    readonly continuation: { readonly seq: number; readonly hash: string } | null;
  };
  readonly installed: readonly {
    readonly name: string;
    readonly version: string;
    readonly commit: string | null;
    readonly hash: string;
    readonly signer: string | null;
    readonly ownApprovals: number;
  }[];
  readonly approvals: {
    readonly packageApprovals: readonly {
      readonly at: string;
      readonly actor: string;
      readonly package: string;
      readonly items: readonly string[];
    }[];
    readonly gates: readonly {
      readonly at: string;
      readonly actor: string;
      readonly item: string;
      readonly step: string;
      readonly result: string;
    }[];
  };
  readonly policy: {
    readonly rules: readonly RegraAtiva[];
    readonly decisions: Readonly<Record<string, number>>;
    readonly normPacks: readonly { readonly framework: Framework; readonly rules: number }[];
  };
  readonly blocked: readonly {
    readonly at: string;
    readonly kind: string;
    readonly detail: string;
  }[];
  readonly verifications: readonly {
    readonly at: string;
    readonly name: string;
    readonly level: string;
    readonly result: string;
    readonly ciRun: string | null;
  }[];
  readonly apm:
    | { readonly present: false }
    | { readonly present: true; readonly error: string }
    | {
        readonly present: true;
        readonly lockfileVersion: string;
        readonly dependencies: number;
        readonly transitive: number;
        readonly withoutContentHash: number;
        readonly insecure: number;
        readonly items: readonly {
          readonly repoUrl: string;
          readonly version: string | null;
          readonly commit: string | null;
          readonly contentHash: string | null;
          readonly depth: number | null;
        }[];
      };
  readonly controls: readonly StatusDoControle[];
}

/** Os pacotes de packs/ nomeiam as regras com o controle no início do id. */
const ID_DE_PACOTE_DE_NORMA: readonly (readonly [RegExp, Framework])[] = [
  [/^ast\d{2}-/, 'owasp-ast'],
  [/^iso27001-/, 'iso27001'],
  [/^soc2-/, 'soc2'],
];

const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Limites do período em instantes ISO; data sem hora vale o dia inteiro, em UTC. */
export function limitesDoPeriodo(from?: string, to?: string): { readonly de: string; readonly ate: string } {
  return { de: from ? `${from}T00:00:00.000Z` : '', ate: to ? `${to}T23:59:59.999Z` : '\uffff' };
}

export function montarRelatorio(e: EntradaDoRelatorio): {
  readonly relatorio: Relatorio;
  readonly eventos: readonly EventoDeAuditoria[];
} {
  const { de, ate } = limitesDoPeriodo(e.from, e.to);
  const noPeriodo = e.eventos.filter((v) => v.at >= de && v.at <= ate);
  const anterior = e.eventos.filter((v) => v.at < de).at(-1);
  const primeiro = noPeriodo[0];
  const ultimo = noPeriodo.at(-1);
  // O trecho precisa ser contíguo para a corrente fechar sozinha; eventos fora de ordem de horário quebram a continuação.
  const continuacao =
    primeiro === undefined || primeiro.seq === 1
      ? null
      : (() => {
          const prev = e.eventos.find((v) => v.seq === primeiro.seq - 1);
          return prev
            ? { seq: prev.seq, hash: prev.hash }
            : anterior
              ? { seq: anterior.seq, hash: anterior.hash }
              : null;
        })();

  const aprovacoes = noPeriodo
    .filter((v) => v.type === 'approval')
    .map((v) => ({
      at: v.at,
      actor: `${v.actor.type}:${v.actor.id}`,
      package: texto(v.data.package),
      items: (Array.isArray(v.data.entries) ? v.data.entries : [])
        .map((x) => (ehObjeto(x) ? texto(x.id) : ''))
        .filter((x) => x !== ''),
    }));
  const portoes = noPeriodo
    .filter((v) => v.type === 'step' && /^G[0-3]$/.test(texto(v.data.step)))
    .map((v) => ({
      at: v.at,
      actor: `${v.actor.type}:${v.actor.id}`,
      item: texto(v.data.item),
      step: texto(v.data.step),
      result: v.result,
    }));

  const decisoes: Record<string, number> = {};
  const bloqueios: Relatorio['blocked'][number][] = [];
  for (const v of noPeriodo) {
    if (v.type === 'policy-decision') {
      const efeito = texto(v.data.effect);
      decisoes[efeito] = (decisoes[efeito] ?? 0) + 1;
      if (efeito === 'deny' || efeito === 'require-approval') {
        const regras = (Array.isArray(v.data.items) ? v.data.items : [])
          .map((x) => (ehObjeto(x) ? texto(x.rule) : ''))
          .filter((x) => x !== '');
        bloqueios.push({
          at: v.at,
          kind: `policy-${efeito}`,
          detail: `${texto(v.data.package)}: ${[...new Set(regras)].join(', ')}`,
        });
      }
    } else if (v.type === 'tool-denied') {
      // Comando da IA barrado na hora pelo hook ou pelo MCP (ADR-0062). O evento é `skipped` (nada rodou),
      // por isso não cai na regra de falha abaixo; sem ele aqui, o relatório diria "nenhum bloqueio".
      const regras = (Array.isArray(v.data.rules) ? v.data.rules : []).map((x) => texto(x)).filter((x) => x !== '');
      bloqueios.push({
        at: v.at,
        kind: v.data.effect === 'require-approval' ? 'tool-require-approval' : 'tool-deny',
        detail: `${texto(v.data.tool)}: ${[...new Set(regras)].join(', ')}`,
      });
    } else if (v.result === 'failed' && (v.reasonCode === 'policy-denied' || v.reasonCode === 'validation-rejected')) {
      bloqueios.push({ at: v.at, kind: v.reasonCode, detail: v.type });
    }
  }

  const verificacoes = noPeriodo
    .filter((v) => v.type === 'verification')
    .map((v) => ({
      at: v.at,
      name: texto(v.data.name),
      level: texto(v.data.level),
      result: v.result,
      ciRun: texto(v.data.ciRun) || null,
    }));

  const apm: Relatorio['apm'] =
    e.apm === undefined
      ? { present: false }
      : !e.apm.ok
        ? { present: true, error: e.apm.erro }
        : {
            present: true,
            lockfileVersion: e.apm.valor.lockfileVersion,
            dependencies: e.apm.valor.dependencies.length,
            transitive: e.apm.valor.dependencies.filter((d) => (d.depth ?? 0) > 1).length,
            withoutContentHash: e.apm.valor.dependencies.filter((d) => d.contentHash === undefined).length,
            insecure: e.apm.valor.dependencies.filter((d) => d.isInsecure === true).length,
            items: e.apm.valor.dependencies.map((d) => ({
              repoUrl: d.repoUrl,
              version: d.version ?? null,
              commit: d.commit ?? null,
              contentHash: d.contentHash ?? null,
              depth: d.depth ?? null,
            })),
          };

  const contagem: Record<Secao, number> = {
    installed: e.lockfile.packages.length,
    approvals: aprovacoes.length + portoes.length,
    policy: e.regras.length,
    // Comando barrado (`tool-*`) entra na lista, mas não conta para o mapa de controles: barrar um `git push --force`
    // não é evidência de proteção contra código malicioso nem de varredura de pacote. O mapa segue pelos pacotes.
    blocked: bloqueios.filter((b) => !b.kind.startsWith('tool-')).length,
    verifications: verificacoes.length,
    'audit-log': noPeriodo.length,
    apm: apm.present && 'dependencies' in apm ? apm.dependencies : 0,
  };

  const normPacks = ID_DE_PACOTE_DE_NORMA.map(([padrao, framework]) => ({
    framework,
    rules: e.regras.filter((r) => padrao.test(r.id)).length,
  })).filter((p) => p.rules > 0);

  const relatorio: Relatorio = {
    reportVersion: VERSAO_DO_RELATORIO,
    generatedAt: e.geradoEm,
    harness: e.harness,
    period: { from: e.from ?? null, to: e.to ?? null },
    disclaimer: AVISO_DO_MAPA,
    auditLog: {
      events: noPeriodo.length,
      firstSeq: primeiro?.seq ?? null,
      lastSeq: ultimo?.seq ?? null,
      headHash: ultimo?.hash ?? null,
      continuation: continuacao,
    },
    installed: e.lockfile.packages.map((p) => ({
      name: p.name,
      version: p.version,
      commit: p.commit ?? null,
      hash: p.hash,
      signer: p.signature ? p.signature.identity : null,
      ownApprovals: p.ownApprovals.length,
    })),
    approvals: { packageApprovals: aprovacoes, gates: portoes },
    policy: { rules: e.regras, decisions: decisoes, normPacks },
    blocked: bloqueios,
    verifications: verificacoes,
    apm,
    controls: CONTROLES.map((c) => ({
      framework: c.framework,
      control: c.control,
      label: c.label,
      section: c.secao,
      status: contagem[c.secao] > 0 ? ('evidenced' as const) : ('no-evidence-in-period' as const),
      count: contagem[c.secao],
    })),
  };
  return { relatorio, eventos: noPeriodo };
}

/** Texto seguro para tabela Markdown: sem quebra de linha, barra, crase nem HTML. */
export function limpar(t: string): string {
  return escaparInvisiveis(t)
    .replace(/[\r\n]+/g, ' ')
    .replace(/[|`<>]/g, '·')
    .slice(0, 300);
}

export function renderizarMarkdown(r: Relatorio): string {
  const L: string[] = [];
  const tabela = (cabecalho: readonly string[], linhas: readonly (readonly string[])[]): void => {
    if (linhas.length === 0) {
      L.push('_Nada no período._', '');
      return;
    }
    L.push(`| ${cabecalho.join(' | ')} |`, `|${cabecalho.map(() => '---').join('|')}|`);
    for (const l of linhas) L.push(`| ${l.map(limpar).join(' | ')} |`);
    L.push('');
  };
  L.push(`# Relatório de evidência do ezproof`, '');
  L.push(`> ${r.disclaimer}`, '');
  L.push(
    `- Gerado em: ${r.generatedAt} (ezproof ${limpar(r.harness)})`,
    `- Período: ${r.period.from ?? 'início'} a ${r.period.to ?? 'hoje'}`,
    `- Eventos no log: ${r.auditLog.events} (seq ${r.auditLog.firstSeq ?? '-'} a ${r.auditLog.lastSeq ?? '-'}), cabeça da corrente ${r.auditLog.headHash ?? '-'}`,
    '- Como conferir: `ezproof evidence verify <pasta>` (offline).',
    '',
  );
  L.push('## Instalado', '');
  tabela(
    ['Pacote', 'Versão', 'Commit', 'Hash', 'Assinante', 'Aprovações próprias'],
    r.installed.map((p) => [
      p.name,
      p.version,
      p.commit ?? '-',
      p.hash,
      p.signer ?? 'sem assinatura',
      String(p.ownApprovals),
    ]),
  );
  L.push('## Aprovações', '', '### Pacotes', '');
  tabela(
    ['Quando', 'Quem', 'Pacote', 'Itens'],
    r.approvals.packageApprovals.map((a) => [a.at, a.actor, a.package, a.items.join(', ')]),
  );
  L.push('### Gates do workflow', '');
  const { aprovadas, reprovadas } = contarDecisoesDeGate(r.approvals.gates);
  L.push(
    `Decisões registradas como de pessoa em G1/G3: ${aprovadas} aprovada(s), ${reprovadas} reprovada(s). "requested" é só o pedido de aprovação, não é aprovação; "skipped" não conta.`,
    ...(aprovadas + reprovadas === 0
      ? ['**Atenção: nenhuma decisão de pessoa em G1/G3 foi registrada neste período.**']
      : []),
    '',
  );
  tabela(
    ['Quando', 'Quem', 'Item', 'Gate', 'Resultado'],
    r.approvals.gates.map((g) => [g.at, g.actor, g.item, g.step, g.result]),
  );
  L.push('## Policy em vigor', '');
  tabela(
    ['Regra', 'Efeito', 'Categoria', 'Nível', 'Fonte'],
    r.policy.rules.map((x) => [x.id, x.effect, x.category, x.level, x.source]),
  );
  L.push(
    `Decisões no período: ${
      Object.entries(r.policy.decisions)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ') || 'nenhuma'
    }.`,
    '',
  );
  L.push('## Bloqueios e pedidos de aprovação', '');
  L.push('_Nenhum bloqueio no período não prova que o controle atuou; só que nada o acionou._', '');
  tabela(
    ['Quando', 'Tipo', 'Detalhe'],
    r.blocked.map((b) => [b.at, b.kind, b.detail]),
  );
  L.push('## Verificações', '');
  tabela(
    ['Quando', 'Verificação', 'Nível', 'Resultado', 'CI'],
    r.verifications.map((v) => [v.at, v.name, v.level, v.result, v.ciRun ?? '-']),
  );
  L.push('## Dependências APM declaradas', '');
  if (!r.apm.present) L.push('_Sem apm.lock.yaml no projeto._', '');
  else if ('error' in r.apm) L.push(`_apm.lock.yaml recusado: ${limpar(r.apm.error)}_`, '');
  else {
    L.push(
      `Lockfile APM v${limpar(r.apm.lockfileVersion)}: ${r.apm.dependencies} dependência(s), ${r.apm.transitive} transitiva(s), ${r.apm.withoutContentHash} sem hash de conteúdo, ${r.apm.insecure} insegura(s). Só lido; o ezproof não verifica nem instala o que o APM trava.`,
      '',
    );
    tabela(
      ['Repositório', 'Versão', 'Commit', 'Hash do conteúdo', 'Profundidade'],
      r.apm.items.map((d) => [
        d.repoUrl,
        d.version ?? '-',
        d.commit ?? '-',
        d.contentHash ?? '-',
        d.depth === null ? '-' : String(d.depth),
      ]),
    );
  }
  L.push('## Controles que esta evidência apoia (rascunho)', '');
  for (const f of FRAMEWORKS) {
    L.push(`### ${NOME_DO_FRAMEWORK[f]}`, '');
    tabela(
      ['Controle', 'Descrição', 'Seção', 'Situação', 'Itens'],
      r.controls
        .filter((c) => c.framework === f)
        .map((c) => [
          c.control,
          c.label,
          c.section,
          c.status === 'evidenced' ? 'com evidência' : 'sem evidência no período',
          String(c.count),
        ]),
    );
  }
  return `${L.join('\n')}\n`;
}

export const sha256 = (t: string): string => createHash('sha256').update(t, 'utf8').digest('hex');

export interface EntradaDoManifesto {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
}

export function montarArquivos(r: Relatorio, eventos: readonly EventoDeAuditoria[]): Map<string, string> {
  const arquivos = new Map<string, string>();
  arquivos.set(ARQUIVO_DO_RELATORIO, `${JSON.stringify(r, null, 2)}\n`);
  arquivos.set(ARQUIVO_LEGIVEL, renderizarMarkdown(r));
  arquivos.set(ARQUIVO_DO_LOG, eventos.map((v) => `${JSON.stringify(v)}\n`).join(''));
  const entradas: EntradaDoManifesto[] = [...arquivos.entries()].map(([path, conteudo]) => ({
    path,
    sha256: sha256(conteudo),
    bytes: Buffer.byteLength(conteudo, 'utf8'),
  }));
  arquivos.set(
    ARQUIVO_DO_MANIFESTO,
    `${JSON.stringify({ manifestVersion: 0, algorithm: 'sha256', files: entradas }, null, 2)}\n`,
  );
  return arquivos;
}

export interface ResultadoDaConferencia {
  readonly ok: boolean;
  readonly problemas: readonly string[];
  readonly eventos: number;
}

/** Confere offline uma pasta de evidência: hashes do manifesto, corrente do trecho do log e coerência do relatório. */
export function conferirEvidencia(arquivos: ReadonlyMap<string, string>): ResultadoDaConferencia {
  const problemas: string[] = [];
  const manifestoTexto = arquivos.get(ARQUIVO_DO_MANIFESTO);
  if (manifestoTexto === undefined) return { ok: false, problemas: [`falta ${ARQUIVO_DO_MANIFESTO}`], eventos: 0 };
  let manifesto: unknown;
  try {
    manifesto = JSON.parse(manifestoTexto);
  } catch {
    return { ok: false, problemas: [`${ARQUIVO_DO_MANIFESTO} não é JSON`], eventos: 0 };
  }
  const lista = ehObjeto(manifesto) && Array.isArray(manifesto.files) ? manifesto.files : undefined;
  if (lista === undefined) return { ok: false, problemas: [`${ARQUIVO_DO_MANIFESTO} sem lista "files"`], eventos: 0 };
  const listados = new Set<string>();
  for (const f of lista) {
    const caminho = ehObjeto(f) ? texto(f.path) : '';
    const esperado = ehObjeto(f) ? texto(f.sha256) : '';
    listados.add(caminho);
    const conteudo = arquivos.get(caminho);
    if (conteudo === undefined) problemas.push(`arquivo listado e ausente: ${limpar(caminho)}`);
    else if (sha256(conteudo) !== esperado) problemas.push(`hash diferente (arquivo alterado): ${limpar(caminho)}`);
  }
  for (const nome of arquivos.keys()) {
    if (nome !== ARQUIVO_DO_MANIFESTO && !listados.has(nome))
      problemas.push(`arquivo fora do manifesto: ${limpar(nome)}`);
  }
  const log = arquivos.get(ARQUIVO_DO_LOG);
  const relatorioTexto = arquivos.get(ARQUIVO_DO_RELATORIO);
  let eventos = 0;
  if (log === undefined || relatorioTexto === undefined) {
    problemas.push('faltam o relatório ou o trecho do log');
    return { ok: false, problemas, eventos };
  }
  let relatorio: unknown;
  try {
    relatorio = JSON.parse(relatorioTexto);
  } catch {
    problemas.push(`${ARQUIVO_DO_RELATORIO} não é JSON`);
    return { ok: false, problemas, eventos };
  }
  const cab = ehObjeto(relatorio) && ehObjeto(relatorio.auditLog) ? relatorio.auditLog : undefined;
  if (cab === undefined) problemas.push('o relatório não tem a seção "auditLog"');
  const linhas = log.split('\n').filter((l) => l !== '');
  const cont = cab && ehObjeto(cab.continuation) ? cab.continuation : undefined;
  const continuacao = cont && typeof cont.seq === 'number' ? { seq: cont.seq, hash: texto(cont.hash) } : undefined;
  const cadeia = verificarCadeia(linhas, continuacao);
  if (!cadeia.ok) {
    problemas.push(`corrente do log quebrada na linha ${cadeia.linha + 1}: ${cadeia.erros[0]?.mensagem ?? 'inválida'}`);
  } else {
    eventos = cadeia.eventos.length;
    if (cab && (cab.events !== eventos || cab.headHash !== (cadeia.eventos.at(-1)?.hash ?? null))) {
      problemas.push('o relatório não bate com o trecho do log (contagem ou cabeça da corrente)');
    }
  }
  return { ok: problemas.length === 0, problemas, eventos };
}
