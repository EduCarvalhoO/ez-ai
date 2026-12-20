// Validação do manifesto de pacote v0 (docs/specs/manifesto-de-pacote.md): bytes → JSON seguro → schema →
// regras semânticas → objeto tipado montado campo a campo. Sem I/O: recebe o texto já lido.
import type { IdentidadeAssinante } from '../assinatura/assinatura.js';
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import type { ErroDeContrato, Resultado } from '../contratos/resultado.js';
import { criarValidador, type ValidarContraSchema } from '../contratos/validar-schema.js';
import { DESTINOS_PROTEGIDOS, globsSeCruzam, problemaNoCaminho } from './caminhos.js';
import { type Comando, problemaNoComando } from './comandos.js';
import {
  type AMBIENTES,
  type ARQUIVOS_DE_AMBIENTE,
  type EVENTOS_DE_HOOK,
  LIMITES,
  SCHEMA_DO_MANIFESTO,
  type TIPOS_DE_COMPONENTE,
} from './schema.js';

export type TipoDeComponente = (typeof TIPOS_DE_COMPONENTE)[number];
export type EventoDeHook = (typeof EVENTOS_DE_HOOK)[number];
export type Ambiente = (typeof AMBIENTES)[number];
export type ArquivoDeAmbiente = (typeof ARQUIVOS_DE_AMBIENTE)[number];
export type { Comando } from './comandos.js';

/** Permissões declaradas de um componente (D4). Lista ausente = nada. */
export interface Permissoes {
  readonly read: readonly string[];
  readonly write: readonly string[];
  readonly execute: readonly Comando[];
  readonly network: readonly string[];
  readonly secrets: readonly string[];
  readonly configureEnvironment: readonly ArquivoDeAmbiente[];
}

export interface Componente {
  readonly id: string;
  readonly type: TipoDeComponente;
  readonly file: string;
  readonly description?: string;
  readonly event?: EventoDeHook;
  readonly command?: Comando;
  readonly permissions: Permissoes;
}

export interface Manifesto {
  readonly manifestVersion: 0;
  /** `<login>/<pacote>` (ADR-0017). */
  readonly name: string;
  readonly login: string;
  readonly package: string;
  readonly version: string;
  readonly description: string;
  readonly license: string;
  readonly repository: string;
  /** Autodeclarada: não prova nada até a verificação Sigstore da F7. */
  /**
   * Assinante declarado. Por workflow: `identity` + `issuer` (e `trustRoot` quando é um Sigstore privado). Por chave da
   * empresa: só `trustRoot`; a leitura normaliza para `identity` `key:<raiz>` e `issuer` `key` (ADR-0050).
   */
  readonly signature?: IdentidadeAssinante;
  readonly compatibility?: { readonly harness?: string; readonly environments?: readonly Ambiente[] };
  readonly components: readonly Componente[];
}

const validarSchema = criarValidador(SCHEMA_DO_MANIFESTO);

// Caracteres de controle, de formato (bidi, largura zero, tags Unicode) e separadores de linha (T5).
// Também ignoráveis por padrão (seletores de variação, CGJ), uso privado, não atribuídos e brancos que parecem letra.
const INVISIVEL =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Co}\p{Cn}\u2800\u3164\u115F\u1160\uFFA0]/u;
const HOSTS_INTERNOS =
  /(?:^|\.)(?:localhost|local|internal|localdomain|home\.arpa|lan|corp|home|intranet|svc|nip\.io|sslip\.io|localtest\.me)$/;
const SEGREDOS_PROIBIDOS = new Set([
  'PATH',
  'HOME',
  'SHELL',
  'ENV',
  'BASH_ENV',
  'PROMPT_COMMAND',
  'NODE_OPTIONS',
  'NODE_PATH',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
  'LD_AUDIT',
  'PYTHONPATH',
  'PYTHONSTARTUP',
  'PERL5OPT',
  'PERL5LIB',
  'RUBYOPT',
  'COMSPEC',
  'PATHEXT',
  'PYTHONHOME',
  'JAVA_TOOL_OPTIONS',
  '_JAVA_OPTIONS',
  'JDK_JAVA_OPTIONS',
  'ELECTRON_RUN_AS_NODE',
]);
const PREFIXOS_DE_SEGREDO_PROIBIDOS = ['DYLD_', 'GIT_', 'NPM_CONFIG_'];

type Json = Record<string, unknown>;

/**
 * O caminho comum de todo contrato JSON (manifesto, lockfile, policy, config): JSON seguro com limites, schema,
 * caracteres invisíveis e, só se tudo passou, as regras semânticas sobre o valor montado.
 */
export function lerEValidar<T>(
  texto: string,
  bytes: number,
  validarSchema: ValidarContraSchema,
  montar: (dado: Json) => { readonly valor: T; readonly semanticos: readonly ErroDeContrato[] },
): Resultado<T> {
  const lido = lerJsonSeguro(texto, { bytes, profundidade: LIMITES.profundidadeDoJson });
  if (!lido.ok) return lido;
  const erros: ErroDeContrato[] = [...validarSchema(lido.valor)];
  procurarInvisiveis(lido.valor, '', erros);
  if (erros.length > 0) return { ok: false, erros };
  const { valor, semanticos } = montar(lido.valor as Json);
  return semanticos.length > 0 ? { ok: false, erros: [...semanticos] } : { ok: true, valor };
}

export function procurarInvisiveis(valor: unknown, caminho: string, erros: ErroDeContrato[]): void {
  if (typeof valor === 'string') {
    if (INVISIVEL.test(valor)) {
      erros.push({
        caminho,
        rule: 'caractere-invisivel',
        mensagem: 'texto com caractere de controle ou invisível (bidi, largura zero, ANSI); remova-o',
      });
    }
  } else if (Array.isArray(valor)) {
    for (const [i, item] of valor.entries()) procurarInvisiveis(item, `${caminho}/${i}`, erros);
  } else if (typeof valor === 'object' && valor !== null) {
    for (const [chave, item] of Object.entries(valor)) {
      // JSON Pointer (RFC 6901): `~` vira `~0` e `/` vira `~1` (`/pacotes/eduardo~1x`).
      procurarInvisiveis(item, `${caminho}/${chave.replaceAll('~', '~0').replaceAll('/', '~1')}`, erros);
    }
  }
}

export function lista<T>(valor: unknown): T[] {
  return Array.isArray(valor) ? [...(valor as T[])] : [];
}

function comandoDe(valor: unknown): Comando {
  const { program: programa, arguments: argumentos } = valor as Json;
  return { program: String(programa), arguments: lista<string>(argumentos).map(String) };
}

function permissoesDe(valor: unknown): Permissoes {
  const p = (valor ?? {}) as Json;
  return {
    read: lista<string>(p.read),
    write: lista<string>(p.write),
    execute: lista<unknown>(p.execute).map(comandoDe),
    network: lista<string>(p.network),
    secrets: lista<string>(p.secrets),
    configureEnvironment: lista<ArquivoDeAmbiente>(p.configureEnvironment),
  };
}

export function componenteDe(valor: unknown): Componente {
  const c = valor as Json;
  return {
    id: String(c.id),
    type: c.type as TipoDeComponente,
    file: String(c.file),
    ...(typeof c.description === 'string' ? { description: c.description } : {}),
    ...(typeof c.event === 'string' ? { event: c.event as EventoDeHook } : {}),
    ...(c.command !== undefined ? { command: comandoDe(c.command) } : {}),
    permissions: permissoesDe(c.permissions),
  };
}

/** Lê o assinante (manifesto ou lockfile), normalizando a forma só-chave. */
export function assinanteDe(a: Json): IdentidadeAssinante {
  const raiz = typeof a.trustRoot === 'string' ? a.trustRoot : undefined;
  if (raiz !== undefined && typeof a.identity !== 'string')
    return { identity: `key:${raiz}`, issuer: 'key', trustRoot: raiz };
  return { identity: String(a.identity), issuer: String(a.issuer), ...(raiz !== undefined ? { trustRoot: raiz } : {}) };
}

function manifestoDe(dado: Json): Manifesto {
  const nome = String(dado.name);
  const [login = '', pacote = ''] = nome.split('/');
  const assinatura = dado.signature as Json | undefined;
  const compat = dado.compatibility as Json | undefined;
  return {
    manifestVersion: 0,
    name: nome,
    login,
    package: pacote,
    version: String(dado.version),
    description: String(dado.description),
    license: String(dado.license),
    repository: String(dado.repository),
    ...(assinatura ? { signature: assinanteDe(assinatura) } : {}),
    ...(compat
      ? {
          compatibility: {
            ...(typeof compat.harness === 'string' ? { harness: compat.harness } : {}),
            ...(compat.environments !== undefined ? { environments: lista<Ambiente>(compat.environments) } : {}),
          },
        }
      : {}),
    components: lista<unknown>(dado.components).map(componenteDe),
  };
}

/** Função que registra um erro; as regras recebem a mesma, para o erro guardar o caminho no arquivo certo. */
export type Falha = (caminho: string, regra: string, mensagem: string) => void;

/** Nome de pacote que não pode virar pasta (nome reservado do Windows ou sufixo `.git`). */
export function problemaNoNomeDoPacote(pacote: string): string | undefined {
  if (/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/.test(pacote) || pacote.endsWith('.git')) {
    return `"${pacote}" não pode virar pasta (nome reservado do Windows ou sufixo .git)`;
  }
  return undefined;
}

/**
 * Separa `https://<host>/<login>/<repo>` (já aceito pelo schema) e confere a forma canônica. O host pode ser o
 * github.com ou outro; se é confiável, decide a configuração (`trustedHosts`, ADR-0050).
 */
export function partesDoRepositorio(url: string): { login: string; repo: string; host: string; problema?: string } {
  const partes = /^https:\/\/([a-z0-9.-]+)\/([a-z0-9-]+)\/([A-Za-z0-9._-]+)$/.exec(url);
  if (!partes) return { login: '', repo: '', host: '', problema: 'use exatamente https://<host>/<login>/<repo>' };
  const [, host = '', login = '', repo = ''] = partes;
  if (repo === '.' || repo === '..') return { login, repo, host, problema: 'nome de repositório inválido' };
  if (repo.toLowerCase().endsWith('.git')) return { login, repo, host, problema: 'use a URL sem o sufixo .git' };
  return { login, repo, host };
}

function regrasSemanticas(m: Manifesto): ErroDeContrato[] {
  const erros: ErroDeContrato[] = [];
  const falha: Falha = (caminho, regra, mensagem) => erros.push({ caminho, rule: regra, mensagem });

  const noNome = problemaNoNomeDoPacote(m.package);
  if (noNome) falha('/name', 'nome-de-pasta', noNome);
  const { login: donoRepo, repo, host, problema } = partesDoRepositorio(m.repository);
  if (donoRepo !== m.login) {
    falha('/repository', 'mesmo-dono', `o repositório precisa ser da conta "${m.login}", dona do pacote (ADR-0017)`);
  }
  if (problema) falha('/repository', 'url-canonica', problema);
  if (
    m.signature &&
    m.signature.trustRoot === undefined &&
    !m.signature.identity.startsWith(`https://${host}/${donoRepo}/${repo}/.github/workflows/`)
  ) {
    falha(
      '/signature/identity',
      'mesmo-repositorio',
      'a identidade de assinatura precisa ser um workflow do próprio repositório do pacote',
    );
  }
  regrasDosComponentes(m.components, '/components', falha);
  return erros;
}

/** Regras semânticas dos componentes, comuns ao manifesto e ao retrato do lockfile. */
export function regrasDosComponentes(componentes: readonly Componente[], raiz: string, falha: Falha): void {
  const ids = new Set<string>();
  componentes.forEach((c, i) => {
    const base = `${raiz}/${i}`;
    if (ids.has(c.id))
      falha(`${base}/id`, 'id-unico', `id "${c.id}" repetido; cada componente precisa de um id próprio`);
    ids.add(c.id);

    const noArquivo = problemaNoCaminho(c.file, false);
    if (noArquivo) falha(`${base}/file`, 'caminho', noArquivo);

    if (c.command) {
      const noComando = problemaNoComando(c.command);
      if (noComando) falha(`${base}/command`, 'command', noComando);
    }
    const p = c.permissions;
    if (c.type === 'policy' && Object.values(p).some((itens) => itens.length > 0)) {
      falha(
        `${base}/permissions`,
        'policy-sem-permissoes',
        'componente policy só restringe: não declara permissões (docs/specs/policy.md)',
      );
    }
    for (const [campo, globs] of [
      ['read', p.read],
      ['write', p.write],
    ] as const) {
      globs.forEach((g, j) => {
        const problema = problemaNoCaminho(g, true);
        if (problema) falha(`${base}/permissions/${campo}/${j}`, 'caminho', problema);
      });
    }
    p.write.forEach((g, j) => {
      const alvo = DESTINOS_PROTEGIDOS.find((protegido) => globsSeCruzam(g, protegido));
      if (alvo) {
        falha(
          `${base}/permissions/write/${j}`,
          'destino-protegido',
          `"${g}" alcança "${alvo}" (arquivo de enforcement, Git ou pacote); arquivos de ambiente só por configureEnvironment`,
        );
      }
    });
    p.execute.forEach((cmd, j) => {
      const problema = problemaNoComando(cmd);
      if (problema) falha(`${base}/permissions/execute/${j}`, 'command', problema);
    });
    p.network.forEach((host, j) => {
      if (HOSTS_INTERNOS.test(host) || host === 'metadata.google.internal') {
        falha(
          `${base}/permissions/network/${j}`,
          'host-interno',
          `"${host}" é endereço local ou interno; declare só hosts públicos`,
        );
      }
    });
    p.secrets.forEach((nome, j) => {
      if (SEGREDOS_PROIBIDOS.has(nome) || PREFIXOS_DE_SEGREDO_PROIBIDOS.some((prefixo) => nome.startsWith(prefixo))) {
        falha(
          `${base}/permissions/secrets/${j}`,
          'variavel-de-execucao',
          `"${nome}" muda como os programas rodam e não pode ser pedida`,
        );
      }
    });
  });
}

/** Valida o texto de um `harness-package.json`. Devolve o manifesto tipado ou todos os erros encontrados. */
export function validarManifesto(texto: string): Resultado<Manifesto> {
  return lerEValidar(texto, LIMITES.manifestBytes, validarSchema, (dado) => {
    const manifesto = manifestoDe(dado);
    return { valor: manifesto, semanticos: regrasSemanticas(manifesto) };
  });
}
