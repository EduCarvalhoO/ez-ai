// Comando `board` (ADR-0064): conecta o EZProof ao board da empresa (Azure DevOps, Jira) e guarda o padrão de
// preenchimento como RASCUNHO de pacote. `connect` é ato de pessoa (agente e CI são recusados) e grava só três coisas:
// `.harness/board.json` (sem segredo), a entrada do servidor MCP oficial em `.mcp.json` e as regras `permissions` em
// `.claude/settings.json` (leitura livre, escrita pergunta, apagar bloqueia). `pattern` pode ser chamado pelo agente,
// mas só grava rascunho; aprovar e publicar o pacote é decisão do Gestor (ADR-0060).

import { CAMINHO_DO_DESTINO_DO_HUB } from '../auditoria/ficha.js';
import { registrarEvento } from '../auditoria/registro.js';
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
import { FERRAMENTA_DE_VINCULO_DO_AZURE_DEVOPS } from '../policy/guarda-de-ferramentas.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { manterArranque } from './arranque-do-projeto.js';
import { CAMINHO_DA_CONFIGURACAO, type Contexto, lerSeExiste, type ResultadoDoComando } from './base.js';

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

/**
 * Reconexão: tira a entrada que nós mesmos geramos para a conexão anterior (nunca uma editada à mão) e, se o board mudou,
 * as regras de permissão do board antigo. Assim trocar de board ou de credencial não deixa servidor nem regra órfãos.
 */
function tirarConexaoAnterior(mcp: Objeto, config: Objeto, antes: Conexao, depois: Conexao): void {
  const nome = SERVIDOR_POR_BOARD[antes.board];
  if (ehObjeto(mcp.mcpServers) && nome in mcp.mcpServers) {
    const atual = JSON.stringify(mcp.mcpServers[nome]);
    if ([false, true].some((w) => atual === JSON.stringify(servidorMcpDoBoard(antes, w)))) {
      const { [nome]: _removido, ...resto } = mcp.mcpServers;
      mcp.mcpServers = resto;
    }
  }
  if (antes.board === depois.board || !ehObjeto(config.permissions)) return;
  const prefixo = `mcp__${nome}__`;
  const permissoes: Objeto = { ...config.permissions };
  for (const chave of ['allow', 'ask', 'deny']) {
    const lista = permissoes[chave];
    if (Array.isArray(lista))
      permissoes[chave] = lista.filter((x) => !(typeof x === 'string' && x.startsWith(prefixo)));
  }
  config.permissions = permissoes;
}

/** Destino do hub (ADR-0051): a existência dele diz que a empresa envia a auditoria; só então o evento é gravado. */

/**
 * Registra `board-connected` (ADR-0064) para o painel da empresa. Só com projeto do EZProof e hub configurado: um log
 * com tipo de evento novo não é lido por versão antiga do ezproof (ela o acusa como quebrado), e quem tem hub é cliente
 * Empresa, que atualiza o servidor do hub antes dos devs. Falha ao auditar vira aviso e nunca desfaz a conexão.
 */
async function registrarConexao(ctx: Contexto, c: Conexao): Promise<string[]> {
  try {
    if (!(await ctx.arquivos.existe(CAMINHO_DA_CONFIGURACAO))) return [];
    if (!(await ctx.arquivos.existe(CAMINHO_DO_DESTINO_DO_HUB))) return [];
    await registrarEvento(ctx, {
      type: 'board-connected',
      result: 'executed',
      data: {
        board: c.board,
        organization: c.organization,
        ...(c.project ? { project: c.project } : {}),
      },
    });
    return ['Conexão registrada no log de auditoria (o painel da empresa a mostra depois do envio ao hub).'];
  } catch (erro: unknown) {
    return [
      `aviso: não consegui registrar a conexão na auditoria: ${e(erro instanceof Error ? erro.message : String(erro))}`,
    ];
  }
}

export interface OpcoesDeConexao {
  readonly board: string;
  readonly organization: string;
  readonly project?: string;
  readonly tokenEnv?: string;
  /** Windows nativo: o servidor local do Azure DevOps sobe com `cmd /c npx`. Só a CLI sabe o sistema. */
  readonly windows?: boolean;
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
  const anterior = await conexaoDoProjeto(ctx);
  if (anterior.ok) tirarConexaoAnterior(mcp.valor, config.valor, anterior.conexao, c);
  const problema =
    mesclarServidor(mcp.valor, SERVIDOR_POR_BOARD[c.board], servidorMcpDoBoard(c, o.windows === true)) ??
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
  // Ordem de falha fechada: primeiro as regras (ask/deny), depois o servidor, por último o registro da conexão.
  await ctx.arquivos.gravar(ARQUIVO_DE_PERMISSOES, serializar(config.valor));
  await ctx.arquivos.gravar(ARQUIVO_MCP, serializar(mcp.valor));
  await ctx.arquivos.gravar(CAMINHO_DA_CONEXAO, serializar(c));
  // Azure DevOps: o bloqueio de "desvincular" é da guarda (hook PreToolUse confere o parâmetro `action`).
  const hook = c.board === 'azure-devops' ? await manterArranque(ctx) : [];
  const registro = await registrarConexao(ctx, c);
  return {
    code: 0,
    output: [
      ...resumo,
      `Gravei ${CAMINHO_DA_CONEXAO}, ${ARQUIVO_MCP} e ${ARQUIVO_DE_PERMISSOES}.`,
      ...hook,
      ...registro,
      ...(c.board === 'azure-devops'
        ? [
            'Desvincular itens fica bloqueado pela guarda (rode `ezproof install` se o hook ainda não estiver no projeto).',
          ]
        : []),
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
  const avisos: string[] = [];
  const mcp = await lerObjetoJson(ctx, ARQUIVO_MCP);
  const config = await lerObjetoJson(ctx, ARQUIVO_DE_PERMISSOES);
  const nome = SERVIDOR_POR_BOARD[conexao.board];
  if (!mcp.ok) avisos.push(mcp.erro);
  else {
    const atual = ehObjeto(mcp.valor.mcpServers) ? mcp.valor.mcpServers[nome] : undefined;
    const texto = JSON.stringify(atual);
    if (atual === undefined)
      avisos.push('o servidor MCP do board não está no .mcp.json (rode `ezproof board connect` de novo).');
    else if (![false, true].some((w) => texto === JSON.stringify(servidorMcpDoBoard(conexao, w)))) {
      avisos.push('o servidor do board no .mcp.json foi alterado à mão e difere do oficial.');
    }
  }
  if (!config.ok) avisos.push(config.erro);
  else {
    const p = ehObjeto(config.valor.permissions) ? config.valor.permissions : {};
    const quer = permissoesDoBoard(conexao.board);
    for (const chave of ['ask', 'deny'] as const) {
      const tem = Array.isArray(p[chave]) ? (p[chave] as unknown[]) : [];
      if (quer[chave].some((r) => !tem.includes(r))) avisos.push(`faltam regras "${chave}" do board no settings.json.`);
    }
  }
  if (
    conexao.board === 'azure-devops' &&
    config.ok &&
    !JSON.stringify(config.valor.hooks ?? {}).includes(FERRAMENTA_DE_VINCULO_DO_AZURE_DEVOPS)
  ) {
    avisos.push('a guarda que bloqueia desvincular itens não está no settings.json (rode `ezproof install`).');
  }
  let rascunhos = 0;
  try {
    rascunhos = (await ctx.arquivos.listar(PASTA_DO_RASCUNHO)).filter((x) => x.endsWith('padrao.json')).length;
  } catch (erro: unknown) {
    const codigo = typeof erro === 'object' && erro !== null && 'code' in erro ? erro.code : undefined;
    if (codigo !== 'ENOENT' && codigo !== 'ENOTDIR') avisos.push('não consegui ler a pasta dos rascunhos de padrão.');
  }
  return {
    code: avisos.length > 0 ? 1 : 0,
    output: [
      `Board: ${conexao.board} (${e(conexao.organization)}${conexao.project ? `, projeto ${e(conexao.project)}` : ''}).`,
      `Credencial: ${conexao.tokenEnv ? `variável ${conexao.tokenEnv}` : 'login do próprio dev'}.`,
      `Rascunhos de padrão: ${rascunhos}${rascunhos > 0 ? ` (em ${PASTA_DO_RASCUNHO}/; publicar: \`ezproof package add\` e o Gestor aprova)` : ''}.`,
      avisos.length === 0 ? 'Conexão conferida: servidor e regras de permissão estão como o EZProof gera.' : '',
    ].filter(Boolean),
    erros: avisos.map((x) => `aviso: ${x}`),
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
  // Não sobrescreve rascunho existente (o Gestor pode já ter revisado o texto): criação exclusiva.
  if (!(await ctx.arquivos.criarExclusivo(`${pasta}/SKILL.md`, skillDoPadrao(padrao)))) {
    return falha(`já existe um rascunho em ${pasta}/; apague a pasta ou use outro "name" no padrão.`);
  }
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
