// Schema da configuração do projeto v0 (docs/specs/configuracao-e-lockfile.md). Fonte única: o arquivo
// schemas/config.v0.schema.json é gerado daqui (`npm run schemas`) e um teste confere os dois.
// Todo `pattern` roda sobre texto não confiável: só expressões lineares.
import {
  AMBIENTES,
  CARACTERES_DE_CAMINHO,
  COMPARADOR,
  LIMITES,
  LIMITES_AJUSTAVEIS,
  PADRAO_LOGIN,
  PADRAO_PACOTE,
  PADRAO_REPO,
} from '../manifesto/schema.js';
import { MODOS_DE_BLOQUEIO } from '../seguranca/scan.js';
import { NIVEIS_DE_CONFIANCA } from './confianca.js';
import { PADRAO_HOST, TIPOS_DE_HOST } from './hosts.js';
import { TIPOS_DE_RAIZ } from './raizes.js';

export const ID_DO_SCHEMA_DA_CONFIGURACAO =
  'https://raw.githubusercontent.com/EduCarvalhoO/ezproof/main/schemas/config.v0.schema.json';

/** Nome de pacote `<login>/<pacote>`, igual ao do manifesto. */
export const NOME_DE_PACOTE = {
  type: 'string',
  maxLength: 104,
  pattern: `^${PADRAO_LOGIN}/${PADRAO_PACOTE}$`,
} as const;
/**
 * Repositório Git na forma do `repository` do manifesto: o github.com ou um host confiável declarado em `trustedHosts`
 * (ADR-0050); o host é conferido na validação semântica.
 */
export const ORIGEM_GITHUB = {
  type: 'string',
  maxLength: 220,
  pattern: `^https://${PADRAO_HOST}/${PADRAO_LOGIN}/${PADRAO_REPO}$`,
} as const;
/** Nome de raiz de confiança: minúsculas, dígitos e hífen. */
export const NOME_DE_RAIZ = { type: 'string', pattern: '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$' } as const;
/** `local:<caminho relativo>`; as regras de segmento ficam na validação semântica. */
export const ORIGEM_LOCAL = {
  type: 'string',
  maxLength: LIMITES.caminho + 6,
  pattern: `^local:${CARACTERES_DE_CAMINHO.slice(1)}`,
} as const;

export const SCHEMA_DA_CONFIGURACAO = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: ID_DO_SCHEMA_DA_CONFIGURACAO,
  title: 'Configuração do projeto do ezproof (v0)',
  type: 'object',
  additionalProperties: false,
  required: ['configVersion', 'environments'],
  properties: {
    $schema: { type: 'string', maxLength: LIMITES.texto, pattern: '^https://' },
    configVersion: { const: 0 },
    environments: { type: 'array', items: { enum: AMBIENTES }, minItems: 1, uniqueItems: true },
    allowedSources: {
      type: 'array',
      items: ORIGEM_GITHUB,
      maxItems: LIMITES.allowedSources,
      uniqueItems: true,
    },
    packages: {
      type: 'object',
      maxProperties: LIMITES.pacotesNoProjeto,
      propertyNames: NOME_DE_PACOTE,
      additionalProperties: {
        type: 'object',
        additionalProperties: false,
        required: ['source'],
        properties: {
          source: { anyOf: [ORIGEM_GITHUB, ORIGEM_LOCAL] },
          version: { type: 'string', maxLength: 64, pattern: `^${COMPARADOR}(?: ${COMPARADOR})?$` },
        },
      },
    },
    organizationPolicy: NOME_DE_PACOTE,
    // Nível mínimo de confiança dos pacotes do GitHub (ADR-0034); pacote local sempre passa.
    minTrust: { enum: NIVEIS_DE_CONFIANCA },
    // Atualização automática (ADR-0052): `official` atualiza no início da sessão só pacote oficial, assinado e sem
    // permissão nova, dentro do intervalo pedido; o lockfile e os arquivos mudam no Git e vão para PR como sempre.
    autoUpdate: { enum: ['off', 'notify', 'official'] },
    // Ficha de mudança (ADR-0068, ADR-0069): `auto` grava a ficha sozinho quando uma pessoa aprova o G3, mesmo sem hub.
    // O `init` liga em projeto novo; projeto que já existe liga quando todo o time tiver um ezproof que lê o evento `change`.
    changeRecord: { enum: ['auto', 'manual'] },
    // Quem aprova a aprovação própria no PR (docs/specs/auditoria-e-evidencias.md): login ou `@org/time`.
    // O job da F4 lê esta lista da branch base, nunca da head.
    approvers: {
      type: 'array',
      maxItems: 50,
      uniqueItems: true,
      items: {
        type: 'string',
        maxLength: 141,
        pattern: `^(?:${PADRAO_LOGIN}|@${PADRAO_LOGIN}/[a-z0-9][a-z0-9._-]{0,99})$`,
      },
    },
    // Exportação opt-in de telemetria (ADR-0029). Sem este campo, o harness nunca abre conexão de rede para isso.
    // O segredo nunca fica aqui: `tokenVariable` é só o NOME da variável de ambiente com o cabeçalho Authorization.
    telemetry: {
      type: 'object',
      additionalProperties: false,
      required: ['endpoint'],
      properties: {
        endpoint: { type: 'string', maxLength: 200, pattern: '^https?://[^\\s/?#@]+(?:/[^\\s?#]*)?$' },
        tokenVariable: {
          type: 'string',
          maxLength: 64,
          pattern: '^(?:LANGFUSE|HARNESS_TELEMETRIA)_[A-Z0-9_]{1,50}$',
        },
      },
    },
    // Varredura de conteúdo dos pacotes (ADR-0038). Sem este campo o scan só avisa; com ele, achado igual ou mais
    // grave que o nível dado tranca plan/apply/update e o `validate --ci`.
    scan: {
      type: 'object',
      additionalProperties: false,
      properties: { blockFrom: { enum: MODOS_DE_BLOQUEIO } },
    },
    // Catálogo assinado de pacotes (ADR-0039): repositório Git com `catalogo.json` e o bundle Sigstore, assinado pelo
    // workflow indicado. O `search` só aceita o catálogo se a assinatura confere com este repositório e este workflow.
    catalog: {
      type: 'object',
      additionalProperties: false,
      required: ['repository'],
      // Assinado por workflow (ID do repositório + arquivo do workflow) ou por uma raiz de chave da empresa.
      anyOf: [{ required: ['repositoryId', 'workflow'] }, { required: ['trustRoot'] }],
      properties: {
        repository: ORIGEM_GITHUB,
        // ID numérico imutável do repositório (GitHub `databaseId`), que o certificado Sigstore carrega: renomear ou
        // recriar o repositório com o mesmo nome não herda a confiança.
        repositoryId: { type: 'string', pattern: '^[1-9][0-9]{0,19}$' },
        workflow: { type: 'string', pattern: '^[A-Za-z0-9._-]{1,100}\\.ya?ml$' },
        // Piso de versão: o `search` recusa um catálogo de tag menor (defesa contra voltar a uma versão antiga assinada).
        minVersion: { type: 'string', pattern: '^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)$' },
        // Raiz de chave da empresa que assina o catálogo (ADR-0050), no lugar do workflow do GitHub público.
        trustRoot: NOME_DE_RAIZ,
      },
    },
    // Hosts Git além do github.com (ADR-0050): GitHub Enterprise Server ou espelho interno. Sem isto, só github.com.
    trustedHosts: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['host', 'kind'],
        properties: {
          host: { type: 'string', maxLength: 200, pattern: `^${PADRAO_HOST}$` },
          kind: { enum: TIPOS_DE_HOST },
          mirrorOf: { type: 'string', maxLength: 200, pattern: `^${PADRAO_HOST}$` },
        },
      },
    },
    // Raízes de confiança da assinatura além do Sigstore público (ADR-0050).
    trustRoots: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'kind', 'file'],
        properties: {
          name: NOME_DE_RAIZ,
          kind: { enum: TIPOS_DE_RAIZ },
          file: { type: 'string', maxLength: 200, pattern: '^\\.harness/trust/[A-Za-z0-9._-]{1,100}$' },
          owners: {
            type: 'array',
            maxItems: 50,
            uniqueItems: true,
            items: { type: 'string', maxLength: 260, pattern: `^https://${PADRAO_HOST}/${PADRAO_LOGIN}$` },
          },
        },
      },
    },
    // `false` desliga o Sigstore público: só as raízes de `trustRoots` valem (empresa com repositório privado).
    publicSigstore: { type: 'boolean' },
    limits: {
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(LIMITES_AJUSTAVEIS.map((nome) => [nome, { type: 'integer', minimum: 1 }])),
    },
  },
} as const;
