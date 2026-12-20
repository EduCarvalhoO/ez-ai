// Hub de auditoria da empresa (ADR-0049): um repositório Git da empresa que recebe, de cada repositório de código e de
// cada dev, pacotes com os eventos novos do log local. Cada corrente (um log local, identificado pelo hash do primeiro
// evento) tem a própria pasta, então duas pessoas nunca gravam o mesmo arquivo. O hub é lido como entrada não
// confiável: nomes de pasta por padrão fechado, arquivos conhecidos, tamanhos limitados e tudo conferido por hash.
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import {
  idDaCorrente,
  PADRAO_DA_CORRENTE,
  PADRAO_DO_HASH,
  PADRAO_DO_NOME,
  PADRAO_DO_PACOTE,
} from '../auditoria/ancora.js';
import { verificarCadeia } from '../auditoria/cadeia.js';
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import type { ErroDeContrato, Resultado } from '../contratos/resultado.js';
import { type RegraAtiva, sha256 } from '../evidencia/relatorio.js';
import { type Lockfile, validarLockfile } from '../lockfile/lockfile.js';
import { procurarInvisiveis } from '../manifesto/manifesto.js';
import type { SistemaDeArquivos } from '../portas/index.js';

export const CAMINHO_DO_HUB = 'ez-ai-hub.json';
export const PASTA_DOS_REPOSITORIOS = 'repos';
export const ARQUIVO_DOS_EVENTOS = 'events.jsonl';
export const ARQUIVO_DO_LOCKFILE = 'lockfile.json';
export const ARQUIVO_DAS_REGRAS = 'rules.json';
export const ARQUIVO_DO_MANIFESTO_DO_PACOTE = 'manifest.json';
const ARQUIVOS_DO_PACOTE = [ARQUIVO_DOS_EVENTOS, ARQUIVO_DO_LOCKFILE, ARQUIVO_DAS_REGRAS] as const;

export const LIMITES_DO_HUB = {
  bytesDoHub: 256 * 1024,
  repositorios: 500,
  descricao: 200,
  /** Um pacote não passa disto, para caber no limite de leitura da porta de arquivos (8 MB). */
  bytesPorPacote: 4 * 1024 * 1024,
  eventosPorPacote: 20_000,
  bytesDoManifesto: 16 * 1024,
  bytesDasRegras: 1024 * 1024,
} as const;

/**
 * Atributos do Git do hub: sem conversão de fim de linha nos pacotes (o hash é dos bytes exatos; `core.autocrlf` no
 * Windows trocaria LF por CRLF) e marcados como gerados, para não poluir a revisão no GitHub e no GitLab.
 */
export const GITATTRIBUTES_DO_HUB = [
  '# Gerado por "ez-ai hub init" (ADR-0049).',
  '# Pacotes de auditoria: bytes exatos (sem troca de fim de linha) e escondidos da revisão de código.',
  `${PASTA_DOS_REPOSITORIOS}/** -text linguist-generated=true gitlab-generated=true`,
  '',
].join('\n');

export interface RepositorioDoHub {
  readonly name: string;
  readonly description?: string;
}

export interface Hub {
  readonly hubVersion: 0;
  readonly name: string;
  readonly repositories: readonly RepositorioDoHub[];
}

type Json = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export function validarHub(texto: string): Resultado<Hub> {
  const lido = lerJsonSeguro(texto, { bytes: LIMITES_DO_HUB.bytesDoHub, profundidade: 5 });
  if (!lido.ok) return lido;
  const d = lido.valor;
  const erros: ErroDeContrato[] = [];
  procurarInvisiveis(d, '', erros);
  const falha = (caminho: string, mensagem: string): void => {
    erros.push({ caminho, rule: 'hub', mensagem });
  };
  if (!ehObjeto(d)) return { ok: false, erros: [{ caminho: '', rule: 'hub', mensagem: 'a raiz é um objeto' }] };
  for (const k of Object.keys(d))
    if (!['hubVersion', 'name', 'repositories'].includes(k)) falha(`/${k}`, 'campo desconhecido');
  if (d.hubVersion !== 0) falha('/hubVersion', '"hubVersion" deve ser 0');
  if (typeof d.name !== 'string' || !PADRAO_DO_NOME.test(d.name))
    falha('/name', 'nome: a-z, 0-9, ".", "_" e "-", até 64');
  const lista = d.repositories;
  if (!Array.isArray(lista) || lista.length > LIMITES_DO_HUB.repositorios) {
    falha('/repositories', `"repositories" é uma lista de até ${LIMITES_DO_HUB.repositorios}`);
  }
  const repos: RepositorioDoHub[] = [];
  const nomes = new Set<string>();
  for (const [i, e] of (Array.isArray(lista) ? lista : []).entries()) {
    const c = `/repositories/${i}`;
    if (!ehObjeto(e) || Object.keys(e).some((k) => k !== 'name' && k !== 'description')) {
      falha(c, 'cada repositório é {"name", "description"?}');
      continue;
    }
    if (typeof e.name !== 'string' || !PADRAO_DO_NOME.test(e.name)) {
      falha(`${c}/name`, 'nome: a-z, 0-9, ".", "_" e "-", até 64');
      continue;
    }
    if (nomes.has(e.name)) falha(`${c}/name`, `nome repetido "${e.name}"`);
    nomes.add(e.name);
    const desc = e.description;
    if (
      desc !== undefined &&
      (typeof desc !== 'string' || desc.length === 0 || desc.length > LIMITES_DO_HUB.descricao)
    ) {
      falha(`${c}/description`, `"description" é texto de 1 a ${LIMITES_DO_HUB.descricao} caracteres`);
      continue;
    }
    repos.push({ name: e.name, ...(typeof desc === 'string' ? { description: desc } : {}) });
  }
  if (erros.length > 0 || typeof d.name !== 'string') return { ok: false, erros };
  return { ok: true, valor: { hubVersion: 0, name: d.name, repositories: repos } };
}

export const serializarHub = (h: Hub): string => `${JSON.stringify(h, null, 2)}\n`;

export interface ArquivoDoPacote {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
}

/** Manifesto de um pacote de auditoria: o que foi enviado, de qual corrente, por quem e com o hash de cada arquivo. */
export interface ManifestoDoPacote {
  readonly packageVersion: 0;
  readonly repository: string;
  readonly chain: string;
  readonly seqStart: number;
  readonly seqEnd: number;
  /** `previous` do primeiro evento (`null` só quando o pacote começa no `seq: 1`). */
  readonly firstPrevious: string | null;
  readonly lastHash: string;
  readonly firstAt: string;
  readonly lastAt: string;
  readonly shippedAt: string;
  /** Autodeclarado (e-mail do Git); quem atesta o envio é o provedor Git do hub, no commit. */
  readonly shippedBy: { readonly type: string; readonly id: string };
  readonly harness: string;
  readonly files: readonly ArquivoDoPacote[];
}

const pad = (n: number): string => String(n).padStart(8, '0');
export const nomeDoPacote = (seqStart: number, seqEnd: number): string => `${pad(seqStart)}-${pad(seqEnd)}`;
export const pastaDaCorrente = (repo: string, chain: string): string => `${PASTA_DOS_REPOSITORIOS}/${repo}/${chain}`;
const bytesDe = (t: string): number => Buffer.byteLength(t, 'utf8');

export interface EntradaDoPacote {
  readonly repository: string;
  readonly chain: string;
  readonly eventos: readonly EventoDeAuditoria[];
  /** Texto exato de `.harness/lock.json` (ou um lockfile vazio). */
  readonly lockfile: string;
  readonly regras: readonly RegraAtiva[];
  readonly shippedAt: string;
  readonly shippedBy: { readonly type: string; readonly id: string };
  readonly harness: string;
}

/** Divide os eventos em lotes que cabem num pacote (bytes e quantidade). */
export function lotesDeEventos(eventos: readonly EventoDeAuditoria[]): EventoDeAuditoria[][] {
  const lotes: EventoDeAuditoria[][] = [];
  let atual: EventoDeAuditoria[] = [];
  let bytes = 0;
  for (const e of eventos) {
    const b = bytesDe(`${JSON.stringify(e)}\n`);
    if (
      atual.length > 0 &&
      (bytes + b > LIMITES_DO_HUB.bytesPorPacote || atual.length >= LIMITES_DO_HUB.eventosPorPacote)
    ) {
      lotes.push(atual);
      atual = [];
      bytes = 0;
    }
    atual.push(e);
    bytes += b;
  }
  if (atual.length > 0) lotes.push(atual);
  return lotes;
}

/** Monta os arquivos de um pacote (nome da pasta e conteúdo de cada arquivo). Os eventos já vêm com a corrente conferida. */
export function montarPacote(e: EntradaDoPacote): { readonly pasta: string; readonly arquivos: Map<string, string> } {
  const primeiro = e.eventos[0];
  const ultimo = e.eventos.at(-1);
  if (primeiro === undefined || ultimo === undefined) throw new Error('pacote sem eventos');
  const arquivos = new Map<string, string>();
  arquivos.set(ARQUIVO_DOS_EVENTOS, e.eventos.map((v) => `${JSON.stringify(v)}\n`).join(''));
  arquivos.set(ARQUIVO_DO_LOCKFILE, e.lockfile);
  arquivos.set(ARQUIVO_DAS_REGRAS, `${JSON.stringify({ rulesVersion: 0, rules: e.regras }, null, 2)}\n`);
  const manifesto: ManifestoDoPacote = {
    packageVersion: 0,
    repository: e.repository,
    chain: e.chain,
    seqStart: primeiro.seq,
    seqEnd: ultimo.seq,
    firstPrevious: primeiro.previous,
    lastHash: ultimo.hash,
    firstAt: primeiro.at,
    lastAt: ultimo.at,
    shippedAt: e.shippedAt,
    shippedBy: { type: e.shippedBy.type, id: e.shippedBy.id.slice(0, 200) },
    harness: e.harness,
    files: [...arquivos.entries()].map(([path, conteudo]) => ({
      path,
      sha256: sha256(conteudo),
      bytes: bytesDe(conteudo),
    })),
  };
  arquivos.set(ARQUIVO_DO_MANIFESTO_DO_PACOTE, `${JSON.stringify(manifesto, null, 2)}\n`);
  return { pasta: `${pastaDaCorrente(e.repository, e.chain)}/${nomeDoPacote(primeiro.seq, ultimo.seq)}`, arquivos };
}

const inteiro = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;
const instante = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));

export function validarManifestoDoPacote(texto: string): Resultado<ManifestoDoPacote> {
  const lido = lerJsonSeguro(texto, { bytes: LIMITES_DO_HUB.bytesDoManifesto, profundidade: 5 });
  if (!lido.ok) return lido;
  const d = lido.valor;
  const falha = (mensagem: string): Resultado<ManifestoDoPacote> => ({
    ok: false,
    erros: [{ caminho: '', rule: 'pacote-de-auditoria', mensagem }],
  });
  if (!ehObjeto(d)) return falha('o manifesto é um objeto');
  const chaves = [
    'packageVersion',
    'repository',
    'chain',
    'seqStart',
    'seqEnd',
    'firstPrevious',
    'lastHash',
    'firstAt',
    'lastAt',
    'shippedAt',
    'shippedBy',
    'harness',
    'files',
  ];
  if (Object.keys(d).some((k) => !chaves.includes(k))) return falha('campo desconhecido no manifesto');
  if (d.packageVersion !== 0) return falha('"packageVersion" deve ser 0');
  if (typeof d.repository !== 'string' || !PADRAO_DO_NOME.test(d.repository)) return falha('"repository" inválido');
  if (typeof d.chain !== 'string' || !PADRAO_DA_CORRENTE.test(d.chain)) return falha('"chain" inválido');
  if (!inteiro(d.seqStart) || !inteiro(d.seqEnd) || d.seqEnd < d.seqStart)
    return falha('"seqStart"/"seqEnd" inválidos');
  if (d.firstPrevious !== null && (typeof d.firstPrevious !== 'string' || !PADRAO_DO_HASH.test(d.firstPrevious)))
    return falha('"firstPrevious" inválido');
  if ((d.firstPrevious === null) !== (d.seqStart === 1)) return falha('"firstPrevious" é null só no seq 1');
  if (typeof d.lastHash !== 'string' || !PADRAO_DO_HASH.test(d.lastHash)) return falha('"lastHash" inválido');
  if (!instante(d.firstAt) || !instante(d.lastAt) || !instante(d.shippedAt)) return falha('instante inválido');
  const por = d.shippedBy;
  if (
    !ehObjeto(por) ||
    typeof por.type !== 'string' ||
    typeof por.id !== 'string' ||
    por.id.length > 200 ||
    por.type.length > 20
  )
    return falha('"shippedBy" inválido');
  if (typeof d.harness !== 'string' || d.harness.length > 50) return falha('"harness" inválido');
  if (!Array.isArray(d.files) || d.files.length !== ARQUIVOS_DO_PACOTE.length) return falha('"files" inválido');
  const files: ArquivoDoPacote[] = [];
  for (const [i, f] of d.files.entries()) {
    if (
      !ehObjeto(f) ||
      f.path !== ARQUIVOS_DO_PACOTE[i] ||
      typeof f.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(f.sha256) ||
      typeof f.bytes !== 'number' ||
      !Number.isSafeInteger(f.bytes) ||
      f.bytes < 0
    )
      return falha(`"files/${i}" inválido`);
    files.push({ path: ARQUIVOS_DO_PACOTE[i] ?? '', sha256: f.sha256, bytes: f.bytes });
  }
  const resultado: ManifestoDoPacote = {
    packageVersion: 0,
    repository: d.repository,
    chain: d.chain,
    seqStart: d.seqStart,
    seqEnd: d.seqEnd,
    firstPrevious: d.firstPrevious,
    lastHash: d.lastHash,
    firstAt: d.firstAt,
    lastAt: d.lastAt,
    shippedAt: d.shippedAt,
    shippedBy: { type: por.type, id: por.id },
    harness: d.harness,
    files,
  };
  return { ok: true, valor: resultado };
}

function validarRegras(texto: string): RegraAtiva[] | undefined {
  const lido = lerJsonSeguro(texto, { bytes: LIMITES_DO_HUB.bytesDasRegras, profundidade: 5 });
  if (!lido.ok || !ehObjeto(lido.valor) || lido.valor.rulesVersion !== 0 || !Array.isArray(lido.valor.rules))
    return undefined;
  const regras: RegraAtiva[] = [];
  for (const r of lido.valor.rules) {
    if (
      !ehObjeto(r) ||
      typeof r.id !== 'string' ||
      typeof r.effect !== 'string' ||
      typeof r.category !== 'string' ||
      typeof r.source !== 'string' ||
      (r.level !== 'project' && r.level !== 'package' && r.level !== 'organization')
    )
      return undefined;
    regras.push({ id: r.id, effect: r.effect, category: r.category, level: r.level, source: r.source });
  }
  return regras;
}

/** Um pacote lido do hub, já conferido por dentro (hashes, corrente do trecho, lockfile e regras). */
export interface PacoteLido {
  readonly pasta: string;
  readonly manifesto: ManifestoDoPacote;
  readonly eventos: readonly EventoDeAuditoria[];
  readonly lockfile: Lockfile;
  readonly regras: readonly RegraAtiva[];
}

/** Pastas de pacote de uma corrente, em ordem, e os problemas de nomes que não cabem no formato. */
async function pastasDaCorrente(
  arquivos: SistemaDeArquivos,
  repo: string,
  chain: string,
): Promise<{ readonly pastas: string[]; readonly problemas: string[] }> {
  const base = pastaDaCorrente(repo, chain);
  const problemas: string[] = [];
  const nomes = new Set<string>();
  const lista = await arquivos.listar(base, {
    aoPular: (c) => problemas.push(`link ou arquivo especial ignorado: ${c}`),
  });
  for (const c of lista) {
    const partes = c.slice(base.length + 1).split('/');
    const [pasta, arquivo] = partes;
    if (partes.length !== 2 || pasta === undefined || !PADRAO_DO_PACOTE.test(pasta)) {
      problemas.push(`arquivo fora do formato do hub: ${c}`);
      continue;
    }
    if (
      arquivo !== ARQUIVO_DO_MANIFESTO_DO_PACOTE &&
      !(ARQUIVOS_DO_PACOTE as readonly string[]).includes(arquivo ?? '')
    ) {
      problemas.push(`arquivo desconhecido no pacote: ${c}`);
    }
    nomes.add(pasta);
  }
  return { pastas: [...nomes].sort(), problemas };
}

/** Lê e confere um pacote por dentro. `continua` é a cabeça do pacote anterior (ou `null` para o primeiro). */
export async function lerPacote(
  arquivos: SistemaDeArquivos,
  repo: string,
  chain: string,
  pasta: string,
  continua: { readonly seq: number; readonly hash: string } | null | 'qualquer',
): Promise<{ ok: true; pacote: PacoteLido } | { ok: false; problema: string }> {
  const caminho = `${pastaDaCorrente(repo, chain)}/${pasta}`;
  const falha = (p: string): { ok: false; problema: string } => ({ ok: false, problema: `${caminho}: ${p}` });
  let manifestoTexto: string;
  try {
    manifestoTexto = await arquivos.read(`${caminho}/${ARQUIVO_DO_MANIFESTO_DO_PACOTE}`);
  } catch {
    return falha('sem manifest.json legível');
  }
  const m = validarManifestoDoPacote(manifestoTexto);
  if (!m.ok) return falha(`manifesto inválido: ${m.erros[0]?.mensagem ?? ''}`);
  const man = m.valor;
  if (man.repository !== repo || man.chain !== chain) return falha('o manifesto é de outro repositório ou corrente');
  if (nomeDoPacote(man.seqStart, man.seqEnd) !== pasta)
    return falha('o nome da pasta não bate com os seq do manifesto');
  const conteudo = new Map<string, string>();
  for (const f of man.files) {
    let t: string;
    try {
      t = await arquivos.read(`${caminho}/${f.path}`);
    } catch {
      return falha(`falta ${f.path} ou não é texto legível`);
    }
    if (sha256(t) !== f.sha256) return falha(`hash diferente (arquivo alterado): ${f.path}`);
    conteudo.set(f.path, t);
  }
  const linhas = (conteudo.get(ARQUIVO_DOS_EVENTOS) ?? '').split('\n').filter((l) => l !== '');
  if (linhas.length !== man.seqEnd - man.seqStart + 1) return falha('quantidade de eventos diferente do manifesto');
  if (continua !== 'qualquer') {
    if (
      continua === null ? man.seqStart !== 1 : man.seqStart !== continua.seq + 1 || man.firstPrevious !== continua.hash
    ) {
      return falha('o pacote não continua o anterior (buraco ou corrente reescrita)');
    }
  }
  const cadeia = verificarCadeia(
    linhas,
    man.firstPrevious === null ? undefined : { seq: man.seqStart - 1, hash: man.firstPrevious },
  );
  if (!cadeia.ok) return falha(`corrente quebrada na linha ${cadeia.linha + 1}: ${cadeia.erros[0]?.mensagem ?? ''}`);
  const primeiro = cadeia.eventos[0];
  const ultimo = cadeia.eventos.at(-1);
  if (ultimo?.hash !== man.lastHash || primeiro?.at !== man.firstAt || ultimo.at !== man.lastAt)
    return falha('o manifesto não descreve os eventos do pacote');
  if (man.seqStart === 1 && primeiro && idDaCorrente(primeiro.hash) !== chain)
    return falha('o id da corrente não é o hash do primeiro evento');
  const lock = validarLockfile(conteudo.get(ARQUIVO_DO_LOCKFILE) ?? '');
  if (!lock.ok) return falha('lockfile.json inválido');
  const regras = validarRegras(conteudo.get(ARQUIVO_DAS_REGRAS) ?? '');
  if (!regras) return falha('rules.json inválido');
  return { ok: true, pacote: { pasta, manifesto: man, eventos: cadeia.eventos, lockfile: lock.valor, regras } };
}

/** Último pacote de uma corrente no hub (conferido por dentro), ou `undefined` se a corrente ainda não foi enviada. */
export async function ultimoPacote(
  arquivos: SistemaDeArquivos,
  repo: string,
  chain: string,
): Promise<{ ok: true; pacote?: PacoteLido } | { ok: false; problema: string }> {
  const { pastas } = await pastasDaCorrente(arquivos, repo, chain);
  const ultima = pastas.at(-1);
  if (ultima === undefined) return { ok: true };
  const r = await lerPacote(arquivos, repo, chain, ultima, 'qualquer');
  return r.ok ? { ok: true, pacote: r.pacote } : r;
}

export interface CorrenteDoHub {
  readonly repository: string;
  readonly chain: string;
  readonly pacotes: readonly PacoteLido[];
  readonly problemas: readonly string[];
}

/** Lê e confere uma corrente inteira do hub: cada pacote começa exatamente onde o anterior terminou. */
export async function lerCorrente(arquivos: SistemaDeArquivos, repo: string, chain: string): Promise<CorrenteDoHub> {
  const { pastas, problemas } = await pastasDaCorrente(arquivos, repo, chain);
  const pacotes: PacoteLido[] = [];
  let cabeca: { seq: number; hash: string } | null = null;
  for (const pasta of pastas) {
    const r = await lerPacote(arquivos, repo, chain, pasta, cabeca);
    if (!r.ok) {
      problemas.push(r.problema);
      break;
    }
    pacotes.push(r.pacote);
    cabeca = { seq: r.pacote.manifesto.seqEnd, hash: r.pacote.manifesto.lastHash };
  }
  return { repository: repo, chain, pacotes, problemas };
}

/** Correntes de um repositório no hub (pastas com nome de corrente) e os nomes fora do formato. */
export async function correntesDoRepositorio(
  arquivos: SistemaDeArquivos,
  repo: string,
): Promise<{ readonly correntes: string[]; readonly problemas: string[] }> {
  const base = `${PASTA_DOS_REPOSITORIOS}/${repo}`;
  const problemas: string[] = [];
  const correntes = new Set<string>();
  for (const c of await arquivos.listar(base, {
    aoPular: (p) => problemas.push(`link ou arquivo especial ignorado: ${p}`),
  })) {
    const [chain, ...resto] = c.slice(base.length + 1).split('/');
    if (chain === undefined || !PADRAO_DA_CORRENTE.test(chain) || resto.length === 0) {
      problemas.push(`arquivo fora do formato do hub: ${c}`);
      continue;
    }
    correntes.add(chain);
  }
  return { correntes: [...correntes].sort(), problemas };
}

/** Repositórios com pasta em `repos/` que não estão em `ez-ai-hub.json` (pacote de quem não foi cadastrado). */
export async function repositoriosNaoCadastrados(arquivos: SistemaDeArquivos, hub: Hub): Promise<string[]> {
  const cadastrados = new Set(hub.repositories.map((r) => r.name));
  const vistos = new Set<string>();
  for (const c of await arquivos.listar(PASTA_DOS_REPOSITORIOS, { aoPular: () => undefined })) {
    const nome = c.split('/')[1];
    if (nome !== undefined && !cadastrados.has(nome)) vistos.add(nome);
  }
  return [...vistos].sort();
}
