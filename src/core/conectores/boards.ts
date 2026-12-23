// Conectores de board (ADR-0064): Azure DevOps e Jira. Núcleo puro: catálogo de servidores MCP oficiais, classificação
// das ferramentas (leitura livre, escrita com confirmação, bloqueada), regras de permissão do Claude Code e o modelo do
// "padrão da empresa" que vira rascunho de pacote. Nada aqui lê rede, arquivo ou segredo: o segredo fica com o dev
// (login do board ou variável de ambiente) e o EZProof só guarda o NOME da variável.

import { pareceSegredo } from '../auditoria/segredos.js';
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';

export const BOARDS = ['azure-devops', 'jira'] as const;
export type NomeDoBoard = (typeof BOARDS)[number];
export const CAMINHO_DA_CONEXAO = '.harness/board.json';
/** Pasta visível (o `package add` recusa pasta oculta): o Gestor a usa como origem do pacote. Sem segredo, pode ir ao Git. */
export const PASTA_DO_RASCUNHO = 'padrao-do-board';

/** Versão fixa do servidor local oficial do Azure DevOps (o remoto ainda é preview e não serve o Claude Code). */
export const VERSAO_DO_MCP_AZURE_DEVOPS = '2.11.1';

export interface FerramentasDoBoard {
  /** Leitura: liberada sem pergunta. */
  readonly leitura: readonly string[];
  /** Escrita: o ambiente pergunta à pessoa antes de cada chamada. */
  readonly escrita: readonly string[];
  /** Apagar, desligar vínculo ou mexer na estrutura do board: bloqueada. */
  readonly bloqueadas: readonly string[];
}

// Nomes conferidos no pacote `@azure-devops/mcp@2.11.1` (domínio `work-items`): a partir da 2.x as ferramentas são
// consolidadas e a operação vai no parâmetro `action`. Por isso "desvincular item" NÃO tem nome próprio: é uma ação de
// `wit_work_item_link_write`: por nome só dá para PERGUNTAR; o bloqueio de `unlink` é da guarda (guarda-de-ferramentas.ts). `wit_backlog` pergunta porque tem `reorder`.
const AZURE: FerramentasDoBoard = {
  leitura: ['wit_work_item', 'wit_query', 'wit_work_item_attachment'],
  escrita: [
    'wit_work_item_write',
    'wit_work_item_comment_write',
    'wit_work_item_link_write',
    'wit_work_item_attachment_upload',
    'wit_work_item_attachment_link',
    'wit_backlog',
  ],
  bloqueadas: [],
};

const JIRA: FerramentasDoBoard = {
  leitura: [
    'getJiraIssue',
    'listJiraProjects',
    'listJiraProjectIssueTypesMetadata',
    'getJiraIssueTypeMetaWithFields',
    'listJiraIssueTransitions',
    'listJiraIssueLinkTypes',
    'listJiraIssueComments',
    'listJiraIssueChangelogs',
    'getJiraCurrentUser',
    'listJiraStatuses',
    'listJiraBoards',
    'getJiraBoardConfig',
    'getJiraBoardIssueData',
    'listJiraBoardSprints',
    'searchJiraIssuesUsingJql',
    'lookupJiraAccountId',
    'listJiraIssueAssignableUsers',
  ],
  escrita: [
    'createJiraIssue',
    'editJiraIssue',
    'transitionJiraIssue',
    'addOrEditJiraIssueComment',
    'addOrEditJiraIssueWorklog',
    'createJiraIssueLink',
    'watchJiraIssue',
  ],
  bloqueadas: [
    'deleteJiraIssue',
    'deleteJiraComment',
    'deleteJiraIssueAttachment',
    'createJiraProject',
    'updateJiraProject',
    'updateJiraScreen',
    'createJiraBoard',
    'manageJiraSprint',
    'manageJiraProjectVersion',
    'convertJiraIssueHierarchy',
  ],
};

export const FERRAMENTAS_POR_BOARD: Readonly<Record<NomeDoBoard, FerramentasDoBoard>> = {
  'azure-devops': AZURE,
  jira: JIRA,
};

/** Nome do servidor no `.mcp.json` (as ferramentas do Claude Code viram `mcp__<servidor>__<ferramenta>`). */
export const SERVIDOR_POR_BOARD: Readonly<Record<NomeDoBoard, string>> = {
  'azure-devops': 'ezproof-azure-devops',
  jira: 'ezproof-jira',
};

export interface Conexao {
  readonly boardVersion: 0;
  readonly board: NomeDoBoard;
  /** Azure DevOps: nome da organização. Jira: endereço do site (https://empresa.atlassian.net). */
  readonly organization: string;
  readonly project?: string;
  /** Só o NOME da variável com o token (nunca o valor). Vazio = login interativo do próprio board. */
  readonly tokenEnv?: string;
}

const ORG_AZURE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,48}[A-Za-z0-9])?$/;
const SITE_JIRA = /^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.atlassian\.net\/?$/i;
const NOME_DE_VARIAVEL = /^[A-Z][A-Z0-9_]{0,63}$/;
const PROJETO = /^[\p{L}\p{N}][\p{L}\p{N} ._()&-]{0,79}$/u;

export function ehBoard(v: string): v is NomeDoBoard {
  return (BOARDS as readonly string[]).includes(v);
}

export interface PedidoDeConexao {
  readonly board: NomeDoBoard;
  readonly organization: string;
  readonly project?: string;
  readonly tokenEnv?: string;
}

/** Confere os campos e devolve a conexão normalizada ou a lista de erros. */
export function montarConexao(p: PedidoDeConexao): { ok: true; conexao: Conexao } | { ok: false; erros: string[] } {
  const erros: string[] = [];
  const org = p.organization.trim();
  if (p.board === 'azure-devops' && !ORG_AZURE.test(org)) {
    erros.push('organização do Azure DevOps: use só o nome (letras, números e hífen), sem a URL.');
  }
  if (p.board === 'jira' && !SITE_JIRA.test(org)) {
    erros.push('site do Jira: use o endereço https://<empresa>.atlassian.net.');
  }
  if (p.project !== undefined && !PROJETO.test(p.project))
    erros.push('projeto: de 1 a 80 caracteres, sem símbolos especiais.');
  if (p.board === 'jira' && p.tokenEnv !== undefined) {
    erros.push('Jira: o login é OAuth feito no Claude Code (/mcp); --token-env vale só para Azure DevOps.');
  }
  if (p.tokenEnv !== undefined && (!NOME_DE_VARIAVEL.test(p.tokenEnv) || pareceSegredo(p.tokenEnv) !== undefined)) {
    erros.push('token: informe só o NOME da variável de ambiente (ex.: ADO_MCP_TOKEN), nunca o valor.');
  }
  if (erros.length > 0) return { ok: false, erros };
  return {
    ok: true,
    conexao: {
      boardVersion: 0,
      board: p.board,
      organization: p.board === 'jira' ? org.replace(/\/$/, '').toLowerCase() : org,
      ...(p.project ? { project: p.project } : {}),
      ...(p.tokenEnv ? { tokenEnv: p.tokenEnv } : {}),
    },
  };
}

const CAMPOS_DA_CONEXAO = ['boardVersion', 'board', 'organization', 'project', 'tokenEnv'];

/** Lê `.harness/board.json`: só campos conhecidos, mesma validação do `connect`. */
export function lerConexao(texto: string): { ok: true; conexao: Conexao } | { ok: false; erros: string[] } {
  const lido = lerJsonSeguro(texto, { bytes: 16 * 1024, profundidade: 4 });
  if (!lido.ok) return { ok: false, erros: ['board.json não é um JSON válido.'] };
  const bruto: unknown = lido.valor;
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) {
    return { ok: false, erros: ['board.json deve ser um objeto.'] };
  }
  const o = bruto as Record<string, unknown>;
  const extras = Object.keys(o).filter((k) => !CAMPOS_DA_CONEXAO.includes(k));
  if (extras.length > 0) return { ok: false, erros: extras.map((k) => `/${k}: campo desconhecido`) };
  if (o.boardVersion !== 0) return { ok: false, erros: ['/boardVersion: deve ser 0'] };
  if (typeof o.board !== 'string' || !ehBoard(o.board) || typeof o.organization !== 'string') {
    return { ok: false, erros: ['/board e /organization são obrigatórios e válidos.'] };
  }
  const projeto = typeof o.project === 'string' ? o.project : undefined;
  const token = typeof o.tokenEnv === 'string' ? o.tokenEnv : undefined;
  if ((o.project !== undefined && projeto === undefined) || (o.tokenEnv !== undefined && token === undefined)) {
    return { ok: false, erros: ['/project e /tokenEnv devem ser texto.'] };
  }
  return montarConexao({
    board: o.board,
    organization: o.organization,
    ...(projeto !== undefined ? { project: projeto } : {}),
    ...(token !== undefined ? { tokenEnv: token } : {}),
  });
}

export interface ServidorMcp {
  readonly type: 'stdio' | 'http';
  readonly command?: string;
  readonly args?: readonly string[];
  readonly url?: string;
  readonly env?: Readonly<Record<string, string>>;
}

/**
 * Entrada do `.mcp.json`. Azure DevOps: servidor local oficial com versão fixa, só o domínio de work items, login do
 * próprio dev (ou token por `${VAR}`). Jira: servidor remoto oficial (OAuth 2.1 feito pelo Claude Code, `/mcp`).
 */
export function servidorMcpDoBoard(c: Conexao, windows = false): ServidorMcp {
  if (c.board === 'jira') return { type: 'http', url: 'https://mcp.atlassian.com/v2/mcp' };
  // `pat`: o servidor lê PERSONAL_ACCESS_TOKEN (base64 de "email:pat"); sem token = login interativo da Microsoft.
  const autenticacao = c.tokenEnv ? ['--authentication', 'pat'] : [];
  const pacote = [
    '-y',
    `@azure-devops/mcp@${VERSAO_DO_MCP_AZURE_DEVOPS}`,
    c.organization,
    '-d',
    'work-items',
    ...autenticacao,
  ];
  // Windows nativo: o Claude Code precisa de `cmd /c` para iniciar `npx` como servidor stdio.
  return {
    type: 'stdio',
    command: windows ? 'cmd' : 'npx',
    args: windows ? ['/c', 'npx', ...pacote] : pacote,
    ...(c.tokenEnv ? { env: { PERSONAL_ACCESS_TOKEN: `\${${c.tokenEnv}}` } } : {}),
  };
}

export interface PermissoesDoBoard {
  readonly allow: readonly string[];
  readonly ask: readonly string[];
  readonly deny: readonly string[];
}

const comoPermissao = (servidor: string, ferramentas: readonly string[]) =>
  ferramentas.map((f) => `mcp__${servidor}__${f}`);

/** Regras `permissions` do Claude Code: leitura livre, escrita pergunta, apagar e mexer na estrutura bloqueia. */
export function permissoesDoBoard(board: NomeDoBoard): PermissoesDoBoard {
  const s = SERVIDOR_POR_BOARD[board];
  const f = FERRAMENTAS_POR_BOARD[board];
  return {
    allow: comoPermissao(s, f.leitura),
    ask: comoPermissao(s, f.escrita),
    deny: comoPermissao(s, f.bloqueadas),
  };
}

// ---------------------------------------------------------------- padrão da empresa

export interface CampoDoPadrao {
  readonly name: string;
  readonly required: boolean;
  /** Regra de preenchimento em linguagem comum (ex.: "título no formato [Área] verbo + objeto"). */
  readonly rule: string;
  readonly example?: string;
}

export interface TipoDoPadrao {
  readonly type: string;
  readonly fields: readonly CampoDoPadrao[];
}

export interface Padrao {
  readonly board: NomeDoBoard;
  /** Nome curto do pacote/skill (ex.: acme-board). */
  readonly name: string;
  readonly types: readonly TipoDoPadrao[];
  readonly notes?: readonly string[];
}

const ID = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;
const TEXTO_LIVRE = 400;
const TEM_SEGREDO = /(?:token|secret|senha|password|api[-_ ]?key|bearer\s+\S{8,})\s*[:=]/i;

const limpo = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' &&
  v.trim().length > 0 &&
  v.length <= max &&
  !/[\r\n\t]/.test(v) &&
  escaparInvisiveis(v) === v &&
  pareceSegredo(v) === undefined &&
  !TEM_SEGREDO.test(v)
    ? v.trim()
    : undefined;

/** Nome de tipo ou de campo: sem Markdown nem quebra de linha. */
const NOME_CURTO = /^[\p{L}\p{N}][\p{L}\p{N} ._()/-]{0,79}$/u;
const nomeCurto = (v: unknown): string | undefined => {
  const s = limpo(v, 80);
  return s !== undefined && NOME_CURTO.test(s) ? s : undefined;
};

/** Valida o padrão que o agente reuniu com o dev. Recusa texto que pareça segredo: o padrão vai para um pacote. */
export function validarPadrao(bruto: unknown): { ok: true; padrao: Padrao } | { ok: false; erros: string[] } {
  const erros: string[] = [];
  if (typeof bruto !== 'object' || bruto === null || Array.isArray(bruto)) {
    return { ok: false, erros: ['o padrão deve ser um objeto JSON.'] };
  }
  const o = bruto as Record<string, unknown>;
  const board = typeof o.board === 'string' && ehBoard(o.board) ? o.board : undefined;
  if (!board) erros.push('/board: use azure-devops ou jira.');
  const nome = typeof o.name === 'string' && ID.test(o.name) ? o.name : undefined;
  if (!nome) erros.push('/name: minúsculas, números e hífen (ex.: acme-board).');
  const tiposBrutos = Array.isArray(o.types) ? o.types : [];
  if (tiposBrutos.length === 0 || tiposBrutos.length > 30) erros.push('/types: de 1 a 30 tipos de item.');
  const tipos: TipoDoPadrao[] = [];
  tiposBrutos.slice(0, 30).forEach((t, i) => {
    const tt = typeof t === 'object' && t !== null ? (t as Record<string, unknown>) : {};
    const tipo = nomeCurto(tt.type);
    const campos = Array.isArray(tt.fields) ? tt.fields : [];
    if (!tipo || campos.length === 0 || campos.length > 60) {
      erros.push(`/types/${i}: informe "type" e de 1 a 60 campos.`);
      return;
    }
    const lista: CampoDoPadrao[] = [];
    campos.slice(0, 60).forEach((c, j) => {
      const cc = typeof c === 'object' && c !== null ? (c as Record<string, unknown>) : {};
      const campo = nomeCurto(cc.name);
      const regra = limpo(cc.rule, TEXTO_LIVRE);
      const exemplo = cc.example === undefined ? undefined : limpo(cc.example, TEXTO_LIVRE);
      if (!campo || !regra || typeof cc.required !== 'boolean' || (cc.example !== undefined && !exemplo)) {
        erros.push(
          `/types/${i}/fields/${j}: "name", "rule" e "required" (verdadeiro/falso) são obrigatórios; uma linha só, sem Markdown e sem segredo.`,
        );
        return;
      }
      if (TEM_SEGREDO.test(regra) || (exemplo !== undefined && TEM_SEGREDO.test(exemplo))) {
        erros.push(
          `/types/${i}/fields/${j}: o texto parece conter segredo; o padrão vai para um pacote compartilhado.`,
        );
        return;
      }
      lista.push({ name: campo, required: cc.required, rule: regra, ...(exemplo ? { example: exemplo } : {}) });
    });
    tipos.push({ type: tipo, fields: lista });
  });
  if (o.notes !== undefined && (!Array.isArray(o.notes) || o.notes.length > 20))
    erros.push('/notes: lista de até 20 textos.');
  const observacoes: string[] = [];
  (Array.isArray(o.notes) ? o.notes.slice(0, 20) : []).forEach((n, i) => {
    const l = limpo(n, TEXTO_LIVRE);
    if (l === undefined) erros.push(`/notes/${i}: uma linha de até ${TEXTO_LIVRE} caracteres, sem segredo.`);
    else observacoes.push(l);
  });
  const conhecidos = ['board', 'name', 'types', 'notes'];
  for (const k of Object.keys(o)) if (!conhecidos.includes(k)) erros.push(`/${k}: campo desconhecido`);
  if (erros.length > 0 || !board || !nome) return { ok: false, erros };
  return {
    ok: true,
    padrao: { board, name: nome, types: tipos, ...(observacoes.length > 0 ? { notes: observacoes } : {}) },
  };
}

const NOME_LEGIVEL: Readonly<Record<NomeDoBoard, string>> = { 'azure-devops': 'Azure DevOps', jira: 'Jira' };

/** SKILL.md do rascunho: o agente lê isto antes de preencher qualquer item do board. */
export function skillDoPadrao(p: Padrao): string {
  const board = NOME_LEGIVEL[p.board];
  const linhas = [
    '---',
    `name: ${p.name}`,
    `description: Preenche itens do ${board} no padrão da empresa. Use sempre que for criar ou atualizar tarefa, bug ou história no board. Não use para código, revisão ou outros sistemas fora do board.`,
    '---',
    '',
    `# Padrão de preenchimento do ${board}`,
    '',
    'Antes de criar ou editar um item, siga as regras do tipo. Mostre à pessoa o que vai enviar e espere a confirmação.',
    'Nunca invente valor para campo obrigatório: pergunte.',
    '',
  ];
  for (const t of p.types) {
    linhas.push(`## ${t.type}`, '');
    for (const c of t.fields) {
      linhas.push(
        `- **${c.name}** (${c.required ? 'obrigatório' : 'opcional'}): ${c.rule}${c.example ? ` Exemplo: ${c.example}` : ''}`,
      );
    }
    linhas.push('');
  }
  if (p.notes?.length) linhas.push('## Observações', '', ...p.notes.map((n) => `- ${n}`), '');
  linhas.push('## Gotchas', '- Este padrão é um rascunho até um Gestor aprovar e publicar o pacote.', '');
  return linhas.join('\n');
}

/** Perguntas que o agente faz na primeira conexão, na ordem. */
export function perguntasDoPadrao(board: NomeDoBoard): readonly string[] {
  return [
    `Quais tipos de item o ${NOME_LEGIVEL[board]} da empresa usa no dia a dia (ex.: tarefa, bug, história)?`,
    'Para cada tipo: quais campos são obrigatórios e como devem ser preenchidos (formato do título, critérios de aceite, estimativa, etiquetas)?',
    'Pode me mostrar 1 ou 2 itens bem preenchidos como exemplo? (eu os leio no board, sem alterar nada)',
    'Há regras de fluxo (quem recebe o item, quando muda de estado, prefixos, links obrigatórios)?',
    'Depois eu monto o rascunho do pacote do padrão; quem revisa e publica é o Gestor.',
  ];
}
