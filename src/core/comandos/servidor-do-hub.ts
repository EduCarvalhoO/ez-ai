// Servidor do hub de auditoria (ADR-0051): `ez-ai hub serve` recebe pacotes por HTTPS, no mesmo formato do hub em Git
// (ADR-0049), e serve o painel. É um armazém só de acréscimo: nada é sobrescrito nem apagado, e o manifesto de um
// pacote só entra se a corrente inteira continuar conferindo com ele. Cada pacote aceito ganha um recibo com a
// identidade de quem enviou, atestada pelo servidor (OIDC ou token), e não mais autodeclarada.
// Este módulo decide; a plataforma abre a porta HTTP e confere o token.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { PADRAO_DA_CORRENTE, PADRAO_DO_NOME, PADRAO_DO_PACOTE } from '../auditoria/ancora.js';
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import type { ErroDeContrato, Resultado } from '../contratos/resultado.js';
import type { ResultadoDoComando } from './base.js';
import {
  ARQUIVO_DAS_REGRAS,
  ARQUIVO_DO_LOCKFILE,
  ARQUIVO_DO_MANIFESTO_DO_PACOTE,
  ARQUIVO_DOS_EVENTOS,
  CAMINHO_DO_HUB,
  LIMITES_DO_HUB,
  lerCorrente,
  PASTA_DOS_REPOSITORIOS,
} from '../hub/hub.js';
import { montarPainel, type ReciboDoServidor } from '../hub/painel.js';
import type { SistemaDeArquivos } from '../portas/index.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { conferirGatesAssinados } from '../aprovacao/chave-externa.js';
import { carregarChavesDoHub, carregarHub, conferirHub, type ContextoDoHub } from './hub.js';

export const PAPEIS_DO_SERVIDOR = ['ship', 'view'] as const;
export type PapelNoServidor = (typeof PAPEIS_DO_SERVIDOR)[number];

export interface TokenDoServidor {
  readonly name: string;
  /** sha256 (hex) do token; o token em si nunca fica no arquivo. */
  readonly sha256: string;
  readonly roles: readonly PapelNoServidor[];
}

export interface ConfiguracaoDoServidorDoHub {
  readonly serverVersion: 0;
  readonly tokens: readonly TokenDoServidor[];
  readonly oidc?: {
    readonly issuer: string;
    /** `aud` exigido: o client_id do app de login do ez-ai no provedor. */
    readonly audience: string;
    /** Domínios (`empresa.com`) ou e-mails exatos aceitos para enviar pacotes. */
    readonly shippers: readonly string[];
    /** Domínios ou e-mails que podem ver o painel. */
    readonly viewers: readonly string[];
  };
}

/** Quem fez o pedido, já conferido pela plataforma. */
export interface Credencial {
  readonly method: 'token' | 'oidc';
  readonly subject: string;
  readonly email?: string;
  readonly roles: readonly PapelNoServidor[];
}

export interface PedidoAoHub {
  readonly method: string;
  readonly rota: string;
  readonly parametros: URLSearchParams;
  readonly corpo?: string;
}

export interface RespostaDoHub {
  readonly status: number;
  readonly tipo: string;
  readonly corpo: string;
}

const PASTA_DOS_RECIBOS = 'receipts';
const ARQUIVOS_DO_PACOTE = [
  ARQUIVO_DOS_EVENTOS,
  ARQUIVO_DO_LOCKFILE,
  ARQUIVO_DAS_REGRAS,
  ARQUIVO_DO_MANIFESTO_DO_PACOTE,
];
const SHA256 = /^[0-9a-f]{64}$/;

type Json = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export function validarConfiguracaoDoServidor(texto: string): Resultado<ConfiguracaoDoServidorDoHub> {
  const lido = lerJsonSeguro(texto, { bytes: 256 * 1024, profundidade: 5 });
  if (!lido.ok) return lido;
  const d = lido.valor;
  const erros: ErroDeContrato[] = [];
  const falha = (caminho: string, mensagem: string) => erros.push({ caminho, rule: 'hub-server', mensagem });
  if (!ehObjeto(d) || d.serverVersion !== 0)
    return { ok: false, erros: [{ caminho: '', rule: 'hub-server', mensagem: '{"serverVersion": 0, ...}' }] };
  for (const k of Object.keys(d))
    if (!['serverVersion', 'tokens', 'oidc'].includes(k)) falha(`/${k}`, 'campo desconhecido');
  const tokens: TokenDoServidor[] = [];
  const lista = d.tokens ?? [];
  if (!Array.isArray(lista) || lista.length > 500) falha('/tokens', 'lista de até 500');
  for (const [i, t] of (Array.isArray(lista) ? lista : []).entries()) {
    const ok =
      ehObjeto(t) &&
      typeof t.name === 'string' &&
      PADRAO_DO_NOME.test(t.name) &&
      typeof t.sha256 === 'string' &&
      SHA256.test(t.sha256) &&
      Array.isArray(t.roles) &&
      t.roles.length > 0 &&
      t.roles.every((r) => (PAPEIS_DO_SERVIDOR as readonly unknown[]).includes(r)) &&
      Object.keys(t).every((k) => ['name', 'sha256', 'roles'].includes(k));
    if (!ok) falha(`/tokens/${i}`, '{"name", "sha256" (hex do token), "roles": ["ship"|"view"]}');
    else tokens.push(t as unknown as TokenDoServidor);
  }
  let oidc: ConfiguracaoDoServidorDoHub['oidc'];
  if (d.oidc !== undefined) {
    const o = d.oidc;
    const lista = (v: unknown) =>
      Array.isArray(v) && v.length <= 200 && v.every((x) => typeof x === 'string' && x.length > 2 && x.length <= 320);
    if (
      !ehObjeto(o) ||
      typeof o.issuer !== 'string' ||
      !o.issuer.startsWith('https://') ||
      typeof o.audience !== 'string' ||
      o.audience.length === 0 ||
      !lista(o.shippers) ||
      !lista(o.viewers ?? [])
    )
      falha('/oidc', '{"issuer" (https), "audience", "shippers": [...], "viewers": [...]}');
    else
      oidc = {
        issuer: o.issuer.replace(/\/+$/, ''),
        audience: o.audience,
        shippers: o.shippers as string[],
        viewers: (o.viewers ?? []) as string[],
      };
  }
  if (tokens.length === 0 && oidc === undefined) falha('', 'declare ao menos um token ou o bloco "oidc"');
  if (erros.length > 0) return { ok: false, erros };
  return { ok: true, valor: { serverVersion: 0, tokens, ...(oidc ? { oidc } : {}) } };
}

export const hashDoToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Procura o token na configuração em tempo constante (compara os hashes inteiros, sem atalho). */
export function credencialPorToken(token: string, cfg: ConfiguracaoDoServidorDoHub): Credencial | undefined {
  const h = Buffer.from(hashDoToken(token), 'hex');
  let achado: TokenDoServidor | undefined;
  for (const t of cfg.tokens) {
    if (timingSafeEqual(h, Buffer.from(t.sha256, 'hex'))) achado = t;
  }
  return achado ? { method: 'token', subject: achado.name, roles: achado.roles } : undefined;
}

const resposta = (status: number, corpo: unknown, tipo = 'application/json; charset=utf-8'): RespostaDoHub => ({
  status,
  tipo,
  corpo: typeof corpo === 'string' ? corpo : `${JSON.stringify(corpo)}\n`,
});
const recusa = (status: number, mensagem: string): RespostaDoHub => resposta(status, { error: mensagem });

/** Caminho de leitura aceito: o cadastro do hub ou qualquer coisa sob `repos/` (formato conferido pela porta). */
function caminhoDeLeitura(c: string | null): string | undefined {
  if (c === null || c.length > 300) return undefined;
  if (c === CAMINHO_DO_HUB) return c;
  return /^repos\/[a-z0-9][a-z0-9._/-]*$/.test(c) && !c.includes('..') && !c.includes('//') ? c : undefined;
}

interface CaminhoDoPacote {
  readonly repo: string;
  readonly chain: string;
  readonly pasta: string;
  readonly arquivo: string;
}

function caminhoDeEscrita(c: string | null): CaminhoDoPacote | undefined {
  const partes = (c ?? '').split('/');
  const [raiz, repo, chain, pasta, arquivo] = partes;
  if (
    partes.length !== 5 ||
    raiz !== PASTA_DOS_REPOSITORIOS ||
    !PADRAO_DO_NOME.test(repo ?? '') ||
    !PADRAO_DA_CORRENTE.test(chain ?? '') ||
    !PADRAO_DO_PACOTE.test(pasta ?? '') ||
    !ARQUIVOS_DO_PACOTE.includes(arquivo ?? '')
  )
    return undefined;
  return { repo: repo as string, chain: chain as string, pasta: pasta as string, arquivo: arquivo as string };
}

/** Porta que enxerga o manifesto novo antes de ele existir no disco, para conferir a corrente com ele. */
function comManifesto(base: SistemaDeArquivos, caminho: string, conteudo: string): SistemaDeArquivos {
  return {
    ...base,
    read: (c) => (c === caminho ? Promise.resolve(conteudo) : base.read(c)),
    listar: async (pasta, o) => {
      const lista = await base.listar(pasta, o);
      return caminho.startsWith(`${pasta}/`) && !lista.includes(caminho) ? [...lista, caminho].sort() : lista;
    },
  };
}

let fila: Promise<unknown> = Promise.resolve();
/** Um manifesto por vez: a conferência da corrente e a gravação não se intercalam. */
function emSerie<T>(f: () => Promise<T>): Promise<T> {
  const r = fila.then(f, f);
  fila = r.catch(() => undefined);
  return r;
}

async function lerRecibos(arquivos: SistemaDeArquivos): Promise<ReciboDoServidor[]> {
  const recibos: ReciboDoServidor[] = [];
  let lista: readonly string[] = [];
  try {
    lista = await arquivos.listar(PASTA_DOS_RECIBOS, { aoPular: () => undefined });
  } catch {
    return recibos;
  }
  for (const c of lista.slice(0, 100_000)) {
    try {
      const v = JSON.parse(await arquivos.read(c)) as ReciboDoServidor;
      if (typeof v.repository === 'string' && typeof v.package === 'string' && ehObjeto(v.identity)) recibos.push(v);
    } catch {
      /* recibo ilegível não entra no painel */
    }
  }
  return recibos;
}

const idDe = (q: Credencial): string => `${q.method}:${q.subject}`;

/**
 * Dono de uma corrente no servidor: quem enviou o primeiro pacote aceito (recibo mais antigo). Só ele lê e envia o
 * resto da corrente; ninguém continua a corrente de outra pessoa com eventos inventados nem a trava com arquivo plantado.
 */
async function donoDaCorrente(arquivos: SistemaDeArquivos, repo: string, chain: string): Promise<string | undefined> {
  let lista: readonly string[];
  try {
    lista = await arquivos.listar(`${PASTA_DOS_RECIBOS}/${repo}/${chain}`, { aoPular: () => undefined });
  } catch (e) {
    // Só "não existe" quer dizer corrente nova; outro erro (permissão, disco) falha fechado.
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') return 'sem-dono';
    lista = [];
  }
  const primeiro = [...lista].sort()[0];
  if (primeiro === undefined) {
    // Corrente com pacote fechado e sem recibo (veio de um hub em Git, ou de antes do servidor): ninguém a toma pelo
    // servidor. O administrador migra gravando o recibo do dono (guia de recursos para empresas).
    const arquivosDaCorrente = await arquivos
      .listar(`${PASTA_DOS_REPOSITORIOS}/${repo}/${chain}`, { aoPular: () => undefined })
      .catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? ([] as readonly string[]) : undefined));
    if (arquivosDaCorrente === undefined) return 'sem-dono';
    return arquivosDaCorrente.some((c) => c.endsWith(`/${ARQUIVO_DO_MANIFESTO_DO_PACOTE}`)) ? 'sem-dono' : undefined;
  }
  try {
    const r = JSON.parse(await arquivos.read(primeiro)) as ReciboDoServidor;
    return `${r.identity.method}:${r.identity.subject}`;
  } catch {
    return 'ilegivel';
  }
}

/** Corrente de um caminho sob `repos/` (só pastas de corrente ou abaixo; nunca a lista de correntes do repositório). */
function correnteDoCaminho(c: string): { repo: string; chain: string } | undefined {
  const [raiz, repo, chain] = c.split('/');
  if (raiz !== PASTA_DOS_REPOSITORIOS || !PADRAO_DO_NOME.test(repo ?? '') || !PADRAO_DA_CORRENTE.test(chain ?? ''))
    return undefined;
  return { repo: repo as string, chain: chain as string };
}

/** Atende um pedido já autenticado (ou anônimo, quando `quem` é `undefined`). */
export async function atenderNoHub(
  h: ContextoDoHub,
  p: PedidoAoHub,
  quem: Credencial | undefined,
): Promise<RespostaDoHub> {
  if (p.method === 'GET' && p.rota === '/healthz') return resposta(200, { ok: true });
  if (quem === undefined) return recusa(401, 'faça login (ez-ai login) ou envie o token do hub');
  const pode = (papel: PapelNoServidor) => quem.roles.includes(papel);
  if (p.method === 'GET' && (p.rota === '/dashboard' || p.rota === '/v1/status')) {
    if (!pode('view')) return recusa(403, 'sem o papel "view"');
    const hub = await carregarHub(h.arquivos);
    if (!hub.ok) return recusa(500, 'o hub deste servidor não tem ez-ai-hub.json válido');
    const c = await conferirHub(h, hub.hub);
    const { html, resumo } = montarPainel({
      hub: hub.hub,
      correntes: c.correntes,
      problemas: c.problemas,
      avisos: c.avisos,
      geradoEm: h.relogio.agora().toISOString(),
      harness: h.harness,
      recibos: await lerRecibos(h.arquivos),
      gatesAssinados: c.gatesAssinados,
    });
    return p.rota === '/dashboard' ? resposta(200, html, 'text/html; charset=utf-8') : resposta(200, resumo);
  }
  if (!pode('ship')) return recusa(403, 'sem o papel "ship"');
  if (p.method === 'GET' && p.rota === '/v1/fs/read') {
    const c = caminhoDeLeitura(p.parametros.get('path'));
    if (!c) return recusa(400, 'caminho fora do hub');
    if (c !== CAMINHO_DO_HUB) {
      const corrente = correnteDoCaminho(c);
      if (!corrente) return recusa(400, 'só o cadastro do hub ou arquivos de uma corrente');
      const dono = await donoDaCorrente(h.arquivos, corrente.repo, corrente.chain);
      if (dono !== undefined && dono !== idDe(quem)) return recusa(403, 'esta corrente é de outra pessoa');
    }
    try {
      return resposta(200, await h.arquivos.read(c), 'text/plain; charset=utf-8');
    } catch (e: unknown) {
      const codigo = (e as { code?: string }).code;
      return codigo === 'ENOENT' || codigo === 'ENOTDIR' ? recusa(404, 'não existe') : recusa(500, 'erro de leitura');
    }
  }
  if (p.method === 'GET' && p.rota === '/v1/fs/list') {
    const c = caminhoDeLeitura(p.parametros.get('dir'));
    const corrente = c ? correnteDoCaminho(c) : undefined;
    if (!c || !corrente) return recusa(400, 'só pastas de uma corrente: repos/<repo>/<corrente>');
    const dono = await donoDaCorrente(h.arquivos, corrente.repo, corrente.chain);
    if (dono !== undefined && dono !== idDe(quem)) return recusa(403, 'esta corrente é de outra pessoa');
    try {
      return resposta(200, { files: await h.arquivos.listar(c, { aoPular: () => undefined }) });
    } catch (e: unknown) {
      const codigo = (e as { code?: string }).code;
      return codigo === 'ENOENT' || codigo === 'ENOTDIR'
        ? resposta(200, { files: [] })
        : recusa(500, 'erro de listagem');
    }
  }
  if (p.method === 'PUT' && p.rota === '/v1/fs/create') {
    const alvo = caminhoDeEscrita(p.parametros.get('path'));
    if (!alvo) return recusa(400, 'só arquivos de pacote: repos/<repo>/<corrente>/<seq>-<seq>/<arquivo>');
    const corpo = p.corpo ?? '';
    const limite =
      alvo.arquivo === ARQUIVO_DO_MANIFESTO_DO_PACOTE ? LIMITES_DO_HUB.bytesDoManifesto : LIMITES_DO_HUB.bytesPorPacote;
    if (Buffer.byteLength(corpo) > limite) return recusa(413, 'arquivo maior que o limite do pacote');
    const hub = await carregarHub(h.arquivos);
    if (!hub.ok) return recusa(500, 'o hub deste servidor não tem ez-ai-hub.json válido');
    if (!hub.hub.repositories.some((r) => r.name === alvo.repo))
      return recusa(403, `o repositório "${escaparInvisiveis(alvo.repo)}" não está cadastrado no hub`);
    const dono = await donoDaCorrente(h.arquivos, alvo.repo, alvo.chain);
    if (dono !== undefined && dono !== idDe(quem)) return recusa(403, 'esta corrente é de outra pessoa');
    const caminho = `${PASTA_DOS_REPOSITORIOS}/${alvo.repo}/${alvo.chain}/${alvo.pasta}`;
    const manifesto = `${caminho}/${ARQUIVO_DO_MANIFESTO_DO_PACOTE}`;
    if (alvo.arquivo !== ARQUIVO_DO_MANIFESTO_DO_PACOTE) {
      // Pacote já fechado (com manifesto) não recebe mais nada.
      if (await h.arquivos.existe(manifesto)) return recusa(409, 'o pacote já está fechado');
      return (await h.arquivos.criarExclusivo(`${caminho}/${alvo.arquivo}`, corpo))
        ? resposta(201, { created: true })
        : recusa(409, 'já existe; nada é sobrescrito');
    }
    return emSerie(async () => {
      // Reconfere o dono dentro da fila: dois primeiros envios simultâneos não tomam a mesma corrente.
      const donoAgora = await donoDaCorrente(h.arquivos, alvo.repo, alvo.chain);
      if (donoAgora !== undefined && donoAgora !== idDe(quem)) return recusa(403, 'esta corrente é de outra pessoa');
      const corrente = await lerCorrente(comManifesto(h.arquivos, manifesto, corpo), alvo.repo, alvo.chain);
      if (corrente.problemas.length > 0 || corrente.pacotes.at(-1)?.pasta !== alvo.pasta) {
        return recusa(
          422,
          `o pacote não fecha a corrente: ${escaparInvisiveis(corrente.problemas[0] ?? 'não é o último pacote')}`,
        );
      }
      // Gate assinado com chave que não confere com as chaves do hub não entra (a chave local é autodeclarada).
      const chaves = await carregarChavesDoHub(h.arquivos);
      if (!chaves.ok) return recusa(500, 'approver-keys.json do hub é inválido');
      const novo = corrente.pacotes.at(-1);
      const ruim =
        chaves.chaves && novo ? conferirGatesAssinados(novo.eventos, chaves.chaves).find((g) => !g.ok) : undefined;
      if (ruim)
        return recusa(
          422,
          `seq ${ruim.seq}: ${escaparInvisiveis(ruim.item)} ${ruim.step} com assinatura de chave que não confere com as chaves do hub`,
        );
      if (!(await h.arquivos.criarExclusivo(manifesto, corpo))) return recusa(409, 'já existe; nada é sobrescrito');
      const recibo: ReciboDoServidor & { readonly receivedAt: string; readonly manifestSha256: string } = {
        repository: alvo.repo,
        chain: alvo.chain,
        package: alvo.pasta,
        identity: { method: quem.method, subject: quem.subject, ...(quem.email ? { email: quem.email } : {}) },
        receivedAt: h.relogio.agora().toISOString(),
        manifestSha256: createHash('sha256').update(corpo).digest('hex'),
      };
      await h.arquivos.criarExclusivo(
        `${PASTA_DOS_RECIBOS}/${alvo.repo}/${alvo.chain}/${alvo.pasta}.json`,
        `${JSON.stringify(recibo, null, 2)}\n`,
      );
      return resposta(201, { created: true, receipt: recibo });
    });
  }
  return recusa(404, 'rota desconhecida');
}

/** `hub token <nome>`: gera um token novo para o servidor do hub; imprime o token uma vez e a linha da configuração. */
export function gerarTokenDoHub(nome: string, papeis: readonly string[]): ResultadoDoComando {
  if (!PADRAO_DO_NOME.test(nome))
    return { code: 1, output: [], erros: ['nome do token: a-z, 0-9, ".", "_" e "-", até 64'] };
  const roles = papeis.length === 0 ? ['ship'] : papeis;
  if (roles.some((r) => r !== 'ship' && r !== 'view'))
    return { code: 1, output: [], erros: ['--role aceita ship e view (separados por vírgula)'] };
  const token = `ezh_${randomBytes(32).toString('base64url')}`;
  return {
    code: 0,
    output: [
      `Token (mostrado só agora; entregue à pessoa por canal seguro e guarde como EZ_AI_HUB_TOKEN): ${token}`,
      'Acrescente em "tokens" da configuração do servidor:',
      JSON.stringify({ name: nome, sha256: hashDoToken(token), roles }),
    ],
    erros: [],
  };
}
