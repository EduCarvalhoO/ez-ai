// Hubs remotos (ADR-0051): o mesmo formato de pacote do hub em Git (ADR-0049), guardado num bucket S3 (ou compatível,
// como MinIO) ou no servidor do hub (`ez-ai hub serve`). Os dois viram uma porta de arquivos parcial, com só o que o
// `audit ship` usa: ler, listar e criar sem sobrescrever. Nenhuma credencial é gravada nem impressa: S3 lê as variáveis
// padrão da AWS e o servidor recebe o token do login OIDC ou de EZ_AI_HUB_TOKEN.
import { createHash, createHmac } from 'node:crypto';
import type { SistemaDeArquivos } from '../core/portas/index.js';
import { exigirCaminhoDoProjeto } from '../core/seguranca/caminhos.js';
import { problemaNoEndpoint } from '../core/telemetria/endpoint.js';

type Buscar = (url: string, init: RequestInit) => Promise<Response>;

/** Teto de um arquivo lido do hub remoto: o mesmo da porta de arquivos local. */
const BYTES_MAXIMOS = 8 * 1024 * 1024;
const MAXIMO_DE_CHAVES = 200_000;
const PRAZO_MS = 30_000;

function naoExiste(caminho: string): Error {
  return Object.assign(new Error(`${caminho} não existe no hub remoto`), { code: 'ENOENT' });
}

const naoSuportado = (nome: string) => (): Promise<never> =>
  Promise.reject(new Error(`hub remoto: "${nome}" não é suportado (só ler, listar e criar sem sobrescrever)`));

async function lerTexto(resposta: Response): Promise<string> {
  const tamanho = Number(resposta.headers.get('content-length') ?? '0');
  if (tamanho > BYTES_MAXIMOS) throw new Error('arquivo do hub remoto maior que 8 MB');
  const bytes = new Uint8Array(await resposta.arrayBuffer());
  if (bytes.byteLength > BYTES_MAXIMOS) throw new Error('arquivo do hub remoto maior que 8 MB');
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

function porta(
  raiz: string,
  m: Pick<SistemaDeArquivos, 'read' | 'listar' | 'criarExclusivo' | 'existe'>,
): SistemaDeArquivos {
  return {
    raiz,
    read: m.read,
    listar: m.listar,
    criarExclusivo: m.criarExclusivo,
    existe: m.existe,
    gravar: naoSuportado('gravar'),
    acrescentar: naoSuportado('acrescentar'),
    copiar: naoSuportado('copiar'),
    trocarPasta: naoSuportado('trocarPasta'),
    removerPasta: naoSuportado('removerPasta'),
    remover: naoSuportado('remover'),
  };
}

// ---------------------------------------------------------------- S3 (assinatura AWS Signature Version 4)

export interface CredenciaisAws {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly sessionToken?: string;
}

const sha256Hex = (dados: string | Uint8Array): string => createHash('sha256').update(dados).digest('hex');
const hmac = (chave: string | Buffer, dados: string): Buffer => createHmac('sha256', chave).update(dados).digest();

/** Codificação de URI da AWS: tudo menos A-Z a-z 0-9 - _ . ~ (e "/" no caminho). */
export function codificarAws(texto: string, manterBarra: boolean): string {
  let saida = '';
  for (const byte of new TextEncoder().encode(texto)) {
    const c = String.fromCharCode(byte);
    if (/[A-Za-z0-9_.~-]/.test(c) || (manterBarra && c === '/')) saida += c;
    else saida += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return saida;
}

export interface PedidoAssinavel {
  readonly method: string;
  readonly url: URL;
  /** Cabeçalhos assinados além de host, x-amz-date e x-amz-content-sha256. */
  readonly headers: Readonly<Record<string, string>>;
  readonly payloadSha256: string;
}

/** Assina um pedido S3 com SigV4; devolve os cabeçalhos a enviar (inclui Authorization). */
export function assinarSigV4(
  p: PedidoAssinavel,
  cred: CredenciaisAws,
  regiao: string,
  agora: Date,
): Record<string, string> {
  const amzDate = agora
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const dia = amzDate.slice(0, 8);
  const cab: Record<string, string> = {
    ...Object.fromEntries(Object.entries(p.headers).map(([k, v]) => [k.toLowerCase(), v.trim()])),
    host: p.url.host,
    'x-amz-content-sha256': p.payloadSha256,
    'x-amz-date': amzDate,
    ...(cred.sessionToken ? { 'x-amz-security-token': cred.sessionToken } : {}),
  };
  const nomes = Object.keys(cab).sort();
  const consulta = [...p.url.searchParams.entries()]
    .map(([k, v]) => [codificarAws(k, false), codificarAws(v, false)] as const)
    .sort(([a, x], [b, y]) => (a < b ? -1 : a > b ? 1 : x < y ? -1 : x > y ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const canonico = [
    p.method,
    codificarAws(decodeURIComponent(p.url.pathname), true),
    consulta,
    ...nomes.map((n) => `${n}:${cab[n]}`),
    '',
    nomes.join(';'),
    p.payloadSha256,
  ].join('\n');
  const escopo = `${dia}/${regiao}/s3/aws4_request`;
  const texto = ['AWS4-HMAC-SHA256', amzDate, escopo, sha256Hex(canonico)].join('\n');
  const chave = hmac(hmac(hmac(hmac(`AWS4${cred.secretAccessKey}`, dia), regiao), 's3'), 'aws4_request');
  const assinatura = createHmac('sha256', chave).update(texto).digest('hex');
  const { host: _host, ...enviar } = cab;
  return {
    ...enviar,
    authorization: `AWS4-HMAC-SHA256 Credential=${cred.accessKeyId}/${escopo}, SignedHeaders=${nomes.join(';')}, Signature=${assinatura}`,
  };
}

export interface OpcoesDoS3 {
  readonly bucket: string;
  readonly region: string;
  readonly prefix?: string;
  readonly endpoint?: string;
  readonly environment?: NodeJS.ProcessEnv;
  readonly buscar?: Buscar;
  readonly agora?: () => Date;
}

export function credenciaisDoAmbiente(env: NodeJS.ProcessEnv): CredenciaisAws {
  const id = env.AWS_ACCESS_KEY_ID;
  const segredo = env.AWS_SECRET_ACCESS_KEY;
  if (!id || !segredo) {
    throw new Error('defina AWS_ACCESS_KEY_ID e AWS_SECRET_ACCESS_KEY (e AWS_SESSION_TOKEN, se temporárias) para o S3');
  }
  for (const v of [id, segredo, env.AWS_SESSION_TOKEN ?? '']) {
    if (/[\r\n]/.test(v)) throw new Error('credencial da AWS com quebra de linha');
  }
  return {
    accessKeyId: id,
    secretAccessKey: segredo,
    ...(env.AWS_SESSION_TOKEN ? { sessionToken: env.AWS_SESSION_TOKEN } : {}),
  };
}

/** Bucket S3 como hub. Sem endpoint: AWS, endereço virtual-hosted; com endpoint (MinIO etc.): path-style. */
export function criarHubS3(o: OpcoesDoS3): SistemaDeArquivos {
  const buscar: Buscar = o.buscar ?? ((u, i) => fetch(u, i));
  const agora = o.agora ?? (() => new Date());
  const base = o.endpoint ? `${o.endpoint}/${o.bucket}` : `https://${o.bucket}.s3.${o.region}.amazonaws.com`;
  const problema = problemaNoEndpoint(base);
  if (problema) throw new Error(`endpoint do S3 recusado: ${problema}`);
  const prefixo = o.prefix ? `${o.prefix}/` : '';
  const raiz = `s3://${o.bucket}/${prefixo}`;
  const urlDoObjeto = (caminho: string): URL => {
    exigirCaminhoDoProjeto(caminho);
    return new URL(`${base}/${codificarAws(prefixo + caminho, true)}`);
  };
  async function pedir(
    metodo: string,
    url: URL,
    corpo?: string,
    extra: Record<string, string> = {},
  ): Promise<Response> {
    const cred = credenciaisDoAmbiente(o.environment ?? process.env);
    const cabecalhos = assinarSigV4(
      { method: metodo, url, headers: extra, payloadSha256: sha256Hex(corpo ?? '') },
      cred,
      o.region,
      agora(),
    );
    return buscar(url.toString(), {
      method: metodo,
      headers: cabecalhos,
      ...(corpo !== undefined ? { body: corpo } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(PRAZO_MS),
    });
  }
  const erroDoS3 = async (r: Response, acao: string): Promise<Error> => {
    const corpo = await r.text().catch(() => '');
    const codigo = /<Code>([^<]{1,80})<\/Code>/.exec(corpo)?.[1] ?? '';
    return new Error(`S3 recusou ${acao} (HTTP ${r.status}${codigo ? `, ${codigo}` : ''})`);
  };
  return porta(raiz, {
    async read(caminho) {
      const r = await pedir('GET', urlDoObjeto(caminho));
      if (r.status === 404) {
        await r.body?.cancel().catch(() => undefined);
        throw naoExiste(caminho);
      }
      if (!r.ok) throw await erroDoS3(r, `ler ${caminho}`);
      return lerTexto(r);
    },
    async existe(caminho) {
      const r = await pedir('HEAD', urlDoObjeto(caminho));
      await r.body?.cancel().catch(() => undefined);
      if (r.status === 404) return false;
      if (!r.ok) throw new Error(`S3 recusou conferir ${caminho} (HTTP ${r.status})`);
      return true;
    },
    async listar(pasta) {
      exigirCaminhoDoProjeto(pasta);
      const chaves: string[] = [];
      let continuacao: string | undefined;
      do {
        const url = new URL(`${base}/`);
        url.searchParams.set('list-type', '2');
        url.searchParams.set('prefix', `${prefixo}${pasta}/`);
        if (continuacao) url.searchParams.set('continuation-token', continuacao);
        const r = await pedir('GET', url);
        if (!r.ok) throw await erroDoS3(r, `listar ${pasta}`);
        const xml = await lerTexto(r);
        for (const m of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) {
          const chave = decodificarXml(m[1] ?? '');
          if (chave.startsWith(prefixo)) chaves.push(chave.slice(prefixo.length));
          if (chaves.length > MAXIMO_DE_CHAVES) throw new Error('hub S3 com objetos demais para listar');
        }
        const truncado = /<IsTruncated>true<\/IsTruncated>/.test(xml);
        continuacao = truncado ? decodificarXml(/<NextContinuationToken>([^<]*)</.exec(xml)?.[1] ?? '') : undefined;
        if (truncado && !continuacao) throw new Error('resposta do S3 sem token de continuação');
      } while (continuacao);
      return chaves.sort();
    },
    async criarExclusivo(caminho, conteudo) {
      // Gravação condicional: "If-None-Match: *" faz o S3 recusar (412) se o objeto já existe; nunca por cima.
      const r = await pedir('PUT', urlDoObjeto(caminho), conteudo, {
        'if-none-match': '*',
        'content-type': 'application/octet-stream',
      });
      await r.body?.cancel().catch(() => undefined);
      if (r.status === 412 || r.status === 409) return false;
      if (!r.ok) throw new Error(`S3 recusou gravar ${caminho} (HTTP ${r.status})`);
      return true;
    },
  });
}

function decodificarXml(t: string): string {
  return t
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

// ---------------------------------------------------------------- servidor do hub (`ez-ai hub serve`)

export interface OpcoesDoServidorRemoto {
  readonly url: string;
  /** Valor do Bearer: id_token do login OIDC ou token do servidor. Nunca é impresso. */
  readonly token: string;
  readonly buscar?: Buscar;
}

export function criarHubNoServidor(o: OpcoesDoServidorRemoto): SistemaDeArquivos {
  const problema = problemaNoEndpoint(o.url);
  if (problema) throw new Error(`URL do servidor do hub recusada: ${problema}`);
  if (/[\r\n]/.test(o.token) || o.token === '') throw new Error('token do hub vazio ou com quebra de linha');
  const buscar: Buscar = o.buscar ?? ((u, i) => fetch(u, i));
  const base = o.url.replace(/\/+$/, '');
  async function pedir(rota: string, param: string, valor: string, metodo = 'GET', corpo?: string): Promise<Response> {
    exigirCaminhoDoProjeto(valor);
    const url = new URL(`${base}${rota}`);
    url.searchParams.set(param, valor);
    return buscar(url.toString(), {
      method: metodo,
      headers: {
        authorization: `Bearer ${o.token}`,
        ...(corpo !== undefined ? { 'content-type': 'text/plain; charset=utf-8' } : {}),
      },
      ...(corpo !== undefined ? { body: corpo } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(PRAZO_MS),
    });
  }
  const recusa = async (r: Response, acao: string): Promise<Error> => {
    const corpo = (await r.text().catch(() => '')).slice(0, 300).replace(/[^\x20-\x7e\u00a0-\u00ff]/g, ' ');
    if (r.status === 401 || r.status === 403)
      return new Error(
        `o servidor do hub recusou o acesso (${r.status}): faça "ez-ai login" de novo ou confira o token`,
      );
    return new Error(`o servidor do hub recusou ${acao} (HTTP ${r.status}): ${corpo}`);
  };
  return porta(base, {
    async read(caminho) {
      const r = await pedir('/v1/fs/read', 'path', caminho);
      if (r.status === 404) {
        await r.body?.cancel().catch(() => undefined);
        throw naoExiste(caminho);
      }
      if (!r.ok) throw await recusa(r, `ler ${caminho}`);
      return lerTexto(r);
    },
    async existe(caminho) {
      try {
        await this.read(caminho);
        return true;
      } catch (e: unknown) {
        if ((e as { code?: string }).code === 'ENOENT') return false;
        throw e;
      }
    },
    async listar(pasta) {
      const r = await pedir('/v1/fs/list', 'dir', pasta);
      if (!r.ok) throw await recusa(r, `listar ${pasta}`);
      const lido: unknown = JSON.parse(await lerTexto(r));
      const lista = (lido as { files?: unknown }).files;
      if (!Array.isArray(lista) || lista.length > MAXIMO_DE_CHAVES || lista.some((x) => typeof x !== 'string'))
        throw new Error('resposta de listagem do servidor do hub fora do formato');
      return (lista as string[]).filter((c) => c.startsWith(`${pasta}/`)).sort();
    },
    async criarExclusivo(caminho, conteudo) {
      const r = await pedir('/v1/fs/create', 'path', caminho, 'PUT', conteudo);
      if (r.status === 409) {
        await r.body?.cancel().catch(() => undefined);
        return false;
      }
      if (!r.ok) throw await recusa(r, `gravar ${caminho}`);
      await r.body?.cancel().catch(() => undefined);
      return true;
    },
  });
}
