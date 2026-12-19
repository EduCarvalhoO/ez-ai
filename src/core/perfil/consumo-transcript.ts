// Consumo medido a partir do transcript do Claude Code (Sprint 23, passo 5): soma os tokens das mensagens do assistente
// e devolve o objeto que `workflow step --usage` espera. Só lê campos numéricos e o nome do modelo; nunca copia
// conteúdo da conversa. Mensagens repetidas (streaming) contam uma vez, com o maior valor visto de cada campo.

export interface ConsumoMedido {
  readonly source: 'measured-by-environment';
  readonly model?: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

const inteiro = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);
const MODELO = /^[a-z0-9][a-z0-9._/-]{0,63}$/;

export function consumoDoTranscript(texto: string): ConsumoMedido {
  const porMensagem = new Map<string, [number, number, number, number]>();
  const modelos = new Map<string, number>();
  let semId = 0;
  for (const linha of texto.split('\n')) {
    if (linha.length === 0 || linha.length > 4 * 1024 * 1024) continue;
    let obj: unknown;
    try {
      obj = JSON.parse(linha);
    } catch {
      continue;
    }
    const msg = typeof obj === 'object' && obj !== null ? (obj as { message?: unknown }).message : undefined;
    if (typeof msg !== 'object' || msg === null) continue;
    const m = msg as { id?: unknown; model?: unknown; usage?: unknown };
    if (typeof m.usage !== 'object' || m.usage === null) continue;
    const u = m.usage as Record<string, unknown>;
    const id = typeof m.id === 'string' ? m.id : `sem-id-${semId++}`;
    const novo: [number, number, number, number] = [
      inteiro(u.input_tokens),
      inteiro(u.output_tokens),
      inteiro(u.cache_read_input_tokens),
      inteiro(u.cache_creation_input_tokens),
    ];
    const antigo = porMensagem.get(id) ?? [0, 0, 0, 0];
    porMensagem.set(id, [
      Math.max(antigo[0], novo[0]),
      Math.max(antigo[1], novo[1]),
      Math.max(antigo[2], novo[2]),
      Math.max(antigo[3], novo[3]),
    ]);
    if (typeof m.model === 'string' && MODELO.test(m.model)) modelos.set(m.model, (modelos.get(m.model) ?? 0) + 1);
  }
  const soma = [0, 0, 0, 0];
  for (const v of porMensagem.values()) for (let i = 0; i < 4; i++) soma[i] = (soma[i] ?? 0) + (v[i] ?? 0);
  const modelo = [...modelos.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    source: 'measured-by-environment',
    ...(modelo ? { model: modelo } : {}),
    inputTokens: soma[0] ?? 0,
    outputTokens: soma[1] ?? 0,
    cacheReadTokens: soma[2] ?? 0,
    cacheWriteTokens: soma[3] ?? 0,
  };
}
