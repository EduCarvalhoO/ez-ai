// Schema do manifesto de pacote v0 (docs/specs/manifesto-de-pacote.md). Fonte única: o arquivo
// schemas/package-manifest.v0.schema.json é gerado daqui (`npm run schemas`) e um teste confere os dois.
// Todo `pattern` roda sobre texto não confiável: só expressões lineares, sem quantificador aninhado ambíguo.

/** Limites fixos do núcleo (D5). A configuração do projeto só pode reduzi-los (ficha de configuração). */
export const LIMITES = {
  /** Tamanho do manifesto em bytes UTF-8. */
  manifestBytes: 64 * 1024,
  /** Aninhamento máximo de objetos e arrays no manifesto. */
  profundidadeDoJson: 32,
  components: 100,
  itensPorPermissao: 50,
  arguments: 50,
  texto: 512,
  description: 500,
  /** Caracteres de um caminho relativo (`arquivo` e globs). */
  caminho: 160,
  /** Segmentos de um caminho relativo. */
  segmentosDoCaminho: 8,
  // Contados pela F2 ao baixar o pacote; aqui só ficam registrados.
  packageFiles: 500,
  packageBytes: 5 * 1024 * 1024,
  bytesPerFile: 1024 * 1024,
  // Configuração do projeto e lockfile (docs/specs/configuracao-e-lockfile.md).
  bytesDaConfiguracao: 64 * 1024,
  /** 100 pacotes com retrato de permissões, cada um menor que o próprio manifesto. */
  bytesDoLockfile: 8 * 1024 * 1024,
  pacotesNoProjeto: 100,
  allowedSources: 100,
} as const;

/** Limites que a configuração do projeto pode reduzir (D5 da ficha de configuração); os outros são formato. */
export const LIMITES_AJUSTAVEIS = [
  'manifestBytes',
  'components',
  'packageFiles',
  'packageBytes',
  'bytesPerFile',
] as const;

export const ID_DO_SCHEMA =
  'https://raw.githubusercontent.com/EduCarvalhoO/ezproof/main/schemas/package-manifest.v0.schema.json';

/** Login do GitHub: ASCII minúsculo, hífen só entre caracteres, até 39 (D7). */
export const PADRAO_LOGIN = '[a-z0-9](?:-?[a-z0-9]){0,38}';
/** Nome do pacote: vira pasta em `.harness/packages/<login>/<pacote>/`. */
export const PADRAO_PACOTE = '[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?';
export const PADRAO_REPO = '[A-Za-z0-9._-]{1,100}';
/** Host do repositório (cópia de `PADRAO_HOST` de configuracao/hosts.ts, sem importar para cá: o manifesto é a base). */
export const PADRAO_HOST_DO_MANIFESTO = '(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?';
export const SEMVER = '(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)\\.(?:0|[1-9][0-9]*)';
export const PRERELEASE = '(?:-[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?';
export const COMPARADOR = `(?:>=|<=|>|<|=|\\^|~)?${SEMVER}`;
/** Caracteres aceitos em caminho relativo; regras de segmento ficam na validação semântica. */
export const CARACTERES_DE_CAMINHO = '^[A-Za-z0-9._/-]+$';
const CARACTERES_DE_GLOB = '^[A-Za-z0-9._/*?-]+$';

const texto = { type: 'string', minLength: 1, maxLength: LIMITES.texto } as const;
const lista = (itens: object) => ({
  type: 'array',
  items: itens,
  maxItems: LIMITES.itensPorPermissao,
  uniqueItems: true,
});
export const caminho = {
  type: 'string',
  minLength: 1,
  maxLength: LIMITES.caminho,
  pattern: CARACTERES_DE_CAMINHO,
} as const;
const glob = { type: 'string', minLength: 1, maxLength: LIMITES.caminho, pattern: CARACTERES_DE_GLOB } as const;

/** Arquivos de enforcement que um componente pode declarar que gera (T2, ADR-0016). */
export const ARQUIVOS_DE_AMBIENTE = [
  '.claude/settings.json',
  '.mcp.json',
  '.vscode/mcp.json',
  '.vscode/settings.json',
  '.github/hooks/*.json',
] as const;

export const TIPOS_DE_COMPONENTE = ['instruction', 'agent', 'skill', 'hook', 'mcp', 'policy'] as const;
export const EVENTOS_DE_HOOK = ['before-tool', 'after-tool', 'prompt-submit', 'session-start', 'session-end'] as const;
export const AMBIENTES = ['claude-code', 'copilot', 'agents-md', 'gemini-cli', 'cursor'] as const;
/**
 * Nomes que apontam para um ambiente existente (ADR-0055): Codex e Cursor leem o AGENTS.md, então `--environments
 * codex` liga `agents-md`; `cursor` liga `agents-md` e `cursor` (guarda de ferramentas).
 */
export const APELIDOS_DE_AMBIENTE: Readonly<Record<string, readonly (typeof AMBIENTES)[number][]>> = {
  codex: ['agents-md'],
  // O Cursor lê o AGENTS.md e tem guarda própria (ADR-0073): liga os dois.
  cursor: ['agents-md', 'cursor'],
  gemini: ['gemini-cli'],
};
/** Ambientes que o `init` liga sozinho; `agents-md` (ADR-0038) e `gemini-cli` (ADR-0055) são opt-in. */
export const AMBIENTES_PADRAO = ['claude-code', 'copilot'] as const;

/** Definições de componente, comando e permissões; o lockfile reusa para o retrato do que foi aprovado. */
/** Assinante Sigstore esperado (manifesto) ou conferido (lockfile): workflow do GitHub Actions do repositório (ADR-0035). */
export const ASSINATURA_DO_PACOTE = {
  type: 'object',
  additionalProperties: false,
  // Por workflow (identidade + emissor, com raiz privada opcional) ou só por chave da empresa (ADR-0050).
  anyOf: [
    { required: ['identity', 'issuer'] },
    { required: ['trustRoot'], not: { anyOf: [{ required: ['identity'] }, { required: ['issuer'] }] } },
  ],
  properties: {
    identity: {
      type: 'string',
      maxLength: LIMITES.texto,
      pattern: `^(?:https://${PADRAO_HOST_DO_MANIFESTO}/${PADRAO_LOGIN}/${PADRAO_REPO}/\\.github/workflows/[A-Za-z0-9._-]+\\.ya?ml@refs/(?:tags|heads)/[A-Za-z0-9._/-]+|key:[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?)$`,
    },
    issuer: {
      type: 'string',
      maxLength: 240,
      pattern: `^(?:https://token\\.actions\\.githubusercontent\\.com|https://${PADRAO_HOST_DO_MANIFESTO}/_services/token|key)$`,
    },
    trustRoot: { type: 'string', pattern: '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$' },
  },
} as const;

export const DEFS_DO_COMPONENTE = {
  command: {
    type: 'object',
    additionalProperties: false,
    required: ['program'],
    properties: {
      program: { type: 'string', maxLength: 64, pattern: '^[a-z0-9][a-z0-9._-]*$' },
      arguments: { type: 'array', items: texto, maxItems: LIMITES.arguments },
    },
  },
  permissions: {
    type: 'object',
    additionalProperties: false,
    properties: {
      read: lista(glob),
      write: lista(glob),
      execute: lista({ $ref: '#/$defs/command' }),
      network: lista({
        type: 'string',
        maxLength: 253,
        pattern: '^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$',
      }),
      secrets: lista({ type: 'string', pattern: '^[A-Z_][A-Z0-9_]{0,63}$' }),
      configureEnvironment: lista({ enum: ARQUIVOS_DE_AMBIENTE }),
    },
  },
  componente: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'type', 'file'],
    properties: {
      id: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,63}$' },
      type: { enum: TIPOS_DE_COMPONENTE },
      file: caminho,
      description: { type: 'string', minLength: 1, maxLength: LIMITES.description },
      event: { enum: EVENTOS_DE_HOOK },
      command: { $ref: '#/$defs/command' },
      permissions: { $ref: '#/$defs/permissions' },
    },
    // Campos por tipo, com anyOf em vez de if/then (o Biome recusa propriedade `then` em objeto).
    allOf: [
      {
        anyOf: [
          { properties: { type: { const: 'hook' } }, required: ['event', 'command'] },
          { properties: { type: { not: { const: 'hook' } } }, not: { required: ['event'] } },
        ],
      },
      {
        anyOf: [
          {
            properties: {
              type: { enum: ['hook', 'mcp'] },
              permissions: {
                required: ['configureEnvironment'],
                properties: { configureEnvironment: { minItems: 1 } },
              },
            },
            required: ['command', 'permissions'],
          },
          {
            properties: { type: { enum: ['instruction', 'agent', 'skill', 'policy'] } },
            not: { required: ['command'] },
          },
        ],
      },
    ],
  },
} as const;

export const SCHEMA_DO_MANIFESTO = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: ID_DO_SCHEMA,
  title: 'Manifesto de pacote do ezproof (v0)',
  type: 'object',
  additionalProperties: false,
  required: ['manifestVersion', 'name', 'version', 'description', 'license', 'repository', 'components'],
  properties: {
    $schema: { type: 'string', maxLength: LIMITES.texto, pattern: '^https://' },
    manifestVersion: { const: 0 },
    name: { type: 'string', maxLength: 104, pattern: `^${PADRAO_LOGIN}/${PADRAO_PACOTE}$` },
    version: { type: 'string', maxLength: 64, pattern: `^${SEMVER}${PRERELEASE}$` },
    description: { type: 'string', minLength: 1, maxLength: LIMITES.description },
    license: {
      type: 'string',
      maxLength: 128,
      pattern: '^[A-Za-z0-9.+-]+(?: (?:AND|OR|WITH) [A-Za-z0-9.+-]+)*$',
    },
    repository: {
      type: 'string',
      maxLength: 220,
      pattern: `^https://${PADRAO_HOST_DO_MANIFESTO}/${PADRAO_LOGIN}/${PADRAO_REPO}$`,
    },
    signature: ASSINATURA_DO_PACOTE,
    compatibility: {
      type: 'object',
      additionalProperties: false,
      properties: {
        harness: { type: 'string', maxLength: 64, pattern: `^${COMPARADOR}(?: ${COMPARADOR})?$` },
        environments: { type: 'array', items: { enum: AMBIENTES }, minItems: 1, uniqueItems: true },
      },
    },
    components: {
      type: 'array',
      minItems: 1,
      maxItems: LIMITES.components,
      items: { $ref: '#/$defs/componente' },
    },
  },
  $defs: DEFS_DO_COMPONENTE,
} as const;
