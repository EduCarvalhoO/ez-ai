// Origens de pacote (D2, D3, D4 da ficha de configuração; ADR-0018): repositório do GitHub exato ou pasta local
// dentro do projeto. Comuns à configuração e ao lockfile.
import { compararTags } from '../resolucao/semver.js';
import { HOST_DO_ESPELHO_OFICIAL } from './hosts.js';
import { problemaNoCaminho } from '../manifesto/caminhos.js';
import { partesDoRepositorio } from '../manifesto/manifesto.js';
import { CARACTERES_DE_CAMINHO, LIMITES } from '../manifesto/schema.js';

export type Origem =
  | {
      readonly type: 'github';
      /** Forma canônica: repositório em minúsculas, para comparar por igualdade. */
      readonly url: string;
      readonly login: string;
    }
  | { readonly type: 'local'; readonly caminho: string };

/**
 * Origens oficiais (ADR-0052, decisão do Eduardo em 2026-12-20): sempre permitidas, sem editar `allowedSources`.
 * O catálogo oficial não entra: a origem dele vale pela configuração `catalog`, não como pacote.
 * Estar aqui não basta para a confiança `official`: a assinatura do workflow de release ainda é conferida (ADR-0035).
 */
export const ORIGENS_OFICIAIS: readonly string[] = [
  'https://github.com/educarvalhoo/workflow-feature',
  'https://github.com/educarvalhoo/policy-owasp-agentic',
  'https://github.com/educarvalhoo/policy-iso27001',
  'https://github.com/educarvalhoo/policy-soc2',
  // Regras de norma pagas: os repositórios são privados e a cópia vem do servidor de licenças (ADR-0061). Estar aqui
  // exige também o host em `trustedHosts` (o `setup` o declara) e a assinatura conferida contra o repositório original.
  `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-owasp-agentic`,
  `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-iso27001`,
  `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-soc2`,
  // LGPD e Banco Central (ADR-0072) só existem no espelho: nunca tiveram repositório público.
  `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-lgpd`,
  `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-bacen`,
];

/**
 * Versão mínima de cada origem oficial (ADR-0059): o workflow-feature até a 0.11.0 chama o comando antigo `ez-ai` nos
 * hooks e nas instruções; com o `ezproof` instalado o hook de pedido travaria tudo. Tags abaixo disto são ignoradas.
 */
export const VERSAO_MINIMA_DOS_OFICIAIS: Readonly<Record<string, string>> = {
  'https://github.com/educarvalhoo/workflow-feature': '0.12.0',
};

/** Versão mínima exigida da origem (vazia se não houver). */
export function versaoMinimaDe(url: string): string | undefined {
  return VERSAO_MINIMA_DOS_OFICIAIS[canonizarRepositorio(url)];
}

/** Tira as tags abaixo da versão mínima da origem oficial; as demais origens passam inteiras. */
export function tagsPermitidas(url: string, tags: readonly string[]): readonly string[] {
  const minima = versaoMinimaDe(url);
  if (minima === undefined) return tags;
  return tags.filter((t) => {
    const r = compararTags(t, `v${minima}`);
    return r === undefined || r >= 0;
  });
}

const PREFIXO_LOCAL = 'local:';

/** URL do GitHub na forma canônica (o GitHub não diferencia caixa no nome do repositório). */
export function canonizarRepositorio(url: string): string {
  return url.toLowerCase();
}

/** Converte o texto de `origem` (já aceito pelo schema) e devolve o motivo da recusa, se houver. */
export function lerOrigem(texto: string): { source: Origem; problema?: string } {
  if (texto.startsWith(PREFIXO_LOCAL)) {
    const caminho = texto.slice(PREFIXO_LOCAL.length);
    return { source: { type: 'local', caminho }, ...comProblema(problemaNaPastaLocal(caminho)) };
  }
  const { login, problema } = partesDoRepositorio(texto);
  return { source: { type: 'github', url: canonizarRepositorio(texto), login }, ...comProblema(problema) };
}

function comProblema(problema: string | undefined): { problema?: string } {
  return problema ? { problema } : {};
}

/**
 * Pasta local de pacote: relativa, dentro do projeto e fora de pastas ocultas (`.git`, `.harness`, `.claude`, `.ssh`,
 * em qualquer caixa) e de `node_modules`, para não copiar segredo nem a pasta de outro pacote.
 */
export function problemaNaPastaLocal(caminho: string): string | undefined {
  if (caminho.length > LIMITES.caminho) return `caminho com mais de ${LIMITES.caminho} caracteres`;
  if (!new RegExp(CARACTERES_DE_CAMINHO).test(caminho)) return 'use só letras ASCII, dígitos, ".", "_", "-" e "/"';
  const noCaminho = problemaNoCaminho(caminho, false);
  if (noCaminho) return `${noCaminho} (a pasta do pacote local fica dentro do projeto, por exemplo pacotes/meu-pacote)`;
  const proibido = caminho.split('/').find((s) => s.startsWith('.') || s.toLowerCase() === 'node_modules');
  if (proibido) return `"${proibido}" é pasta oculta ou de dependências; mova o pacote local para uma pasta comum`;
  return undefined;
}

/** `a` é igual a `b` ou está dentro dela, sem diferenciar caixa. */
export function pastaDentroDe(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x === y || x.startsWith(`${y}/`);
}
