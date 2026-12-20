// Comando `workspace` (ADR-0047): trabalho que cruza vários repositórios (ex.: api e mobile). O arquivo
// `ez-ai-workspace.json` lista os repositórios; cada um segue com o próprio `.harness/`, config, lockfile e log.
// Nada aqui altera outro repositório, exceto `workspace evidence`, que grava a pasta de evidência de cada um (nunca por cima).
import { lerAuditoria } from '../auditoria/registro.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import {
  CAMINHO_DO_WORKSPACE,
  problemaNoCaminho,
  type RepositorioDoWorkspace,
  serializarWorkspace,
  validarWorkspace,
  type Workspace,
} from '../workspace/workspace.js';
import {
  CAMINHO_DA_CONFIGURACAO,
  type Carregado,
  type Contexto,
  carregarLockfile,
  formatarErros,
  lerSeExiste,
  passoAPasso,
  type ResultadoDoComando,
} from './base.js';
import { gerarEvidencia, type OpcoesDeEvidencia } from './evidencia.js';
import { validar } from './leitura.js';

/** Cria o contexto de outro repositório a partir do caminho relativo ao workspace (a CLI resolve o caminho real). */
export type ContextoDe = (caminhoRelativo: string) => Promise<Contexto>;

const erro = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });
const t = escaparInvisiveis;

async function carregar(ctx: Contexto): Promise<Carregado<Workspace>> {
  const texto = await lerSeExiste(ctx.arquivos, CAMINHO_DO_WORKSPACE);
  if (texto === undefined) {
    return {
      ok: false,
      erros: [
        `${CAMINHO_DO_WORKSPACE} não existe.\n${passoAPasso(ctx.arquivos.raiz, ['ez-ai workspace init <nome>', 'ez-ai workspace add <repo> <caminho-relativo>'], 'o arquivo é criado e lista os repositórios do escopo')}`,
      ],
    };
  }
  const r = validarWorkspace(texto);
  return r.ok ? r : { ok: false, erros: formatarErros(CAMINHO_DO_WORKSPACE, r.erros) };
}

export async function iniciarWorkspace(ctx: Contexto, nome: string, dryRun: boolean): Promise<ResultadoDoComando> {
  const novo: Workspace = { workspaceVersion: 0, name: nome, repositories: [] };
  const valido = validarWorkspace(serializarWorkspace(novo));
  if (!valido.ok) return erro(...formatarErros('workspace', valido.erros));
  if (dryRun)
    return { code: 0, output: [`dry-run: criaria ${CAMINHO_DO_WORKSPACE} com o workspace "${t(nome)}".`], erros: [] };
  if (!(await ctx.arquivos.criarExclusivo(CAMINHO_DO_WORKSPACE, serializarWorkspace(novo)))) {
    return erro(`${CAMINHO_DO_WORKSPACE} já existe; use "ez-ai workspace add" para incluir repositórios.`);
  }
  return {
    code: 0,
    output: [
      `Workspace "${t(nome)}" criado em ${CAMINHO_DO_WORKSPACE}. Inclua os repositórios com "ez-ai workspace add".`,
    ],
    erros: [],
  };
}

export interface OpcoesDeInclusao {
  readonly name: string;
  readonly path: string;
  readonly role?: string;
  readonly description?: string;
  readonly dryRun: boolean;
}

export async function incluirNoWorkspace(ctx: Contexto, o: OpcoesDeInclusao): Promise<ResultadoDoComando> {
  const ws = await carregar(ctx);
  if (!ws.ok) return erro(...ws.erros);
  const problema = problemaNoCaminho(o.path);
  if (problema) return erro(`caminho recusado: ${problema}`);
  const repo: RepositorioDoWorkspace = {
    name: o.name,
    path: o.path,
    ...(o.role ? { role: o.role } : {}),
    ...(o.description ? { description: o.description } : {}),
  };
  const novo: Workspace = { ...ws.valor, repositories: [...ws.valor.repositories, repo] };
  const texto = serializarWorkspace(novo);
  const valido = validarWorkspace(texto);
  if (!valido.ok) return erro(...formatarErros(CAMINHO_DO_WORKSPACE, valido.erros));
  if (o.dryRun) return { code: 0, output: [`dry-run: incluiria "${t(o.name)}" (${t(o.path)}).`], erros: [] };
  await ctx.arquivos.gravar(CAMINHO_DO_WORKSPACE, texto);
  return {
    code: 0,
    output: [`Repositório "${t(o.name)}" incluído (${valido.valor.repositories.length} no workspace).`],
    erros: [],
  };
}

interface Estado {
  readonly repo: RepositorioDoWorkspace;
  readonly situacao: 'ok' | 'sem-ez-ai' | 'inacessivel';
  readonly ctx?: Contexto;
}

async function abrir(ws: Workspace, contextoDe: ContextoDe): Promise<Estado[]> {
  const estados: Estado[] = [];
  for (const repo of ws.repositories) {
    try {
      const c = await contextoDe(repo.path);
      const iniciado = (await lerSeExiste(c.arquivos, CAMINHO_DA_CONFIGURACAO)) !== undefined;
      estados.push({ repo, situacao: iniciado ? 'ok' : 'sem-ez-ai', ctx: c });
    } catch {
      estados.push({ repo, situacao: 'inacessivel' });
    }
  }
  return estados;
}

const rotulo = (e: Estado): string =>
  e.situacao === 'ok' ? '' : e.situacao === 'sem-ez-ai' ? ' [sem ez-ai: rode "ez-ai init" lá]' : ' [pasta inacessível]';

export async function listarWorkspace(ctx: Contexto, contextoDe: ContextoDe): Promise<ResultadoDoComando> {
  const ws = await carregar(ctx);
  if (!ws.ok) return erro(...ws.erros);
  const estados = await abrir(ws.valor, contextoDe);
  return {
    code: 0,
    output: [
      `Workspace "${t(ws.valor.name)}": ${estados.length} repositório(s)`,
      ...estados.map(
        (e) => `  ${t(e.repo.name)}  ${t(e.repo.path)}${e.repo.role ? `  (${t(e.repo.role)})` : ''}${rotulo(e)}`,
      ),
    ],
    erros: [],
  };
}

export async function statusDoWorkspace(ctx: Contexto, contextoDe: ContextoDe): Promise<ResultadoDoComando> {
  const ws = await carregar(ctx);
  if (!ws.ok) return erro(...ws.erros);
  const saida: string[] = [`Workspace "${t(ws.valor.name)}"`];
  let problemas = 0;
  for (const e of await abrir(ws.valor, contextoDe)) {
    if (!e.ctx || e.situacao !== 'ok') {
      saida.push(`  ${t(e.repo.name)}: ${e.situacao}${rotulo(e)}`);
      problemas++;
      continue;
    }
    const lock = await carregarLockfile(e.ctx.arquivos);
    const log = await lerAuditoria(e.ctx.arquivos);
    const pacotes = lock.ok ? `${lock.valor.packages.length} pacote(s)` : 'lockfile inválido';
    const auditoria = log.ok
      ? `log ${log.eventos.length} evento(s), corrente íntegra`
      : 'log QUEBRADO (rode "ez-ai audit repair" lá)';
    if (!lock.ok || !log.ok) problemas++;
    saida.push(`  ${t(e.repo.name)}: ${pacotes}; ${auditoria}`);
  }
  return { code: problemas === 0 ? 0 : 1, output: saida, erros: [] };
}

export async function validarWorkspaceInteiro(ctx: Contexto, contextoDe: ContextoDe): Promise<ResultadoDoComando> {
  const ws = await carregar(ctx);
  if (!ws.ok) return erro(...ws.erros);
  const saida: string[] = [];
  const erros: string[] = [];
  let falhou = false;
  for (const e of await abrir(ws.valor, contextoDe)) {
    if (!e.ctx || e.situacao !== 'ok') {
      falhou = true;
      erros.push(`${t(e.repo.name)}: ${e.situacao}${rotulo(e)}`);
      continue;
    }
    const r = await validar(e.ctx, {});
    if (r.code !== 0) falhou = true;
    saida.push(`== ${t(e.repo.name)} ==`, ...r.output);
    erros.push(...r.erros.map((l) => `${t(e.repo.name)}: ${l}`));
  }
  return { code: falhou ? 1 : 0, output: saida, erros };
}

/** Texto em Markdown para o agente saber quais repositórios o escopo toca (cole no contexto ou leia pelo MCP). */
export async function contextoDoWorkspace(ctx: Contexto, contextoDe: ContextoDe): Promise<ResultadoDoComando> {
  const ws = await carregar(ctx);
  if (!ws.ok) return erro(...ws.erros);
  const linhas = [
    `# Workspace ${t(ws.valor.name)}`,
    '',
    'Este trabalho pode tocar mais de um repositório. Cada um tem o próprio `.harness/` (policy, lockfile e auditoria); respeite a policy do repositório em que for editar e registre o trabalho lá.',
    '',
  ];
  for (const e of await abrir(ws.valor, contextoDe)) {
    linhas.push(
      `## ${t(e.repo.name)}${e.repo.role ? ` (${t(e.repo.role)})` : ''}`,
      `- Pasta: \`${t(e.repo.path)}\` (relativa ao workspace)`,
    );
    if (e.repo.description) linhas.push(`- Função: ${t(e.repo.description)}`);
    if (e.ctx && e.situacao === 'ok') {
      const lock = await carregarLockfile(e.ctx.arquivos);
      if (lock.ok)
        linhas.push(
          `- Pacotes do ez-ai: ${lock.valor.packages.map((p) => `${t(p.name)}@${t(p.version)}`).join(', ') || 'nenhum'}`,
        );
      const ficha = await lerSeExiste(e.ctx.arquivos, '.harness/project-profile.json');
      linhas.push(
        `- Ficha do projeto (.harness/project-profile.json): ${ficha === undefined ? 'ausente (rode "ez-ai profile" lá)' : 'presente'}`,
      );
    } else linhas.push(`- Situação:${rotulo(e).replace(/^ /, ' ')}`);
    linhas.push('');
  }
  return { code: 0, output: linhas, erros: [] };
}

export async function evidenciaDoWorkspace(
  ctx: Contexto,
  contextoDe: ContextoDe,
  opcoes: Pick<OpcoesDeEvidencia, 'from' | 'to' | 'dryRun'>,
): Promise<ResultadoDoComando> {
  const ws = await carregar(ctx);
  if (!ws.ok) return erro(...ws.erros);
  const saida: string[] = [];
  const erros: string[] = [];
  let falhou = false;
  for (const e of await abrir(ws.valor, contextoDe)) {
    if (!e.ctx || e.situacao !== 'ok') {
      falhou = true;
      erros.push(`${t(e.repo.name)}: ${e.situacao}${rotulo(e)}`);
      continue;
    }
    const r = await gerarEvidencia(e.ctx, opcoes);
    if (r.code !== 0) falhou = true;
    saida.push(`== ${t(e.repo.name)} ==`, ...r.output);
    erros.push(...r.erros.map((l) => `${t(e.repo.name)}: ${l}`));
  }
  return { code: falhou ? 1 : 0, output: saida, erros };
}
