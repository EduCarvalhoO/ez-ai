// Workspace de vários repositórios (ADR-0047): `ezproof-workspace.json` lista os repositórios de um escopo que cruza
// projetos (ex.: api e mobile). Cada repositório continua com o próprio `.harness/`; o workspace só os agrupa.
// O arquivo é entrada não confiável (pode vir de um clone): caminhos só relativos, campos conhecidos, tamanhos limitados.
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import type { ErroDeContrato, Resultado } from '../contratos/resultado.js';
import { procurarInvisiveis } from '../manifesto/manifesto.js';

export const CAMINHO_DO_WORKSPACE = 'ezproof-workspace.json';

export const LIMITES_DO_WORKSPACE = {
  bytes: 64 * 1024,
  repositorios: 50,
  caminho: 200,
  texto: 200,
} as const;

export interface RepositorioDoWorkspace {
  readonly name: string;
  /** Relativo à pasta do workspace (`../api`, `mobile`). */
  readonly path: string;
  readonly role?: string;
  readonly description?: string;
}

export interface Workspace {
  readonly workspaceVersion: 0;
  readonly name: string;
  readonly repositories: readonly RepositorioDoWorkspace[];
}

const NOME = /^[a-z0-9][a-z0-9-]{0,39}$/;
type Json = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Recusa caminho absoluto, de unidade do Windows, UNC, com barra invertida, ou vazio. `..` é permitido: repositórios irmãos. */
export function problemaNoCaminho(p: string): string | undefined {
  if (p === '' || p.length > LIMITES_DO_WORKSPACE.caminho)
    return `caminho vazio ou maior que ${LIMITES_DO_WORKSPACE.caminho}`;
  if (p.startsWith('/') || p.startsWith('~') || /^[A-Za-z]:/.test(p) || p.includes('\\')) {
    return 'use caminho relativo com "/" (ex.: ../api); absoluto, "~" e "\\" não valem';
  }
  if ([...p].some((c) => c.charCodeAt(0) < 32)) return 'caractere de controle no caminho';
  // `..` só vale uma vez, no começo (repositório irmão): um clone malicioso não aponta para qualquer pasta do disco.
  const partes = p.split('/');
  if (partes.slice(1).includes('..') || partes.filter((s) => s === '..').length > 1) {
    return '".." só vale uma vez, no começo (repositório irmão, ex.: ../api)';
  }
  if (p === '.' || p === './') return 'o repositório não pode ser a própria pasta do workspace';
  return undefined;
}

function repositorio(e: unknown, i: number, erros: ErroDeContrato[]): RepositorioDoWorkspace | undefined {
  const falha = (campo: string, rule: string, mensagem: string): undefined => {
    erros.push({ caminho: `/repositories/${i}${campo}`, rule, mensagem });
    return undefined;
  };
  if (!ehObjeto(e)) return falha('', 'ws-entrada', 'cada repositório é um objeto');
  for (const k of Object.keys(e)) {
    if (!['name', 'path', 'role', 'description'].includes(k))
      return falha(`/${k}`, 'ws-campo', `campo desconhecido "${k}"`);
  }
  if (typeof e.name !== 'string' || !NOME.test(e.name))
    return falha('/name', 'ws-nome', 'nome: a-z, 0-9 e "-", até 40');
  if (typeof e.path !== 'string') return falha('/path', 'ws-caminho', '"path" é obrigatório (texto)');
  const problema = problemaNoCaminho(e.path);
  if (problema) return falha('/path', 'ws-caminho', problema);
  for (const k of ['role', 'description'] as const) {
    const v = e[k];
    if (v !== undefined && (typeof v !== 'string' || v.length === 0 || v.length > LIMITES_DO_WORKSPACE.texto)) {
      return falha(`/${k}`, 'ws-texto', `"${k}" é texto de 1 a ${LIMITES_DO_WORKSPACE.texto} caracteres`);
    }
  }
  return {
    name: e.name,
    path: e.path,
    ...(typeof e.role === 'string' ? { role: e.role } : {}),
    ...(typeof e.description === 'string' ? { description: e.description } : {}),
  };
}

export function validarWorkspace(texto: string): Resultado<Workspace> {
  const lido = lerJsonSeguro(texto, { bytes: LIMITES_DO_WORKSPACE.bytes, profundidade: 6 });
  if (!lido.ok) return lido;
  const d = lido.valor;
  const erros: ErroDeContrato[] = [];
  procurarInvisiveis(d, '', erros);
  if (!ehObjeto(d)) return { ok: false, erros: [{ caminho: '', rule: 'ws-raiz', mensagem: 'a raiz é um objeto' }] };
  if (d.workspaceVersion !== 0) {
    erros.push({ caminho: '/workspaceVersion', rule: 'ws-versao', mensagem: '"workspaceVersion" deve ser 0' });
  }
  if (typeof d.name !== 'string' || !NOME.test(d.name)) {
    erros.push({ caminho: '/name', rule: 'ws-nome', mensagem: 'nome do workspace: a-z, 0-9 e "-", até 40' });
  }
  for (const k of Object.keys(d)) {
    if (!['workspaceVersion', 'name', 'repositories'].includes(k)) {
      erros.push({ caminho: `/${k}`, rule: 'ws-campo', mensagem: `campo desconhecido "${k}"` });
    }
  }
  const lista = d.repositories;
  if (!Array.isArray(lista) || lista.length > LIMITES_DO_WORKSPACE.repositorios) {
    erros.push({
      caminho: '/repositories',
      rule: 'ws-lista',
      mensagem: `"repositories" é uma lista de até ${LIMITES_DO_WORKSPACE.repositorios}`,
    });
  }
  if (erros.length > 0 || !Array.isArray(lista) || typeof d.name !== 'string') return { ok: false, erros };
  const repos = lista
    .map((e, i) => repositorio(e, i, erros))
    .filter((r): r is RepositorioDoWorkspace => r !== undefined);
  const nomes = new Set<string>();
  const caminhos = new Set<string>();
  for (const [i, r] of repos.entries()) {
    const caminho = r.path.replace(/\/+$/, '');
    if (nomes.has(r.name))
      erros.push({ caminho: `/repositories/${i}/name`, rule: 'ws-duplicado', mensagem: `nome repetido "${r.name}"` });
    if (caminhos.has(caminho))
      erros.push({ caminho: `/repositories/${i}/path`, rule: 'ws-duplicado', mensagem: 'caminho repetido' });
    nomes.add(r.name);
    caminhos.add(caminho);
  }
  if (erros.length > 0) return { ok: false, erros };
  return { ok: true, valor: { workspaceVersion: 0, name: d.name, repositories: repos } };
}

export const serializarWorkspace = (w: Workspace): string => `${JSON.stringify(w, null, 2)}\n`;
