// Destino do hub de auditoria no repositório de código (ADR-0051): `.harness/audit-hub.json` diz para onde o
// `audit ship` envia (clone Git, servidor do hub ou bucket S3) e se ele envia sozinho depois do G3. Versionado e
// protegido pelo job de servidor: trocar o destino desviaria a auditoria, então qualquer mudança exige review.
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import type { ErroDeContrato, Resultado } from '../contratos/resultado.js';
import { procurarInvisiveis } from '../manifesto/manifesto.js';
import { problemaNoEndpoint } from '../telemetria/endpoint.js';
import { PADRAO_DO_NOME } from '../auditoria/ancora.js';

export const CAMINHO_DO_DESTINO_DO_HUB = '.harness/audit-hub.json';

export type DestinoDoHub =
  | {
      readonly kind: 'git';
      readonly path: string;
      /** `true`: depois do envio o ez-ai faz commit só da pasta da corrente e `git push` do clone (ADR-0052). */
      readonly push?: boolean;
    }
  | { readonly kind: 'server'; readonly url: string }
  | {
      readonly kind: 's3';
      readonly bucket: string;
      readonly region: string;
      readonly prefix?: string;
      /** Endpoint compatível com S3 (MinIO, Ceph); sem ele, o da AWS na região. */
      readonly endpoint?: string;
    };

export const MODOS_DE_ENVIO = ['off', 'after-gate', 'always'] as const;
export type ModoDeEnvio = (typeof MODOS_DE_ENVIO)[number];

export interface ProvedorOidc {
  readonly issuer: string;
  readonly clientId: string;
}

export interface ConfiguracaoDoDestino {
  readonly auditHubVersion: 0;
  /** Nome deste repositório no hub (`ez-ai hub add <repo>`). */
  readonly repo: string;
  readonly destination: DestinoDoHub;
  /**
   * `after-gate`: depois de um G3 aprovado, o ez-ai envia sozinho (falha no envio só avisa). `always` (ADR-0052): também
   * depois de cada gate, no início e no fim de cada sessão (hooks) e no `audit sync`; o que falhou vai de novo na próxima.
   */
  readonly auto: ModoDeEnvio;
  /** `after-ship` (ADR-0052): depois de um envio que o destino confirmou, arquiva sozinho os meses fechados. */
  readonly archive?: 'off' | 'after-ship';
  /** Login corporativo (ADR-0051): o token vai ao servidor do hub, que o confere. */
  readonly oidc?: ProvedorOidc;
}

type Json = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const REGIAO = /^[a-z0-9-]{2,32}$/;
const PREFIXO = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/;
const CLIENTE = /^[A-Za-z0-9._:@/-]{1,200}$/;

/** URL https sem credencial, query nem fragmento (http só em loopback). */
export function problemaNaUrl(url: string): string | undefined {
  return problemaNoEndpoint(url);
}

export function validarDestino(texto: string): Resultado<ConfiguracaoDoDestino> {
  const lido = lerJsonSeguro(texto, { bytes: 16 * 1024, profundidade: 4 });
  if (!lido.ok) return lido;
  const d = lido.valor;
  const erros: ErroDeContrato[] = [];
  procurarInvisiveis(d, '', erros);
  const falha = (caminho: string, mensagem: string): void => {
    erros.push({ caminho, rule: 'audit-hub', mensagem });
  };
  const fechado = (o: Json, caminho: string, campos: readonly string[]): void => {
    for (const k of Object.keys(o)) if (!campos.includes(k)) falha(`${caminho}/${k}`, 'campo desconhecido');
  };
  if (!ehObjeto(d)) return { ok: false, erros: [{ caminho: '', rule: 'audit-hub', mensagem: 'a raiz é um objeto' }] };
  fechado(d, '', ['auditHubVersion', 'repo', 'destination', 'auto', 'archive', 'oidc']);
  if (d.auditHubVersion !== 0) falha('/auditHubVersion', '"auditHubVersion" deve ser 0');
  if (typeof d.repo !== 'string' || !PADRAO_DO_NOME.test(d.repo))
    falha('/repo', 'nome: a-z, 0-9, ".", "_" e "-", até 64');
  const auto = d.auto ?? 'off';
  if (!(MODOS_DE_ENVIO as readonly unknown[]).includes(auto)) falha('/auto', 'use "off", "after-gate" ou "always"');
  const arquivar = d.archive ?? 'off';
  if (arquivar !== 'off' && arquivar !== 'after-ship') falha('/archive', 'use "off" ou "after-ship"');
  let destino: DestinoDoHub | undefined;
  const x = d.destination;
  if (!ehObjeto(x)) falha('/destination', '"destination" é um objeto com "kind"');
  else if (x.kind === 'git') {
    fechado(x, '/destination', ['kind', 'path', 'push']);
    if (x.push !== undefined && typeof x.push !== 'boolean') falha('/destination/push', '"push" é true ou false');
    if (typeof x.path !== 'string' || x.path.length === 0 || x.path.length > 500 || x.path.includes('\0'))
      falha('/destination/path', 'pasta do clone do hub (até 500 caracteres)');
    else destino = { kind: 'git', path: x.path, ...(x.push === true ? { push: true } : {}) };
  } else if (x.kind === 'server') {
    fechado(x, '/destination', ['kind', 'url']);
    const p = typeof x.url === 'string' ? problemaNaUrl(x.url) : 'falta "url"';
    if (p || typeof x.url !== 'string') falha('/destination/url', p ?? 'URL inválida');
    else destino = { kind: 'server', url: x.url.replace(/\/+$/, '') };
  } else if (x.kind === 's3') {
    fechado(x, '/destination', ['kind', 'bucket', 'region', 'prefix', 'endpoint']);
    const ok =
      typeof x.bucket === 'string' &&
      BUCKET.test(x.bucket) &&
      !x.bucket.includes('..') &&
      typeof x.region === 'string' &&
      REGIAO.test(x.region);
    if (!ok) falha('/destination', '"bucket" (nome S3) e "region" (ex.: sa-east-1) são obrigatórios');
    if (x.prefix !== undefined && (typeof x.prefix !== 'string' || !PREFIXO.test(x.prefix) || x.prefix.includes('..')))
      falha('/destination/prefix', 'prefixo: letras, números, ".", "_", "-" e "/"');
    const pe =
      x.endpoint === undefined ? undefined : typeof x.endpoint === 'string' ? problemaNaUrl(x.endpoint) : 'texto';
    if (pe) falha('/destination/endpoint', pe);
    if (ok && !pe)
      destino = {
        kind: 's3',
        bucket: x.bucket as string,
        region: x.region as string,
        ...(typeof x.prefix === 'string' ? { prefix: x.prefix.replace(/\/+$/, '') } : {}),
        ...(typeof x.endpoint === 'string' ? { endpoint: x.endpoint.replace(/\/+$/, '') } : {}),
      };
  } else falha('/destination/kind', 'use "git", "server" ou "s3"');
  // Com Git, "confirmado" é o push conferido no remoto: sem push automático, o clone local seria a única cópia.
  if (arquivar === 'after-ship' && destino?.kind === 'git' && destino.push !== true)
    falha('/archive', '"after-ship" com destino git exige "push": true (sem push, o clone local seria a única cópia)');
  let oidc: ProvedorOidc | undefined;
  if (d.oidc !== undefined) {
    if (!ehObjeto(d.oidc)) falha('/oidc', '"oidc" é {"issuer", "clientId"}');
    else {
      fechado(d.oidc, '/oidc', ['issuer', 'clientId']);
      const pi = typeof d.oidc.issuer === 'string' ? problemaNaUrl(d.oidc.issuer) : 'falta "issuer"';
      if (pi) falha('/oidc/issuer', pi);
      if (typeof d.oidc.clientId !== 'string' || !CLIENTE.test(d.oidc.clientId)) falha('/oidc/clientId', 'id do app');
      if (!pi && typeof d.oidc.issuer === 'string' && typeof d.oidc.clientId === 'string')
        oidc = { issuer: d.oidc.issuer.replace(/\/+$/, ''), clientId: d.oidc.clientId };
    }
  }
  if (erros.length > 0 || destino === undefined || typeof d.repo !== 'string') return { ok: false, erros };
  return {
    ok: true,
    valor: {
      auditHubVersion: 0,
      repo: d.repo,
      destination: destino,
      auto: auto as ModoDeEnvio,
      ...(arquivar === 'after-ship' ? { archive: 'after-ship' as const } : {}),
      ...(oidc ? { oidc } : {}),
    },
  };
}
