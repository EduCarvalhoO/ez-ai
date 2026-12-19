// Símbolos de código em várias linguagens (Sprint 23, passo 9), sem dependência nova: padrões por linguagem sobre as
// linhas do arquivo. Não é uma AST: pega declarações no começo da linha (função, classe, tipo), o que basta para o
// mapa C0 e para a busca por nome. tree-sitter (AST de verdade) segue como evolução opcional (ADR-0021).

interface Padrao {
  readonly extensoes: readonly string[];
  readonly regex: RegExp;
}

const PADROES: readonly Padrao[] = [
  {
    extensoes: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'],
    regex:
      /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|class|interface|type|enum|const|let)\s+([A-Za-z_$][\w$]*)/,
  },
  { extensoes: ['.py'], regex: /^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/ },
  {
    extensoes: ['.go'],
    regex: /^\s*(?:func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)|type\s+([A-Za-z_]\w*)\s+(?:struct|interface))/,
  },
  {
    extensoes: ['.java', '.kt', '.cs', '.scala'],
    regex:
      /^\s*(?:(?:public|private|protected|internal|static|final|abstract|sealed|open|data|partial|override|suspend)\s+)*(?:class|interface|enum|record|object|struct|fun)\s+([A-Za-z_]\w*)/,
  },
  {
    extensoes: ['.rs'],
    regex: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:fn|struct|enum|trait|mod|type)\s+([A-Za-z_]\w*)/,
  },
  { extensoes: ['.rb'], regex: /^\s*(?:def|class|module)\s+(?:self\.)?([A-Za-z_]\w*[?!]?)/ },
  {
    extensoes: ['.php'],
    regex:
      /^\s*(?:(?:public|private|protected|static|abstract|final)\s+)*(?:function|class|interface|trait)\s+([A-Za-z_]\w*)/,
  },
];

export const EXTENSOES_DE_CODIGO: readonly string[] = [...new Set(PADROES.flatMap((p) => p.extensoes))];

/** Nomes declarados em um trecho de linhas, na ordem em que aparecem (sem repetir). */
export function simbolosDoTrecho(arquivo: string, linhas: readonly string[], maximo = 8): string[] {
  const ext = arquivo.slice(arquivo.lastIndexOf('.')).toLowerCase();
  const padrao = PADROES.find((p) => p.extensoes.includes(ext));
  if (!padrao) return [];
  const nomes: string[] = [];
  for (const l of linhas) {
    const m = padrao.regex.exec(l.length > 300 ? l.slice(0, 300) : l);
    const nome = m?.[1] ?? m?.[2];
    if (nome && !nomes.includes(nome)) nomes.push(nome);
    if (nomes.length >= maximo) break;
  }
  return nomes;
}
