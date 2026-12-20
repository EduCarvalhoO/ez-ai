// Relatório de evidência da empresa inteira (ADR-0049): junta, a partir do hub, uma pasta de evidência por corrente
// (repositório e dev), no mesmo formato do `ez-ai evidence` (ADR-0047), e um resumo da empresa com manifesto próprio.
// Funções puras: quem lê o hub e grava a pasta é o comando.
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import {
  ARQUIVO_DO_MANIFESTO,
  conferirEvidencia,
  limitesDoPeriodo,
  limpar,
  montarArquivos,
  montarRelatorio,
  sha256,
} from '../evidencia/relatorio.js';
import type { CorrenteDoHub, Hub } from './hub.js';

export const ARQUIVO_DO_RELATORIO_DA_EMPRESA = 'company-report.json';
export const ARQUIVO_LEGIVEL_DA_EMPRESA = 'company-report.md';
export const ARQUIVO_DO_MANIFESTO_DA_EMPRESA = 'company-manifest.json';

export interface CorrenteNoRelatorio {
  readonly chain: string;
  readonly folder: string;
  readonly events: number;
  readonly firstSeq: number;
  readonly lastSeq: number;
  readonly headHash: string;
  readonly actors: readonly string[];
  readonly controlsEvidenced: number;
  readonly controlsTotal: number;
  /** sha256 (hex) do `manifest.json` da pasta da corrente. */
  readonly manifestSha256: string;
}

export interface RelatorioDaEmpresa {
  readonly companyReportVersion: 0;
  readonly hub: string;
  readonly generatedAt: string;
  readonly harness: string;
  readonly period: { readonly from: string | null; readonly to: string | null };
  readonly disclaimer: string;
  readonly totals: {
    readonly repositories: number;
    readonly chains: number;
    readonly events: number;
    readonly packageApprovals: number;
    readonly gates: number;
    readonly blocked: number;
  };
  readonly repositories: readonly { readonly name: string; readonly chains: readonly CorrenteNoRelatorio[] }[];
  /** Repositórios cadastrados no hub sem nenhum evento no período. */
  readonly withoutEvents: readonly string[];
}

export interface EntradaDaEmpresa {
  readonly hub: Hub;
  /** Correntes já lidas e conferidas do hub (sem problemas). */
  readonly correntes: readonly CorrenteDoHub[];
  readonly from?: string;
  readonly to?: string;
  readonly geradoEm: string;
  readonly harness: string;
}

const AVISO =
  'Resumo gerado pelo ez-ai a partir do hub de auditoria da empresa. Cada pasta repositório/corrente é uma evidência completa (ADR-0047). O mapa de controles é rascunho e só apoia o controle; não é parecer de conformidade.';

/** Monta todos os arquivos da evidência da empresa, com caminhos relativos à pasta de saída. */
export function montarEvidenciaDaEmpresa(e: EntradaDaEmpresa): {
  readonly relatorio: RelatorioDaEmpresa;
  readonly arquivos: Map<string, string>;
} {
  const { ate } = limitesDoPeriodo(e.from, e.to);
  const arquivos = new Map<string, string>();
  const porRepo = new Map<string, CorrenteNoRelatorio[]>();
  let aprovacoes = 0;
  let gates = 0;
  let bloqueios = 0;
  let total = 0;
  for (const c of e.correntes) {
    const eventos: EventoDeAuditoria[] = c.pacotes.flatMap((p) => [...p.eventos]);
    // Retrato do lockfile e da policy: o último enviado até o fim do período (ou o primeiro, se todos são depois).
    const retrato = c.pacotes.filter((p) => p.manifesto.firstAt <= ate).at(-1) ?? c.pacotes[0];
    if (retrato === undefined) continue;
    const { relatorio, eventos: trecho } = montarRelatorio({
      eventos,
      lockfile: retrato.lockfile,
      regras: retrato.regras,
      ...(e.from ? { from: e.from } : {}),
      ...(e.to ? { to: e.to } : {}),
      geradoEm: e.geradoEm,
      harness: e.harness,
    });
    const primeiro = trecho[0];
    const ultimo = trecho.at(-1);
    if (primeiro === undefined || ultimo === undefined) continue;
    const pasta = `${c.repository}/${c.chain}`;
    const daCorrente = montarArquivos(relatorio, trecho);
    for (const [nome, conteudo] of daCorrente) arquivos.set(`${pasta}/${nome}`, conteudo);
    aprovacoes += relatorio.approvals.packageApprovals.length;
    gates += relatorio.approvals.gates.length;
    bloqueios += relatorio.blocked.length;
    total += trecho.length;
    const lista = porRepo.get(c.repository) ?? [];
    lista.push({
      chain: c.chain,
      folder: pasta,
      events: trecho.length,
      firstSeq: primeiro.seq,
      lastSeq: ultimo.seq,
      headHash: ultimo.hash,
      actors: [...new Set(trecho.map((v) => `${v.actor.type}:${v.actor.id}`))].sort(),
      controlsEvidenced: relatorio.controls.filter((x) => x.status === 'evidenced').length,
      controlsTotal: relatorio.controls.length,
      manifestSha256: sha256(daCorrente.get(ARQUIVO_DO_MANIFESTO) ?? ''),
    });
    porRepo.set(c.repository, lista);
  }
  const repositorios = e.hub.repositories
    .filter((r) => porRepo.has(r.name))
    .map((r) => ({ name: r.name, chains: porRepo.get(r.name) ?? [] }));
  const relatorio: RelatorioDaEmpresa = {
    companyReportVersion: 0,
    hub: e.hub.name,
    generatedAt: e.geradoEm,
    harness: e.harness,
    period: { from: e.from ?? null, to: e.to ?? null },
    disclaimer: AVISO,
    totals: {
      repositories: repositorios.length,
      chains: repositorios.reduce((s, r) => s + r.chains.length, 0),
      events: total,
      packageApprovals: aprovacoes,
      gates,
      blocked: bloqueios,
    },
    repositories: repositorios,
    withoutEvents: e.hub.repositories.filter((r) => !porRepo.has(r.name)).map((r) => r.name),
  };
  arquivos.set(ARQUIVO_DO_RELATORIO_DA_EMPRESA, `${JSON.stringify(relatorio, null, 2)}\n`);
  arquivos.set(ARQUIVO_LEGIVEL_DA_EMPRESA, markdownDaEmpresa(relatorio));
  const entradas = [...arquivos.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, conteudo]) => ({ path, sha256: sha256(conteudo), bytes: Buffer.byteLength(conteudo, 'utf8') }));
  arquivos.set(
    ARQUIVO_DO_MANIFESTO_DA_EMPRESA,
    `${JSON.stringify({ manifestVersion: 0, algorithm: 'sha256', files: entradas }, null, 2)}\n`,
  );
  return { relatorio, arquivos };
}

function markdownDaEmpresa(r: RelatorioDaEmpresa): string {
  const periodo = `${r.period.from ?? 'início'} a ${r.period.to ?? 'hoje'}`;
  const l = [
    `# Evidência de auditoria da empresa: ${limpar(r.hub)}`,
    '',
    `> ${r.disclaimer}`,
    '',
    `- Período: ${periodo}`,
    `- Gerado em: ${r.generatedAt} (ez-ai ${limpar(r.harness)})`,
    `- Repositórios com eventos: ${r.totals.repositories}; correntes (dev ou máquina): ${r.totals.chains}; eventos: ${r.totals.events}`,
    `- Aprovações de pacote: ${r.totals.packageApprovals}; gates do workflow: ${r.totals.gates}; bloqueios: ${r.totals.blocked}`,
    '',
    '| Repositório | Corrente | Eventos | Seq | Atores | Controles com evidência | Pasta |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const repo of r.repositories) {
    for (const c of repo.chains) {
      l.push(
        `| ${limpar(repo.name)} | ${c.chain} | ${c.events} | ${c.firstSeq}-${c.lastSeq} | ${c.actors.map(limpar).join(', ')} | ${c.controlsEvidenced}/${c.controlsTotal} | ${limpar(c.folder)}/ |`,
      );
    }
  }
  if (r.withoutEvents.length > 0) {
    l.push('', `Sem eventos no período: ${r.withoutEvents.map(limpar).join(', ')}.`);
  }
  l.push(
    '',
    'Para conferir, em qualquer máquina e sem rede: `ez-ai evidence verify <esta pasta>`. Cada subpasta também confere sozinha.',
    '',
  );
  return l.join('\n');
}

type Json = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Confere a pasta de evidência da empresa: manifesto da empresa, cada pasta de corrente e a coerência do resumo. */
export function conferirEvidenciaDaEmpresa(arquivos: ReadonlyMap<string, string>): {
  readonly ok: boolean;
  readonly problemas: readonly string[];
  readonly eventos: number;
  readonly correntes: number;
} {
  const problemas: string[] = [];
  const falhou = (p: string) => ({ ok: false, problemas: [p], eventos: 0, correntes: 0 });
  let manifesto: unknown;
  try {
    manifesto = JSON.parse(arquivos.get(ARQUIVO_DO_MANIFESTO_DA_EMPRESA) ?? '');
  } catch {
    return falhou(`${ARQUIVO_DO_MANIFESTO_DA_EMPRESA} ausente ou não é JSON`);
  }
  const lista = ehObjeto(manifesto) && Array.isArray(manifesto.files) ? manifesto.files : undefined;
  if (lista === undefined) return falhou(`${ARQUIVO_DO_MANIFESTO_DA_EMPRESA} sem lista "files"`);
  const listados = new Set<string>();
  for (const f of lista) {
    const caminho = ehObjeto(f) && typeof f.path === 'string' ? f.path : '';
    const esperado = ehObjeto(f) && typeof f.sha256 === 'string' ? f.sha256 : '';
    listados.add(caminho);
    const conteudo = arquivos.get(caminho);
    if (conteudo === undefined) problemas.push(`arquivo listado e ausente: ${limpar(caminho)}`);
    else if (sha256(conteudo) !== esperado) problemas.push(`hash diferente (arquivo alterado): ${limpar(caminho)}`);
  }
  const subpastas = new Map<string, Map<string, string>>();
  for (const [nome, conteudo] of arquivos) {
    if (nome === ARQUIVO_DO_MANIFESTO_DA_EMPRESA) continue;
    if (!listados.has(nome)) problemas.push(`arquivo fora do manifesto: ${limpar(nome)}`);
    const partes = nome.split('/');
    if (partes.length === 3) {
      const pasta = `${partes[0]}/${partes[1]}`;
      const m = subpastas.get(pasta) ?? new Map<string, string>();
      m.set(partes[2] ?? '', conteudo);
      subpastas.set(pasta, m);
    } else if (partes.length !== 1) problemas.push(`arquivo fora do formato: ${limpar(nome)}`);
  }
  let eventos = 0;
  for (const [pasta, m] of subpastas) {
    const r = conferirEvidencia(m);
    eventos += r.eventos;
    for (const p of r.problemas) problemas.push(`${limpar(pasta)}: ${p}`);
  }
  let relatorio: unknown;
  try {
    relatorio = JSON.parse(arquivos.get(ARQUIVO_DO_RELATORIO_DA_EMPRESA) ?? '');
  } catch {
    problemas.push(`${ARQUIVO_DO_RELATORIO_DA_EMPRESA} ausente ou não é JSON`);
  }
  if (ehObjeto(relatorio) && Array.isArray(relatorio.repositories)) {
    const doResumo = new Set<string>();
    for (const repo of relatorio.repositories) {
      for (const c of ehObjeto(repo) && Array.isArray(repo.chains) ? repo.chains : []) {
        if (!ehObjeto(c) || typeof c.folder !== 'string') continue;
        doResumo.add(c.folder);
        const m = subpastas.get(c.folder);
        if (m === undefined) problemas.push(`o resumo cita a pasta ausente ${limpar(c.folder)}`);
        else if (sha256(m.get(ARQUIVO_DO_MANIFESTO) ?? '') !== c.manifestSha256)
          problemas.push(`o resumo não bate com o manifesto de ${limpar(c.folder)}`);
      }
    }
    for (const pasta of subpastas.keys()) {
      if (!doResumo.has(pasta)) problemas.push(`pasta fora do resumo: ${limpar(pasta)}`);
    }
    // Os totais do resumo precisam bater com as pastas (B3): sem isso, mudar números e refazer o manifesto passaria.
    const totais = ehObjeto(relatorio.totals) ? relatorio.totals : {};
    if (totais.events !== eventos || totais.chains !== subpastas.size) {
      problemas.push('os totais do resumo não batem com as pastas das correntes');
    }
  } else if (relatorio !== undefined) problemas.push('o resumo não tem a lista "repositories"');
  return { ok: problemas.length === 0, problemas, eventos, correntes: subpastas.size };
}
