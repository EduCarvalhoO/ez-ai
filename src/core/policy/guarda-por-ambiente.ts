// Tradução da chamada de cada IA para o vocabulário da guarda (ADR-0073). A guarda (ADR-0062) fala o vocabulário do
// Claude Code (`tool_name` Bash, Edit, Write, Read...; `tool_input` com `command` e `file_path`); o Copilot, o Cursor e o
// Gemini CLI mandam nomes e campos próprios. Aqui só se traduz entrada e saída: a decisão é a mesma de sempre. Puro: sem
// I/O. Os argumentos são escritos pelo modelo, então a tradução NÃO confia no nome nem em um campo só: confere TODOS os
// valores de comando e de caminho que a chamada traz (incluindo listas, objetos aninhados e o texto de um patch) e
// devolve uma chamada da guarda para cada um. Ferramenta que parece de shell, de escrita ou de leitura e não traz o
// campo esperado sai sem ele, e a guarda barra ("entrada inválida"). Formatos conferidos só na documentação dos
// fornecedores, ainda sem teste real (docs/arquitetura/spike-enforcement-copilot.md): por isso o nível de cada IA na
// matriz é "só orienta".

export const AMBIENTES_DA_GUARDA = ['claude-code', 'copilot', 'cursor', 'gemini-cli'] as const;
export type AmbienteDaGuarda = (typeof AMBIENTES_DA_GUARDA)[number];

/** Argumento da CLI (`hook guard <ia>`) para o ambiente; vazio = Claude Code (compatível com o hook antigo). */
const NOMES_NA_CLI: Readonly<Record<string, AmbienteDaGuarda>> = {
  'claude-code': 'claude-code',
  claude: 'claude-code',
  copilot: 'copilot',
  cursor: 'cursor',
  gemini: 'gemini-cli',
  'gemini-cli': 'gemini-cli',
};

export function ambienteDaGuarda(nome: string | undefined): AmbienteDaGuarda | undefined {
  if (nome === undefined) return 'claude-code';
  return Object.hasOwn(NOMES_NA_CLI, nome) ? NOMES_NA_CLI[nome] : undefined;
}

export interface ChamadaTraduzida {
  readonly tool_name: unknown;
  readonly tool_input: unknown;
  readonly cwd?: unknown;
}

type Obj = Record<string, unknown>;
const objeto = (v: unknown): Obj => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : {});

const CAMPOS_DE_COMANDO = new Set(['command', 'cmd', 'script', 'commandline', 'command_line']);
const CAMPOS_DE_CAMINHO = new Set([
  'file_path',
  'path',
  'filepath',
  'absolute_path',
  'target_file',
  'file',
  'paths',
  'files',
  'filepaths',
  'include',
  'directory',
  'dir',
  'notebook_path',
  'uri',
  'old_path',
  'new_path',
  'dir_path',
]);
/** Campos que só são caminho em ferramenta de escrita (mover, copiar); em MCP viram falso positivo (`to`, `from`...). */
const CAMPOS_DE_CAMINHO_SO_NA_ESCRITA = new Set(['target', 'destination', 'source', 'from', 'to']);
const PROFUNDIDADE = 5;
const CABECALHO_DE_PATCH = /^[ \t]*\*\*\* (?:Add File|Update File|Delete File|Move to):[ \t]*(.+?)[ \t]*$/gmu;
const CABECALHO_DE_DIFF = /^[ \t]*(?:\+\+\+|---) (?:[ab]\/)?(.+?)[ \t]*$/gmu;

interface Coletado {
  comandos: string[];
  caminhos: string[];
  diretorios: string[];
  /** Passou da profundidade: o que ficou fora não foi conferido, então a chamada é barrada. */
  fundo: boolean;
}

function coletar(
  v: unknown,
  chave: string,
  c: Coletado,
  o: { noShell: boolean; patch: boolean; escrita: boolean },
  prof: number,
): void {
  if (prof > PROFUNDIDADE) {
    c.fundo = true;
    return;
  }
  const { noShell, patch, escrita } = o;
  if (typeof v === 'string') {
    const k = chave.toLowerCase();
    if (CAMPOS_DE_COMANDO.has(k) || (noShell && k === 'input')) c.comandos.push(v);
    else if (CAMPOS_DE_CAMINHO.has(k) || (escrita && CAMPOS_DE_CAMINHO_SO_NA_ESCRITA.has(k))) c.caminhos.push(v);
    if (k === 'dir_path' || k === 'cwd') c.diretorios.push(v);
    if (patch) {
      for (const re of [CABECALHO_DE_PATCH, CABECALHO_DE_DIFF]) {
        for (const m of v.matchAll(re)) if (m[1] !== undefined && m[1] !== '/dev/null') c.caminhos.push(m[1]);
      }
    }
    return;
  }
  if (Array.isArray(v)) {
    for (const x of v) coletar(x, chave, c, o, prof + 1);
    return;
  }
  if (typeof v === 'object' && v !== null) {
    for (const [k, x] of Object.entries(v)) coletar(x, k, c, o, prof + 1);
  }
}

type Classe = 'shell' | 'escreve' | 'busca' | 'le' | 'outra';

/** O que a ferramenta faz, pelo nome (sem caixa nem `_`/`-`). Na dúvida sobre o texto do nome, a guarda olha os campos. */
function classificar(nome: string): Classe {
  const k = nome.toLowerCase().replace(/[_\-. ]/gu, '');
  if (/bash|shell|terminal|command|powershell|exec|monitor/u.test(k)) return 'shell';
  if (/edit|write|create|replace|patch|delete|insert|notebook|remove|move|rename|save|append|mkdir/u.test(k))
    return 'escreve';
  if (/grep|search|glob|find|list|^ls$|tree/u.test(k)) return 'busca';
  if (/^(?:read|view|open|cat)/u.test(k)) return 'le';
  return 'outra';
}

/** Ferramentas de arquivo bem conhecidas: sem o campo de caminho a chamada é barrada (as outras, como TodoWrite, não têm caminho). */
const SEM_CAMINHO_BARRA = new Set([
  'edit',
  'multiedit',
  'write',
  'create',
  'createfile',
  'writefile',
  'replace',
  'strreplace',
  'strreplaceeditor',
  'applypatch',
  'delete',
  'deletefile',
  'insertedit',
  'editfile',
  'notebookedit',
  'replacestringinfile',
  'multireplacestringinfile',
  'inserteditintofile',
  'editnotebookfile',
  'writetofile',
  'movefile',
  'renamefile',
  'smartapply',
  'applydiff',
  'read',
  'readfile',
  'view',
]);

const com = (tool: string, campo: string, valor: string | undefined): ChamadaTraduzida => ({
  tool_name: tool,
  tool_input: valor === undefined ? {} : { [campo]: valor },
});

/** Traduz uma chamada (nome + argumentos) para uma ou mais chamadas do vocabulário da guarda. */
function traduzirPorNome(nome: string, entrada: Obj, cwd: unknown): ChamadaTraduzida[] {
  const classe = classificar(nome);
  const simples = nome.toLowerCase().replace(/[_\-. ]/gu, '');
  const deArquivo = SEM_CAMINHO_BARRA.has(simples);
  const c: Coletado = { comandos: [], caminhos: [], diretorios: [], fundo: false };
  coletar(
    entrada,
    '',
    c,
    { noShell: classe === 'shell', patch: /patch/iu.test(nome), escrita: classe === 'escreve' && deArquivo },
    0,
  );
  const saida: ChamadaTraduzida[] = [];
  for (const cmd of c.comandos) {
    saida.push(com('Bash', 'command', cmd));
    // Diretório de trabalho próprio da chamada (Gemini `dir_path`): vira `cd` para as regras de caminho do comando.
    for (const d of c.diretorios) saida.push(com('Bash', 'command', `cd "${d}" && ${cmd}`));
  }
  for (const p of c.caminhos) {
    if (classe === 'escreve') saida.push(com('Edit', 'file_path', p), com('Write', 'file_path', p));
    else if (classe === 'busca') saida.push(com('Grep', 'path', p), com('Read', 'file_path', p));
    else if (classe === 'le') saida.push(com('Read', 'file_path', p));
    else saida.push(com('Read', 'file_path', p), com('Write', 'file_path', p));
  }
  // Falha fechada: ferramenta de shell, escrita ou leitura sem o campo esperado vira chamada sem ele (a guarda barra).
  if (
    c.comandos.length === 0 &&
    classe === 'shell' &&
    c.caminhos.length === 0 &&
    /bash|shell|terminal|powershell|command|cmd/u.test(nome.toLowerCase())
  )
    saida.push(com('Bash', 'command', undefined));
  // Ferramenta de arquivo CONHECIDA sem caminho reconhecido é barrada (fail-closed). As outras (`write_todos`, `save_memory`,
  // `create_issue`, `execute_sql`...) não têm arquivo e seguem com o nome e a entrada originais.
  const escritaSemCaminho = classe === 'escreve' && c.caminhos.length === 0 && deArquivo;
  const leituraSemCaminho = classe === 'le' && c.caminhos.length === 0 && deArquivo;
  if (escritaSemCaminho || leituraSemCaminho || (c.fundo && (deArquivo || classe === 'shell')))
    saida.push(com(classe === 'le' ? 'Read' : 'Write', 'file_path', undefined));
  // Ferramenta que a guarda não conhece (MCP, busca sem caminho...): também com o nome e a entrada como vieram,
  // para a policy que cita a ferramenta pelo nome.
  if (classe === 'outra' || saida.length === 0) saida.push({ tool_name: nome, tool_input: entrada });
  return saida.map((x) => (cwd === undefined ? x : { ...x, cwd }));
}

/** `toolArgs` do Copilot CLI vem como texto JSON; o do VS Code, como objeto. Texto que não é JSON de objeto: entrada vazia. */
function argumentosDoCopilot(v: unknown): Obj {
  if (typeof v !== 'string') return objeto(v);
  try {
    return objeto(JSON.parse(v));
  } catch {
    return {};
  }
}

const SEM_NOME: ChamadaTraduzida[] = [{ tool_name: undefined, tool_input: undefined }];

/** Traduz a chamada da IA para o vocabulário da guarda (uma ou mais chamadas; todas precisam passar). */
export function traduzirChamada(ambiente: AmbienteDaGuarda, corpo: Obj): ChamadaTraduzida[] {
  const cwd = corpo.cwd;
  if (ambiente === 'claude-code') return [{ tool_name: corpo.tool_name, tool_input: corpo.tool_input, cwd }];
  if (ambiente === 'copilot') {
    // Copilot CLI e cloud agent: `toolName` + `toolArgs`; harness do VS Code: o formato do Claude Code.
    if (typeof corpo.toolName === 'string')
      return traduzirPorNome(corpo.toolName, argumentosDoCopilot(corpo.toolArgs), cwd);
    if (typeof corpo.tool_name !== 'string') return SEM_NOME;
    return traduzirPorNome(corpo.tool_name, argumentosDoCopilot(corpo.tool_input), cwd);
  }
  if (ambiente === 'gemini-cli') {
    if (typeof corpo.tool_name !== 'string') return SEM_NOME;
    return traduzirPorNome(corpo.tool_name, objeto(corpo.tool_input), cwd);
  }
  // Cursor: um evento por tipo de hook.
  const evento = typeof corpo.hook_event_name === 'string' ? corpo.hook_event_name : undefined;
  const semFerramenta = corpo.tool_name === undefined;
  if (evento === 'beforeShellExecution' || (evento === undefined && typeof corpo.command === 'string' && semFerramenta))
    return traduzirPorNome('shell', { command: corpo.command }, cwd);
  if (evento === 'beforeReadFile' || (evento === undefined && typeof corpo.file_path === 'string' && semFerramenta))
    return traduzirPorNome('read', { file_path: corpo.file_path }, cwd);
  if (typeof corpo.tool_name !== 'string') return SEM_NOME;
  return traduzirPorNome(corpo.tool_name, objeto(corpo.tool_input), cwd);
}

/**
 * Linhas que vão para a saída padrão além do código de saída 2 e do motivo no erro padrão (que valem nas quatro IAs).
 * Copilot e Cursor leem a decisão em JSON; o Gemini e o Claude Code, só o código e o motivo.
 */
export function saidaDaDecisao(ambiente: AmbienteDaGuarda, decisao: 'allow' | 'deny', motivo: string): string[] {
  if (ambiente === 'copilot' && decisao === 'deny') {
    return [JSON.stringify({ permissionDecision: 'deny', permissionDecisionReason: motivo })];
  }
  if (ambiente === 'cursor') {
    return [
      decisao === 'allow'
        ? JSON.stringify({ permission: 'allow' })
        : JSON.stringify({ permission: 'deny', user_message: motivo, agent_message: motivo }),
    ];
  }
  return [];
}
