// Hosts confiáveis (ADR-0050, D2 da análise de 2026-11-10): além do github.com, a empresa declara na configuração o
// GitHub Enterprise Server dela (`ghes`) ou um espelho Git interno via HTTPS (`mirror`). Qualquer outro host continua
// recusado. Núcleo puro: só texto, nenhuma rede.
import { PADRAO_HOST_DO_MANIFESTO } from '../manifesto/schema.js';

/** O GitHub público. Sempre confiável, sem declarar. */
export const HOST_PUBLICO = 'github.com';
/** Emissor OIDC do GitHub Actions público. */
export const EMISSOR_DO_GITHUB = 'https://token.actions.githubusercontent.com';

/**
 * Nome de host DNS em minúsculas, com pelo menos um ponto, sem porta, usuário ou IP literal de propósito (IP não passa
 * porque o último rótulo precisa começar por letra). Expressão linear: rótulos separados por ponto literal.
 */
export const PADRAO_HOST = PADRAO_HOST_DO_MANIFESTO;

/**
 * Espelho oficial das regras de norma pagas (ADR-0061): o servidor de licenças serve, por Git, a cópia dos repositórios
 * privados de regras de norma (`policy-iso27001`, `policy-soc2`, `policy-lgpd`, `policy-bacen` e `policy-owasp-agentic`). A licença vale como senha; manifesto e assinatura continuam os do
 * repositório original no github.com (o espelho só entrega os bytes, ADR-0050 D2).
 */
export const HOST_DO_ESPELHO_OFICIAL = 'licencas.ezproof.com.br';

export const TIPOS_DE_HOST = ['ghes', 'mirror'] as const;
export type TipoDeHost = (typeof TIPOS_DE_HOST)[number];

export interface HostConfiavel {
  readonly host: string;
  /** `ghes`: GitHub Enterprise Server (assinatura por workflow do próprio GHES). `mirror`: cópia de outro host. */
  readonly kind: TipoDeHost;
  /** Só em `mirror`: host do repositório original. O pacote espelhado é conferido contra o original. */
  readonly mirrorOf?: string;
}

/** Declaração do espelho oficial em `trustedHosts` (o `setup` a escreve quando instala regras pagas). */
export const ESPELHO_OFICIAL: HostConfiavel = {
  host: HOST_DO_ESPELHO_OFICIAL,
  kind: 'mirror',
  mirrorOf: HOST_PUBLICO,
};

const URL_DE_REPOSITORIO = new RegExp(`^https://(${PADRAO_HOST})/([A-Za-z0-9-]+)/([A-Za-z0-9._-]+)$`);

/** Separa host, dono e repositório de `https://<host>/<dono>/<repo>`; `undefined` se a forma não confere. */
export function partesDaUrl(url: string): { host: string; owner: string; repo: string } | undefined {
  const m = URL_DE_REPOSITORIO.exec(url);
  if (!m) return undefined;
  return { host: m[1] ?? '', owner: m[2] ?? '', repo: m[3] ?? '' };
}

/** O host é o github.com ou um dos declarados. */
export function hostConfiavel(host: string, hosts: readonly HostConfiavel[]): boolean {
  return host === HOST_PUBLICO || hosts.some((h) => h.host === host);
}

/**
 * Repositório "de verdade" de uma origem: o próprio, ou o original quando a origem é um espelho. É contra ele que o
 * manifesto (`repository`) e a assinatura são conferidos: o espelho nunca vira dono nem assinante.
 */
export function repositorioOriginal(url: string, hosts: readonly HostConfiavel[]): string {
  const p = partesDaUrl(url);
  if (!p) return url;
  const h = hosts.find((x) => x.host === p.host);
  if (h?.kind !== 'mirror' || h.mirrorOf === undefined) return url;
  return `https://${h.mirrorOf}/${p.owner}/${p.repo}`;
}

/** Emissor OIDC esperado para workflows de um host: o do GitHub público ou o do GHES (`https://<host>/_services/token`). */
export function emissorDoHost(host: string): string {
  return host === HOST_PUBLICO ? EMISSOR_DO_GITHUB : `https://${host}/_services/token`;
}

/** Problemas de coerência da lista de hosts (validação semântica da configuração). */
export function problemasNosHosts(hosts: readonly HostConfiavel[]): { indice: number; mensagem: string }[] {
  const problemas: { indice: number; mensagem: string }[] = [];
  const vistos = new Set<string>();
  hosts.forEach((h, i) => {
    if (h.host === HOST_PUBLICO) problemas.push({ indice: i, mensagem: 'o github.com já é confiável; não declare' });
    if (vistos.has(h.host)) problemas.push({ indice: i, mensagem: `host "${h.host}" repetido` });
    vistos.add(h.host);
    if (h.kind === 'mirror') {
      if (h.mirrorOf === undefined) problemas.push({ indice: i, mensagem: 'espelho precisa de "mirrorOf"' });
      else if (h.mirrorOf === h.host) problemas.push({ indice: i, mensagem: 'espelho não pode ser cópia de si mesmo' });
      else if (h.mirrorOf !== HOST_PUBLICO && !hosts.some((x) => x.host === h.mirrorOf && x.kind === 'ghes')) {
        problemas.push({ indice: i, mensagem: '"mirrorOf" precisa ser github.com ou um host "ghes" declarado' });
      }
    } else if (h.mirrorOf !== undefined) {
      problemas.push({ indice: i, mensagem: '"mirrorOf" só vale para "kind": "mirror"' });
    }
  });
  return problemas;
}
