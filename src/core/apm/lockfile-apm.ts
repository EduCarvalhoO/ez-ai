// Leitor somente leitura do lockfile do Microsoft APM (`apm.lock.yaml`, spec: microsoft.github.io/apm/reference/lockfile-spec).
// O arquivo vem de fora do ezproof e é entrada não confiável: tamanho limitado, sem alias YAML, sem tags customizadas,
// chave duplicada recusada, e só os campos conhecidos são copiados para um objeto novo. Nada é executado nem baixado.
import { parse } from 'yaml';
import type { ErroDeContrato, Resultado } from '../contratos/resultado.js';
import { procurarInvisiveis } from '../manifesto/manifesto.js';

export const CAMINHO_DO_LOCKFILE_APM = 'apm.lock.yaml';

export const LIMITES_DO_APM = {
  /** Tamanho do arquivo em bytes UTF-8. */
  bytes: 2 * 1024 * 1024,
  dependencias: 2000,
  /** Tamanho máximo de qualquer texto copiado. */
  texto: 500,
} as const;

export interface DependenciaApm {
  /** Identidade do pacote (`repo_url`). */
  readonly repoUrl: string;
  readonly version?: string;
  readonly commit?: string;
  readonly tag?: string;
  readonly contentHash?: string;
  readonly packageType?: string;
  /** 0 = projeto, 1 = direta, acima = transitiva. */
  readonly depth?: number;
  readonly source?: string;
  readonly isInsecure?: boolean;
  readonly license?: string;
}

export interface LockfileApm {
  readonly lockfileVersion: string;
  readonly apmVersion?: string;
  readonly dependencies: readonly DependenciaApm[];
  readonly mcpServers: readonly string[];
}

type Json = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

function texto(v: unknown): string | undefined {
  return typeof v === 'string' && v.length > 0 && v.length <= LIMITES_DO_APM.texto ? v : undefined;
}

/** Uma entrada sem `repo_url` é recusada; campo com tipo errado é ignorado (o ezproof só registra o que entende). */
function dependencia(e: unknown, i: number, erros: ErroDeContrato[]): DependenciaApm | undefined {
  if (!ehObjeto(e)) {
    erros.push({ caminho: `/dependencies/${i}`, rule: 'apm-entrada', mensagem: 'cada dependência é um objeto' });
    return undefined;
  }
  // Usuário e senha dentro da URL (https://user:token@host) não entram no relatório: o auditor não recebe o segredo.
  const bruto = texto(e.repo_url);
  const repoUrl = bruto?.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, '$1');
  if (repoUrl === undefined) {
    erros.push({ caminho: `/dependencies/${i}/repo_url`, rule: 'apm-sem-repo', mensagem: '"repo_url" é obrigatório' });
    return undefined;
  }
  const campo = (chave: string, valor: unknown): Record<string, string> => {
    const t = texto(valor);
    return t === undefined ? {} : { [chave]: t };
  };
  return {
    repoUrl,
    ...campo('version', e.version),
    ...campo('commit', e.resolved_commit),
    ...campo('tag', e.resolved_tag),
    ...campo('contentHash', e.content_hash),
    ...campo('packageType', e.package_type),
    ...campo('source', e.source),
    ...campo('license', e.declared_license),
    ...(typeof e.depth === 'number' && Number.isInteger(e.depth) && e.depth >= 0 ? { depth: e.depth } : {}),
    ...(e.is_insecure === true ? { isInsecure: true } : {}),
  };
}

/** Lê o texto do `apm.lock.yaml`. Devolve só os campos que o relatório de evidência usa. */
export function lerLockfileApm(conteudo: string): Resultado<LockfileApm> {
  if (Buffer.byteLength(conteudo, 'utf8') > LIMITES_DO_APM.bytes) {
    return {
      ok: false,
      erros: [{ caminho: '', rule: 'apm-tamanho', mensagem: `passa de ${LIMITES_DO_APM.bytes} bytes` }],
    };
  }
  let dado: unknown;
  try {
    // maxAliasCount 0 recusa alias (ataque de expansão); schema "core" não cria datas nem tags próprias.
    dado = parse(conteudo, { maxAliasCount: 0, schema: 'core', uniqueKeys: true, strict: true });
  } catch (erro: unknown) {
    const msg = erro instanceof Error ? (erro.message.split('\n')[0] ?? 'erro de YAML') : 'erro de YAML';
    return { ok: false, erros: [{ caminho: '', rule: 'apm-yaml', mensagem: `YAML inválido: ${msg}` }] };
  }
  if (!ehObjeto(dado)) {
    return { ok: false, erros: [{ caminho: '', rule: 'apm-raiz', mensagem: 'a raiz do lockfile é um objeto' }] };
  }
  const erros: ErroDeContrato[] = [];
  procurarInvisiveis(dado, '', erros);
  const versao = texto(dado.lockfile_version);
  if (versao === undefined) {
    erros.push({
      caminho: '/lockfile_version',
      rule: 'apm-versao',
      mensagem: '"lockfile_version" é obrigatório (texto)',
    });
  }
  const lista = dado.dependencies;
  if (!Array.isArray(lista)) {
    erros.push({ caminho: '/dependencies', rule: 'apm-dependencias', mensagem: '"dependencies" é uma lista' });
  } else if (lista.length > LIMITES_DO_APM.dependencias) {
    erros.push({
      caminho: '/dependencies',
      rule: 'apm-limite',
      mensagem: `mais de ${LIMITES_DO_APM.dependencias} dependências`,
    });
  }
  if (erros.length > 0 || versao === undefined || !Array.isArray(lista)) return { ok: false, erros };
  const dependencias = lista
    .map((e, i) => dependencia(e, i, erros))
    .filter((d): d is DependenciaApm => d !== undefined);
  if (erros.length > 0) return { ok: false, erros };
  const servidores = Array.isArray(dado.mcp_servers)
    ? dado.mcp_servers
        .slice(0, LIMITES_DO_APM.dependencias)
        .map(texto)
        .filter((s): s is string => s !== undefined)
    : [];
  const apmVersion = texto(dado.apm_version);
  return {
    ok: true,
    valor: {
      lockfileVersion: versao,
      ...(apmVersion ? { apmVersion } : {}),
      dependencies: dependencias,
      mcpServers: servidores,
    },
  };
}
