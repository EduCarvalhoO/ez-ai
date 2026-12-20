// Login OIDC pela rede (ADR-0051): descoberta do provedor, fluxo de dispositivo (RFC 8628: a pessoa abre um link e
// digita um código no navegador, inclusive no celular) e leitura do JWKS. O id_token fica na pasta do usuário, fora
// do projeto (o agente do projeto não o recebe pelo Git), com permissão só do dono. Nada aqui grava no projeto.
import { createHash } from 'node:crypto';
import { mkdir, open, readFile, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { conferirIdToken, type IdentidadeOidc, type Jwks, validarJwks } from '../core/identidade/oidc.js';
import { problemaNoEndpoint } from '../core/telemetria/endpoint.js';

type Buscar = (url: string, init: RequestInit) => Promise<Response>;

export interface ConfiguracaoDoProvedor {
  readonly issuer: string;
  readonly jwks_uri: string;
  readonly token_endpoint: string;
  readonly device_authorization_endpoint?: string;
}

const PRAZO_MS = 15_000;

async function buscarJson(buscar: Buscar, url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const problema = problemaNoEndpoint(url);
  if (problema) throw new Error(`URL do provedor recusada (${url}): ${problema}`);
  const r = await buscar(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(PRAZO_MS) });
  const texto = await r.text();
  if (texto.length > 256 * 1024) throw new Error('resposta do provedor grande demais');
  let v: unknown;
  try {
    v = JSON.parse(texto);
  } catch {
    throw new Error(`resposta do provedor não é JSON (HTTP ${r.status})`);
  }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('resposta do provedor não é objeto');
  return v as Record<string, unknown>;
}

export async function descobrirProvedor(issuer: string, buscar: Buscar = fetch): Promise<ConfiguracaoDoProvedor> {
  const d = await buscarJson(buscar, `${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`);
  // O emissor anunciado tem de ser o configurado (OIDC Discovery 4.3): impede trocar de provedor no meio.
  if (d.issuer !== issuer && d.issuer !== `${issuer}/`) throw new Error('o provedor anuncia outro "issuer"');
  for (const k of ['jwks_uri', 'token_endpoint'] as const) {
    if (typeof d[k] !== 'string' || problemaNoEndpoint(d[k] as string)) throw new Error(`provedor sem "${k}" https`);
  }
  const dev = d.device_authorization_endpoint;
  return {
    issuer: d.issuer as string,
    jwks_uri: d.jwks_uri as string,
    token_endpoint: d.token_endpoint as string,
    ...(typeof dev === 'string' && !problemaNoEndpoint(dev) ? { device_authorization_endpoint: dev } : {}),
  };
}

export async function lerJwks(p: ConfiguracaoDoProvedor, buscar: Buscar = fetch): Promise<Jwks> {
  return validarJwks(await buscarJson(buscar, p.jwks_uri));
}

/** Leitor de JWKS com cache e recarga quando aparece um `kid` novo (no máximo uma vez por minuto). */
export function criarLeitorDeJwks(issuer: string, buscar: Buscar = fetch): () => Promise<Jwks> {
  let cache: { jwks: Jwks; em: number } | undefined;
  return async () => {
    if (cache && Date.now() - cache.em < 60_000) return cache.jwks;
    const jwks = await lerJwks(await descobrirProvedor(issuer, buscar), buscar);
    cache = { jwks, em: Date.now() };
    return jwks;
  };
}

export interface PassoDoLogin {
  readonly verificationUri: string;
  readonly userCode: string;
}

export interface OpcoesDoLogin {
  readonly issuer: string;
  readonly clientId: string;
  readonly buscar?: Buscar;
  /** Mostra à pessoa o link e o código. */
  readonly mostrar: (p: PassoDoLogin) => void;
  readonly esperar?: (ms: number) => Promise<void>;
  readonly agora?: () => Date;
}

/** Fluxo de dispositivo: pede o código, espera a pessoa entrar no navegador e confere o id_token recebido. */
export async function loginPorDispositivo(
  o: OpcoesDoLogin,
): Promise<{ readonly idToken: string; readonly identidade: IdentidadeOidc }> {
  const buscar = o.buscar ?? fetch;
  const esperar = o.esperar ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const p = await descobrirProvedor(o.issuer, buscar);
  if (!p.device_authorization_endpoint)
    throw new Error('o provedor não oferece login por dispositivo (device_authorization_endpoint)');
  const form = (campos: Record<string, string>) => ({
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(campos).toString(),
  });
  const d = await buscarJson(
    buscar,
    p.device_authorization_endpoint,
    form({ client_id: o.clientId, scope: 'openid email profile' }),
  );
  const uri = d.verification_uri_complete ?? d.verification_uri;
  if (typeof d.device_code !== 'string' || typeof d.user_code !== 'string' || typeof uri !== 'string')
    throw new Error('resposta de autorização de dispositivo fora do formato');
  if (problemaNoEndpoint(uri.split('?')[0] ?? '')) throw new Error('link de login do provedor não é https');
  o.mostrar({ verificationUri: uri, userCode: d.user_code });
  let intervalo = Math.min(Math.max(Number(d.interval ?? 5), 1), 60) * 1000;
  const fim = Date.now() + Math.min(Number(d.expires_in ?? 600), 1800) * 1000;
  while (Date.now() < fim) {
    await esperar(intervalo);
    const t = await buscarJson(
      buscar,
      p.token_endpoint,
      form({
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: d.device_code,
        client_id: o.clientId,
      }),
    );
    if (t.error === 'authorization_pending') continue;
    if (t.error === 'slow_down') {
      intervalo += 5000;
      continue;
    }
    if (typeof t.error === 'string') throw new Error(`login recusado pelo provedor: ${t.error.slice(0, 80)}`);
    if (typeof t.id_token !== 'string') throw new Error('o provedor não devolveu id_token (escopo "openid")');
    const identidade = conferirIdToken(t.id_token, await lerJwks(p, buscar), {
      issuer: p.issuer,
      audience: o.clientId,
      agora: (o.agora ?? (() => new Date()))(),
    });
    return { idToken: t.id_token, identidade };
  }
  throw new Error('o tempo do login acabou; rode "ez-ai login" de novo');
}

// ---------------------------------------------------------------- guarda do token na pasta do usuário

export interface TokenGuardado {
  readonly issuer: string;
  readonly clientId: string;
  readonly idToken: string;
  readonly identidade: IdentidadeOidc;
}

export function pastaDosTokens(env: NodeJS.ProcessEnv = process.env): string {
  return env.EZ_AI_HOME ?? join(homedir(), '.ez-ai');
}

const arquivoDoToken = (pasta: string, issuer: string, clientId: string): string =>
  join(pasta, `oidc-${createHash('sha256').update(`${issuer}\n${clientId}`).digest('hex').slice(0, 16)}.json`);

export async function guardarToken(t: TokenGuardado, pasta = pastaDosTokens()): Promise<string> {
  await mkdir(pasta, { recursive: true, mode: 0o700 });
  const caminho = arquivoDoToken(pasta, t.issuer, t.clientId);
  await rm(caminho, { force: true });
  // "wx" + 0600: cria só se não existe e só o dono lê.
  const h = await open(caminho, 'wx', 0o600);
  try {
    await h.writeFile(`${JSON.stringify(t)}\n`);
  } finally {
    await h.close();
  }
  return caminho;
}

export async function lerToken(
  issuer: string,
  clientId: string,
  pasta = pastaDosTokens(),
): Promise<TokenGuardado | undefined> {
  try {
    const v = JSON.parse(await readFile(arquivoDoToken(pasta, issuer, clientId), 'utf8')) as TokenGuardado;
    return typeof v.idToken === 'string' && v.issuer === issuer && v.clientId === clientId ? v : undefined;
  } catch {
    return undefined;
  }
}

export async function apagarToken(issuer: string, clientId: string, pasta = pastaDosTokens()): Promise<void> {
  await rm(arquivoDoToken(pasta, issuer, clientId), { force: true });
}
