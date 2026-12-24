// Schema do evento de auditoria v0 (docs/specs/auditoria-e-evidencias.md). Fonte única: o arquivo
// schemas/audit-event.v0.schema.json é gerado daqui (`npm run schemas`) e um teste confere os dois.
// Todo `pattern` roda sobre texto não confiável: só expressões lineares.
import { NOME_DE_PACOTE, ORIGEM_GITHUB, ORIGEM_LOCAL } from '../configuracao/schema.js';
import { ENTRADA_DE_APROVACAO, ID_DE_ITEM, PADRAO_HASH } from '../lockfile/schema.js';
import { PRERELEASE, SEMVER } from '../manifesto/schema.js';
import { EFEITOS } from '../policy/schema.js';

export const ID_DO_SCHEMA_DO_EVENTO =
  'https://raw.githubusercontent.com/EduCarvalhoO/ezproof/main/schemas/audit-event.v0.schema.json';

export { ENTRADA_DE_APROVACAO, ID_DE_ITEM };

export const LIMITES_DA_AUDITORIA = {
  /** Uma linha do JSONL, em bytes UTF-8. A ficha de mudança (ADR-0068) é o evento maior: até 400 arquivos e 20 itens de board. */
  bytesDaLinha: 128 * 1024,
  /** Linha dos demais tipos de evento: só a ficha (`change`) pode passar de 16 KiB. */
  bytesDaLinhaPadrao: 16 * 1024,
  profundidade: 8,
  itensPorLista: 200,
  arguments: 30,
  detail: 200,
} as const;

export const TIPOS_DE_EVENTO = [
  'operation',
  'policy-decision',
  'approval',
  'owner-change',
  'verification',
  'step',
  'tool-denied',
  'board-connected',
  'change',
] as const;
export const RESULTADOS = ['requested', 'executed', 'verified', 'failed', 'skipped'] as const;
export const TIPOS_DE_ATOR = ['human', 'agent', 'ci'] as const;
/** Motivo por código: mensagem de erro crua (git, npm) nunca entra no evento (I1). */
export const CODIGOS_DO_MOTIVO = [
  'skipped-by-user',
  'no-package-json',
  'tool-missing',
  'git-unavailable',
  'network-unavailable',
  'validation-rejected',
  'policy-denied',
  'approval-pending',
  'local-conflict',
  'timeout',
  'command-failed',
  'internal-error',
] as const;
export const COMANDOS_DA_CLI = [
  'init',
  'add',
  'remove',
  'update',
  'list',
  'plan',
  'apply',
  'validate',
  'doctor',
  'audit',
] as const;
/** Nível de enforcement da evidência (ADR-0016): o log local nunca passa de `so-pedido` sozinho. */
export const NIVEIS_DE_EVIDENCIA = ['environment', 'external-validator', 'requested-only'] as const;
export const ETAPAS = ['E0', 'E1', 'E2', 'E3', 'E4', 'E5', 'G0', 'G1', 'G2', 'G3'] as const;
/** Modos do workflow (ADR-0043): leve, médio e complexo. */
export const MODOS_DE_WORKFLOW = ['light', 'medium', 'complex'] as const;
/** Regras do `workflow analyze` (ADR-0055), gravadas na ficha de mudança por nome, nunca com a mensagem. */
export const REGRAS_DA_ANALISE = [
  'plano-fora-do-diff',
  'criterio-sem-arquivo',
  'arquivo-fora-do-plano',
  'fora-de-escopo',
  'criterio-sem-teste',
  'teste-fora-do-diff',
  'tarefa-aberta',
  'tarefa-sem-mudanca',
  'criterio-desconhecido',
  'principio-desconhecido',
] as const;
/** Quem gravou a ficha: o comando `workflow analyze --record` ou o registro do G3 (ADR-0068). */
export const ORIGENS_DA_FICHA = ['analyze', 'g3'] as const;
export const STATUS_DE_ARQUIVO = ['A', 'M', 'D'] as const;
export const BOARDS_DA_FICHA = ['azure-devops', 'jira'] as const;
export const FONTES_DE_CONSUMO = ['measured-by-environment', 'estimated', 'unavailable'] as const;
export const FONTES_DO_CUSTO = ['reported-by-environment', 'estimated'] as const;

/** Texto vindo de fora (modelo, agente, item, nome da verificação): curto e sem espaço. */
export const IDENTIFICADOR = { type: 'string', pattern: '^[a-z0-9][a-z0-9._/-]{0,63}$' } as const;
const INSTANTE = {
  type: 'string',
  pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\\.[0-9]{3}Z$',
} as const;
const HASH = { type: 'string', pattern: PADRAO_HASH } as const;
const COMMIT = { type: 'string', pattern: '^(?:[0-9a-f]{40}|[0-9a-f]{64})$' } as const;
/** Caminho de arquivo do projeto, ou `sha256:<hex>` do caminho (relatório com --redact-paths; ADR-0068). */
const CAMINHO = { type: 'string', minLength: 1, maxLength: 300 } as const;
const LISTA_DE_CAMINHOS = { type: 'array', maxItems: 200, items: CAMINHO } as const;
const URL_HTTPS = { type: 'string', maxLength: 300, pattern: '^https://[^\\s/@]+/[^\\s]{0,250}$' } as const;
const INTEIRO = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER } as const;
const ITEM_DE_BOARD = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'board', 'url', 'kind', 'title', 'status', 'history', 'capturedAt'],
  properties: {
    id: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$' },
    board: { enum: BOARDS_DA_FICHA },
    url: URL_HTTPS,
    kind: { type: 'string', minLength: 1, maxLength: 40 },
    title: { type: 'string', minLength: 1, maxLength: 200 },
    status: { type: 'string', minLength: 1, maxLength: 60 },
    summary: { type: 'string', maxLength: 300 },
    history: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['status', 'at'],
        properties: { status: { type: 'string', minLength: 1, maxLength: 60 }, at: INSTANTE },
      },
    },
    capturedAt: INSTANTE,
  },
} as const;
const DADOS: Record<(typeof TIPOS_DE_EVENTO)[number], object> = {
  operation: {
    type: 'object',
    additionalProperties: false,
    required: ['command', 'dryRun', 'packages'],
    properties: {
      command: { enum: COMANDOS_DA_CLI },
      dryRun: { type: 'boolean' },
      sealed: {
        type: 'array',
        maxItems: LIMITES_DA_AUDITORIA.itensPorLista,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['file', 'hash'],
          properties: {
            file: { type: 'string', pattern: '^\\d{4}-\\d{2}(?:\\.[1-9]\\d{0,3})?\\.jsonl$' },
            hash: HASH,
          },
        },
      },
      packages: {
        type: 'array',
        maxItems: LIMITES_DA_AUDITORIA.itensPorLista,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['key'],
          properties: {
            key: NOME_DE_PACOTE,
            version: { type: 'string', maxLength: 64, pattern: `^${SEMVER}${PRERELEASE}$` },
            commit: COMMIT,
          },
        },
      },
    },
  },
  'policy-decision': {
    type: 'object',
    additionalProperties: false,
    required: ['package', 'effect', 'items'],
    properties: {
      package: NOME_DE_PACOTE,
      commit: COMMIT,
      effect: { enum: [...EFEITOS, 'free'] },
      items: {
        type: 'array',
        maxItems: LIMITES_DA_AUDITORIA.itensPorLista,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'level', 'rule'],
          properties: {
            id: ID_DE_ITEM,
            level: { enum: ['core', 'organization', 'project', 'package'] },
            rule: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,63}$' },
          },
        },
      },
    },
  },
  /** Recusa de uma ferramenta pela policy (ADR-0062): sem o valor dos parâmetros, que pode ser segredo. */
  'tool-denied': {
    type: 'object',
    additionalProperties: false,
    required: ['origin', 'tool', 'effect', 'rules'],
    properties: {
      origin: { enum: ['hook', 'mcp'] },
      /** Qual IA fez a chamada (ADR-0072); ausente nos eventos antigos, que são do Claude Code. */
      environment: { enum: ['claude-code', 'copilot', 'cursor', 'gemini-cli'] },
      tool: { type: 'string', pattern: '^[A-Za-z0-9_.-]{1,64}$' },
      effect: { enum: ['require-approval', 'deny'] },
      rules: {
        type: 'array',
        maxItems: 50,
        items: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,63}$' },
      },
    },
  },
  /** Board da empresa conectado por uma pessoa (ADR-0064): sem token nem nome de variável, só o que o painel mostra. */
  'board-connected': {
    type: 'object',
    additionalProperties: false,
    required: ['board', 'organization'],
    properties: {
      board: { enum: ['azure-devops', 'jira'] },
      organization: { type: 'string', minLength: 1, maxLength: 120 },
      project: { type: 'string', minLength: 1, maxLength: 80 },
    },
  },
  /**
   * Ficha de mudança (ADR-0068): um registro por mudança entregue, ligado ao commit exato. Sem código, diff nem mensagem
   * de commit. Os caminhos entram no hash do evento pelo hash deles (`hashDoEvento`), então o relatório pode ocultá-los
   * sem quebrar a corrente.
   */
  change: {
    type: 'object',
    additionalProperties: false,
    required: [
      'item',
      'trigger',
      'baseRef',
      'baseCommit',
      'headCommit',
      'headTree',
      'dirtyFiles',
      'commits',
      'files',
      'planned',
      'findings',
      'links',
    ],
    properties: {
      item: IDENTIFICADOR,
      trigger: { enum: ORIGENS_DA_FICHA },
      baseRef: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$' },
      baseCommit: COMMIT,
      headCommit: COMMIT,
      headTree: COMMIT,
      /** Arquivos com mudança não commitada ou não rastreados quando a ficha foi gravada (0 = a ficha cobre tudo). */
      dirtyFiles: INTEIRO,
      commits: {
        type: 'object',
        additionalProperties: false,
        required: ['total', 'items'],
        properties: {
          total: INTEIRO,
          items: {
            type: 'array',
            maxItems: 200,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['hash', 'author', 'at'],
              // Só o nome declarado do autor (identidade Git, nunca autoriza); e-mail e mensagem não entram.
              properties: {
                hash: COMMIT,
                author: { type: 'string', minLength: 1, maxLength: 100 },
                /** sha256 do e-mail do autor em minúsculas: só serve para comparar com o aprovador; o e-mail não entra. */
                authorKey: HASH,
                at: INSTANTE,
              },
            },
          },
        },
      },
      files: {
        type: 'object',
        additionalProperties: false,
        required: ['total', 'added', 'deleted', 'digest', 'items'],
        properties: {
          /** Total real de arquivos; `items` guarda até 400 (`total > items` = lista parcial, `digest` cobre todos). */
          total: INTEIRO,
          added: INTEIRO,
          deleted: INTEIRO,
          digest: HASH,
          items: {
            type: 'array',
            maxItems: 400,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['path', 'status', 'added', 'deleted', 'inPlan'],
              properties: {
                path: CAMINHO,
                status: { enum: STATUS_DE_ARQUIVO },
                added: INTEIRO,
                deleted: INTEIRO,
                binary: { type: 'boolean' },
                /** Identificador do conteúdo no Git (blob) do arquivo no `headCommit`; ausente se apagado. */
                blob: COMMIT,
                inPlan: { type: 'boolean' },
              },
            },
          },
        },
      },
      planned: LISTA_DE_CAMINHOS,
      findings: {
        type: 'array',
        maxItems: 100,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['rule', 'severity', 'paths'],
          properties: {
            rule: { enum: REGRAS_DA_ANALISE },
            severity: { enum: ['erro', 'aviso'] },
            paths: { type: 'array', maxItems: 20, items: CAMINHO },
          },
        },
      },
      /** Ausente quando o item não tem spec, plano e tarefas (a ficha existe e o relatório diz "sem spec"). */
      spec: {
        type: 'object',
        additionalProperties: false,
        required: ['spec', 'plan', 'tasks', 'criteria'],
        properties: { spec: HASH, plan: HASH, tasks: HASH, criteria: INTEIRO },
      },
      /** Quanto foi cortado para a linha caber no limite de bytes (a ficha nunca é recusada por tamanho). */
      omitted: {
        type: 'object',
        additionalProperties: false,
        properties: { planned: INTEIRO, findings: INTEIRO, commits: INTEIRO, files: INTEIRO, links: INTEIRO },
      },
      /** Números de sequência dos eventos já no log que dizem respeito a este `headCommit`. */
      links: {
        type: 'object',
        additionalProperties: false,
        required: ['verifications', 'reviews'],
        properties: {
          verifications: { type: 'array', maxItems: 100, items: INTEIRO },
          reviews: { type: 'array', maxItems: 100, items: INTEIRO },
        },
      },
      /** Informado pelo CI ou pela pessoa; o núcleo não chama a rede. */
      pr: {
        type: 'object',
        additionalProperties: false,
        required: ['url'],
        properties: { url: URL_HTTPS, number: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER } },
      },
      approval: {
        type: 'object',
        additionalProperties: false,
        required: ['seq', 'headCommit'],
        properties: { seq: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER }, headCommit: COMMIT },
      },
      /** Fotografia dos itens do board, tirada na máquina da pessoa (ADR-0064): cópia daquele momento. */
      boardItems: { type: 'array', maxItems: 20, items: ITEM_DE_BOARD },
    },
  },
  approval: {
    type: 'object',
    additionalProperties: false,
    required: ['package', 'entries'],
    properties: {
      package: NOME_DE_PACOTE,
      commit: COMMIT,
      entries: {
        type: 'array',
        minItems: 1,
        maxItems: LIMITES_DA_AUDITORIA.itensPorLista,
        items: ENTRADA_DE_APROVACAO,
      },
    },
  },
  'owner-change': {
    type: 'object',
    additionalProperties: false,
    required: ['package', 'oldSource', 'newSource'],
    properties: {
      package: NOME_DE_PACOTE,
      oldSource: { anyOf: [ORIGEM_GITHUB, ORIGEM_LOCAL] },
      newSource: { anyOf: [ORIGEM_GITHUB, ORIGEM_LOCAL] },
    },
  },
  verification: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'level'],
    properties: {
      name: IDENTIFICADOR,
      command: {
        type: 'object',
        additionalProperties: false,
        required: ['program', 'arguments'],
        properties: {
          program: { type: 'string', pattern: '^[a-z0-9][a-z0-9._-]{0,63}$' },
          arguments: {
            type: 'array',
            maxItems: LIMITES_DA_AUDITORIA.arguments,
            items: { type: 'string', maxLength: 200 },
          },
        },
      },
      exitCode: { type: 'integer', minimum: -255, maximum: 255 },
      outputHash: HASH,
      durationMs: INTEIRO,
      level: { enum: NIVEIS_DE_EVIDENCIA },
      /** Commit em que a verificação rodou (opcional; quem grava a verificação, em geral o CI, informa). */
      commit: COMMIT,
      ciRun: { type: 'string', pattern: '^[0-9]{1,20}$' },
    },
  },
  step: {
    type: 'object',
    additionalProperties: false,
    required: ['item', 'step', 'agent', 'cycle', 'round', 'start', 'end'],
    properties: {
      item: IDENTIFICADOR,
      step: { enum: ETAPAS },
      agent: IDENTIFICADOR,
      /** Modo escolhido pela pessoa; só no primeiro evento do item (ADR-0043). */
      mode: { enum: MODOS_DE_WORKFLOW },
      /** Modo que o agente sugeriu, para medir quando a pessoa divergiu. */
      suggestedMode: { enum: MODOS_DE_WORKFLOW },
      /**
       * Canal da aprovação humana de G1/G3: clique na IDE (MCP elicitation, ADR-0045) ou terminal interativo com
       * confirmação digitada (ADR-0048). Ausente = evento anterior à Sprint 30.
       */
      channel: { enum: ['mcp-elicitation', 'cli-tty', 'webauthn'] },
      /** Assinatura WebAuthn do gate (ADR-0051): conferível offline com `.harness/approver-keys.json`. */
      keyApproval: {
        type: 'object',
        additionalProperties: false,
        required: ['keyId', 'owner', 'credentialId', 'authenticatorData', 'clientDataJSON', 'signature'],
        properties: {
          keyId: { type: 'string', pattern: '^[a-z0-9][a-z0-9._-]{0,63}$' },
          owner: { type: 'string', minLength: 3, maxLength: 320 },
          credentialId: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,1400}$' },
          authenticatorData: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,4000}$' },
          clientDataJSON: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,4000}$' },
          signature: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,4000}$' },
        },
      },
      /** Commit do HEAD quando o gate G2/G3 foi registrado (ADR-0068); só em projeto com hub. */
      headCommit: COMMIT,
      cycle: { type: 'integer', minimum: 0, maximum: 99 },
      round: { type: 'integer', minimum: 0, maximum: 99 },
      start: INSTANTE,
      end: INSTANTE,
      usage: {
        type: 'object',
        additionalProperties: false,
        required: ['source'],
        properties: {
          source: { enum: FONTES_DE_CONSUMO },
          model: IDENTIFICADOR,
          agent: IDENTIFICADOR,
          inputTokens: INTEIRO,
          outputTokens: INTEIRO,
          cacheReadTokens: INTEIRO,
          cacheWriteTokens: INTEIRO,
          costMicroUsd: INTEIRO,
          costSource: { enum: FONTES_DO_CUSTO },
        },
      },
    },
  },
};

export const SCHEMA_DO_EVENTO = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: ID_DO_SCHEMA_DO_EVENTO,
  title: 'Evento de auditoria do ezproof (v0), uma linha do JSONL',
  type: 'object',
  additionalProperties: false,
  required: ['eventVersion', 'seq', 'at', 'type', 'actor', 'harness', 'result', 'data', 'previous', 'hash'],
  properties: {
    eventVersion: { const: 0 },
    seq: { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
    at: INSTANTE,
    type: { enum: TIPOS_DE_EVENTO },
    actor: {
      type: 'object',
      additionalProperties: false,
      required: ['type', 'id'],
      properties: {
        type: { enum: TIPOS_DE_ATOR },
        // Identidade Git (nome ou e-mail), autodeclarada: nunca usada para autorizar.
        id: { type: 'string', minLength: 1, maxLength: 100 },
      },
    },
    harness: { type: 'string', maxLength: 64, pattern: `^${SEMVER}${PRERELEASE}$` },
    result: { enum: RESULTADOS },
    reasonCode: { enum: CODIGOS_DO_MOTIVO },
    detail: { type: 'string', maxLength: LIMITES_DA_AUDITORIA.detail },
    data: { type: 'object' },
    previous: { anyOf: [{ type: 'null' }, HASH] },
    hash: HASH,
  },
  // `then` é palavra-chave do JSON Schema (if/then); montada por entrada para não parecer um thenable.
  allOf: TIPOS_DE_EVENTO.map((tipo) =>
    Object.fromEntries([
      ['if', { properties: { type: { const: tipo } }, required: ['type'] }],
      ['then', { properties: { data: { $ref: `#/$defs/${tipo}` } } }],
    ]),
  ),
  $defs: DADOS,
} as const;
