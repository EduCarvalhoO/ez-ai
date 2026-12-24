// Tradução da chamada de ferramenta de cada IA para o vocabulário da guarda (ADR-0072). A guarda (ADR-0062) fala o
// vocabulário do Claude Code (`tool_name` Bash, Edit, Write, Read...; `tool_input` com `command` e `file_path`); o
// Copilot, o Cursor e o Gemini CLI mandam nomes e campos próprios. Aqui só se traduz entrada e saída: a decisão é a
// mesma de sempre. Puro: sem I/O. Falha fechada: o que não dá para entender sai sem o campo que a guarda exige, e a
// guarda barra ("entrada inválida"). Formatos conferidos só na documentação dos fornecedores, ainda sem teste real
// (docs/arquitetura/spike-enforcement-copilot.md): por isso o nível de cada IA na matriz é "só orienta".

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

const objeto = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Primeiro valor texto entre as chaves (cada IA chama o caminho de um jeito). */
function texto(o: Record<string, unknown>, ...chaves: string[]): string | undefined {
  for (const k of chaves) if (typeof o[k] === 'string') return o[k];
  return undefined;
}

const comCampo = (tool: string, campo: 'command' | 'file_path', valor: string | undefined): ChamadaTraduzida => ({
  tool_name: tool,
  tool_input: valor === undefined ? {} : { [campo]: valor },
});

const CAMPOS_DE_CAMINHO = ['file_path', 'path', 'filePath', 'absolute_path', 'target_file', 'file'] as const;

/** Nomes de ferramenta (minúsculos, sem `_`/`-`) por IA e o papel na guarda. */
const SHELL = new Set(['bash', 'shell', 'powershell', 'runinterminal', 'runshellcommand', 'terminal', 'runcommand']);
const EDITA = new Set(['edit', 'multiedit', 'replace', 'strreplace', 'strreplaceeditor', 'replacestringinfile']);
const GRAVA = new Set(['write', 'create', 'writefile', 'createfile', 'applypatch', 'insertedit', 'delete']);
const LE = new Set(['read', 'view', 'readfile']);

function traduzirPorNome(nome: string, entrada: Record<string, unknown>): ChamadaTraduzida {
  const chave = nome.toLowerCase().replace(/[_-]/gu, '');
  if (SHELL.has(chave)) return comCampo('Bash', 'command', texto(entrada, 'command', 'cmd', 'script'));
  if (EDITA.has(chave)) return comCampo('Edit', 'file_path', texto(entrada, ...CAMPOS_DE_CAMINHO));
  if (GRAVA.has(chave)) return comCampo('Write', 'file_path', texto(entrada, ...CAMPOS_DE_CAMINHO));
  if (LE.has(chave)) return comCampo('Read', 'file_path', texto(entrada, ...CAMPOS_DE_CAMINHO));
  // Ferramenta que a guarda não conhece (busca, MCP...): segue com o nome e a entrada como vieram.
  return { tool_name: nome, tool_input: entrada };
}

/** `toolArgs` do Copilot CLI vem como texto JSON; o do VS Code, como objeto. Texto que não é JSON de objeto: entrada vazia. */
function argumentosDoCopilot(v: unknown): Record<string, unknown> {
  if (typeof v !== 'string') return objeto(v);
  try {
    return objeto(JSON.parse(v));
  } catch {
    return {};
  }
}

/** Traduz a chamada da IA para o vocabulário da guarda. `claude-code` passa como veio. */
export function traduzirChamada(ambiente: AmbienteDaGuarda, corpo: Record<string, unknown>): ChamadaTraduzida {
  const cwd = corpo.cwd;
  const saida = (c: ChamadaTraduzida): ChamadaTraduzida => (cwd === undefined ? c : { ...c, cwd });
  if (ambiente === 'claude-code') return { tool_name: corpo.tool_name, tool_input: corpo.tool_input, cwd };
  if (ambiente === 'copilot') {
    // Copilot CLI e cloud agent: `toolName` + `toolArgs`; harness do VS Code: o formato do Claude Code.
    if (typeof corpo.toolName === 'string')
      return saida(traduzirPorNome(corpo.toolName, argumentosDoCopilot(corpo.toolArgs)));
    if (typeof corpo.tool_name !== 'string') return saida({ tool_name: undefined, tool_input: undefined });
    return saida(traduzirPorNome(corpo.tool_name, argumentosDoCopilot(corpo.tool_input)));
  }
  if (ambiente === 'gemini-cli') {
    if (typeof corpo.tool_name !== 'string') return saida({ tool_name: undefined, tool_input: undefined });
    return saida(traduzirPorNome(corpo.tool_name, objeto(corpo.tool_input)));
  }
  // Cursor: um evento por tipo de hook.
  const evento = typeof corpo.hook_event_name === 'string' ? corpo.hook_event_name : undefined;
  if (
    evento === 'beforeShellExecution' ||
    (evento === undefined && typeof corpo.command === 'string' && corpo.tool_name === undefined)
  )
    return saida(comCampo('Bash', 'command', texto(corpo, 'command')));
  if (
    evento === 'beforeReadFile' ||
    (evento === undefined && typeof corpo.file_path === 'string' && corpo.tool_name === undefined)
  )
    return saida(comCampo('Read', 'file_path', texto(corpo, ...CAMPOS_DE_CAMINHO)));
  if (typeof corpo.tool_name !== 'string') return saida({ tool_name: undefined, tool_input: undefined });
  return saida(traduzirPorNome(corpo.tool_name, objeto(corpo.tool_input)));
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
