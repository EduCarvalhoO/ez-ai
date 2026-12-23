// Comando `board` (ADR-0064): conecta o EZProof ao board da empresa (Azure DevOps, Jira) e guarda o padrão de
// preenchimento como RASCUNHO de pacote. `connect` é ato de pessoa (agente e CI são recusados) e grava só três coisas:
// `.harness/board.json` (sem segredo), a entrada do servidor MCP oficial em `.mcp.json` e as regras `permissions` em
// `.claude/settings.json` (leitura livre, escrita pergunta, apagar bloqueia). `pattern` pode ser chamado pelo agente,
// mas só grava rascunho; aprovar e publicar o pacote é decisão do Gestor (ADR-0060).
import {
  BOARDS,
  CAMINHO_DA_CONEXAO,
  type Conexao,
  ehBoard,
  FERRAMENTAS_POR_BOARD,
  lerConexao,
  montarConexao,
  PASTA_DO_RASCUNHO,
  perguntasDoPadrao,
  permissoesDoBoard,
  SERVIDOR_POR_BOARD,
  servidorMcpDoBoard,
  skillDoPadrao,
  validarPadrao,
} from '../conectores/boards.js';
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { type Contexto, lerSeExiste, type ResultadoDoComando } from './base.js';

const e = escaparInvisiveis;
const ARQUIVO_MCP = '.mcp.json';
const ARQUIVO_DE_PERMISSOES = '.claude/settings.json';
const LIMITE = { bytes: 512 * 1024, profundidade: 12 };
const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

export const USO_DO_BOARD = [
  'uso: ezproof board connect <azure-devops|jira> --org <organização ou site> [--area <projeto>] [--token-env <VARIÁVEL>]',
  '     ezproof board status',
  '     ezproof board pattern questions | save --from <padrao.json>',
];

type Objeto = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Objeto => typeof v === 'object' && v !== null && !Array.isArray(v);

async function lerObjetoJson(
  ctx: Contexto,
  caminho: string,
): Promise<{ ok: true; valor: Objeto; existia: boolean } | { ok: false; erro: string }> {
  const texto = await lerSeExiste(ctx.arquivos, caminho);
  if (texto === undefined) return { ok: true, valor: {}, existia: false };
  const lido = lerJsonSeguro(texto, LIMITE);
  if (!lido.ok || !ehObjeto(lido.valor)) {
    return {
      ok: false,
      erro: `${caminho} não é um JSON de objeto legível (comentário ou formato inesperado); não vou mexer nele.`,
    };
  }
  return { ok: true, valor: lido.valor, existia: true };
}

const serializar = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;

function mesclarServidor(mcp: Objeto, nome: string, novo: unknown): string | undefined {
  const servidores = mcp.mcpServers === undefined ? {} : mcp.mcpServers;
  if (!ehObjeto(servidores)) return '`mcpServers` do .mcp.json tem formato inesperado.';
  const atual = servidores[nome];
  if (atual !== undefined && JSON.stringify(atual) !== JSON.stringify(novo)) {
    return `o .mcp.json já tem um servidor "${nome}" diferente do oficial; remova-o à mão se quiser trocar.`;
  }
  mcp.mcpServers = { ...servidores, [nome]: novo };
  return undefined;
}

function mesclarPermissoes(
  config: Objeto,
  regras: { allow: readonly string[]; ask: readonly string[]; deny: readonly string[] },
): string | undefined {
  const atual = config.permissions === undefined ? {} : config.permissions;
  if (!ehObjeto(atual)) return '`permissions` do settings.json tem formato inesperado.';
  const saida: Objeto = { ...atual };
  for (const chave of ['allow', 'ask', 'deny'] as const) {
    const lista = atual[chave] === undefined ? [] : atual[chave];
    if (!Array.isArray(lista) || lista.some((x) => typeof x !== 'string')) {
      return `\`permissions.${chave}\` do settings.json tem formato inesperado.`;
    }
    saida[chave] = [...new Set([...(lista as string[]), ...regras[chave]])];
  }
  // Regra nossa nunca fica em duas listas: bloqueio vence pergunta, pergunta vence liberação.
  const bloqueadas = new Set(saida.deny as string[]);
  saida.ask = (saida.ask as string[]).filter((x) => !bloqueadas.has(x));
  const perguntam = new Set(saida.ask as string[]);
  saida.allow = (saida.allow as string[]).filter((x) => !bloqueadas.has(x) && !perguntam.has(x));
  config.permissions = saida;
  return undefined;
}

export interface OpcoesDeConexao {
  readonly board: string;
  readonly organization: string;
  readonly project?: string;
  readonly tokenEnv?: string;
  readonly dryRun: boolean;
}

export async function conectarBoard(ctx: Contexto, o: OpcoesDeConexao): Promise<ResultadoDoComando> {
  if (ctx.tipoDeAtor !== 'human') {
    return falha(
      'conectar o board é ato de pessoa: rode `ezproof board connect` num terminal (agente e CI são recusados).',
    );
  }
  if (!ehBoard(o.board)) return falha(`board desconhecido "${e(o.board)}". Use: ${BOARDS.join(', ')}.`);
  const m = montarConexao({
    board: o.board,
    organization: o.organization,
    ...(o.project ? { project: o.project } : {}),
    ...(o.tokenEnv ? { tokenEnv: o.tokenEnv } : {}),
  });
  if (!m.ok) return falha(...m.erros.map(e));
  const c = m.conexao;
  const mcp = await lerObjetoJson(ctx, ARQUIVO_MCP);
  const config = await lerObjetoJson(ctx, ARQUIVO_DE_PERMISSOES);
  if (!mcp.ok) return falha(mcp.erro);
  if (!config.ok) return falha(config.erro);
  const problema =
    mesclarServidor(mcp.valor, SERVIDOR_POR_BOARD[c.board], servidorMcpDoBoard(c)) ??
    mesclarPermissoes(config.valor, permissoesDoBoard(c.board));
  if (problema) return falha(problema);
  const f = FERRAMENTAS_POR_BOARD[c.board];
  const resumo = [
    `Board: ${c.board} (${e(c.organization)}${c.project ? `, projeto ${e(c.project)}` : ''}).`,
    `Leitura livre: ${f.leitura.length} ferramentas. Escrita com confirmação: ${f.escrita.length}. Bloqueadas: ${f.bloqueadas.length}.`,
    c.tokenEnv
      ? `Credencial: variável de ambiente ${c.tokenEnv} (só o nome fica no projeto).`
      : 'Credencial: login do próprio dev no board (nada guardado no projeto).',
  ];
  if (o.dryRun) return { code: 0, output: ['(simulação, nada gravado)', ...resumo], erros: [] };
  await ctx.arquivos.gravar(CAMINHO_DA_CONEXAO, serializar(c));
  await ctx.arquivos.gravar(ARQUIVO_MCP, serializar(mcp.valor));
  await ctx.arquivos.gravar(ARQUIVO_DE_PERMISSOES, serializar(config.valor));
  return {
    code: 0,
    output: [
      ...resumo,
      `Gravei ${CAMINHO_DA_CONEXAO}, ${ARQUIVO_MCP} e ${ARQUIVO_DE_PERMISSOES}.`,
      c.board === 'jira'
        ? 'Próximo passo: abra /mcp no Claude Code e faça o login da Atlassian (OAuth).'
        : c.tokenEnv
          ? `Próximo passo: defina ${c.tokenEnv} (base64 de "email:token") e reabra o Claude Code.`
          : 'Próximo passo: reabra o Claude Code; o login Microsoft abre no navegador na primeira chamada.',
      'Depois, peça ao agente: "aprenda o padrão do board" (ele fará as perguntas do padrão e salvará um rascunho de pacote).',
    ],
    erros: [],
  };
}

async function conexaoDoProjeto(ctx: Contexto): Promise<{ ok: true; conexao: Conexao } | { ok: false; erro: string }> {
  const texto = await lerSeExiste(ctx.arquivos, CAMINHO_DA_CONEXAO);
  if (texto === undefined) return { ok: false, erro: 'nenhum board conectado; rode `ezproof board connect` primeiro.' };
  const l = lerConexao(texto);
  return l.ok ? l : { ok: false, erro: `${CAMINHO_DA_CONEXAO} inválido: ${l.erros.map(e).join('; ')}` };
}

export async function statusDoBoard(ctx: Contexto): Promise<ResultadoDoComando> {
  const c = await conexaoDoProjeto(ctx);
  if (!c.ok) return falha(c.erro);
  const { conexao } = c;
  const mcp = await lerObjetoJson(ctx, ARQUIVO_MCP);
  const servidor =
    mcp.ok && ehObjeto(mcp.valor.mcpServers) ? mcp.valor.mcpServers[SERVIDOR_POR_BOARD[conexao.board]] : undefined;
  const rascunhos = (await ctx.arquivos.listar(PASTA_DO_RASCUNHO).catch(() => [])).filter(
    (p) => p.endsWith('/padrao.json') || p.endsWith('padrao.json'),
  );
  return {
    code: 0,
    output: [
      `Board: ${conexao.board} (${e(conexao.organization)}${conexao.project ? `, projeto ${e(conexao.project)}` : ''}).`,
      `Servidor MCP no .mcp.json: ${servidor ? 'sim' : 'NÃO (rode `ezproof board connect` de novo)'}.`,
      `Credencial: ${conexao.tokenEnv ? `variável ${conexao.tokenEnv}` : 'login do próprio dev'}.`,
      `Rascunhos de padrão: ${rascunhos.length}${rascunhos.length > 0 ? ' (publicar: `ezproof package add` e o Gestor aprova)' : ''}.`,
    ],
    erros: [],
  };
}

export async function perguntasDoBoard(ctx: Contexto): Promise<ResultadoDoComando> {
  const c = await conexaoDoProjeto(ctx);
  if (!c.ok) return falha(c.erro);
  return { code: 0, output: perguntasDoPadrao(c.conexao.board).map((p) => `- ${p}`), erros: [] };
}

/** Salva o padrão reunido pelo agente como rascunho local. Nunca publica nem aprova nada. */
export async function salvarPadraoDoBoard(ctx: Contexto, texto: string, dryRun: boolean): Promise<ResultadoDoComando> {
  const c = await conexaoDoProjeto(ctx);
  if (!c.ok) return falha(c.erro);
  const lido = lerJsonSeguro(texto, { bytes: 128 * 1024, profundidade: 8 });
  if (!lido.ok) return falha(...lido.erros.map((x) => e(x.mensagem)));
  const v = validarPadrao(lido.valor);
  if (!v.ok) return falha(...v.erros.map(e));
  const padrao = v.padrao;
  if (padrao.board !== c.conexao.board) {
    return falha(`o padrão é de "${padrao.board}", mas o board conectado é "${c.conexao.board}".`);
  }
  const pasta = `${PASTA_DO_RASCUNHO}/${padrao.name}`;
  if (dryRun) return { code: 0, output: ['(simulação, nada gravado)', `Rascunho iria para ${pasta}/`], erros: [] };
  await ctx.arquivos.gravar(`${pasta}/SKILL.md`, skillDoPadrao(padrao));
  await ctx.arquivos.gravar(`${pasta}/padrao.json`, serializar(padrao));
  return {
    code: 0,
    output: [
      `Rascunho salvo em ${pasta}/ (${padrao.types.length} tipos de item).`,
      'Ele ainda NÃO está publicado. Para compartilhar na empresa: o Gestor confere o texto, roda',
      `  ezproof package add <pasta-do-pacote> ${pasta}   e   ezproof package sign / publica no hub (plano Empresa).`,
    ],
    erros: [],
  };
}
