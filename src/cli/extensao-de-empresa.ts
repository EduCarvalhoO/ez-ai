// Ponto de extensão dos recursos de empresa (ADR-0054). O núcleo público não contém o código pago: ele carrega o pacote
// privado `@ezproof/empresa` por import dinâmico, só depois que a licença deixou o comando passar, e fala com ele por
// esta interface. `VERSAO_DO_CONTRATO_DE_EMPRESA` sobe sempre que esta interface muda de forma incompatível; o pacote
// declara a versão que implementa e o núcleo recusa qualquer outra (falha fechada).
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { OpcoesDeEtapa } from '../core/comandos/workflow.js';
import {
  type Contexto,
  escaparInvisiveis,
  type PacoteParaConferir,
  type Relogio,
  type ResultadoDoComando,
  type SistemaDeArquivos,
} from '../core/index.js';
import type { Argumentos } from './args.js';
import type { PortaDeLicenca } from './licenca.js';

export const NOME_DO_PACOTE_DE_EMPRESA = '@ezproof/empresa';
export const VERSAO_DO_CONTRATO_DE_EMPRESA = 1;

/** O que o núcleo repassa sem interpretar: o pacote define o que `empresa` guarda (ganchos de teste dele). */
export interface DependenciasDaEmpresa {
  /** Onde o ezproof guarda o estado fora do projeto (padrão: ~/.ezproof); `null` = não guardar. Injetável para teste. */
  readonly pastaDoEstado?: string | null;
  /** Portão da licença (ADR-0053). Ausente = o real (falha fechada); injetável para teste. */
  readonly licenca?: PortaDeLicenca;
}

/** O ambiente em que o comando pago roda: tudo que o pacote precisa e não deve reimplementar. */
export interface AmbienteDaEmpresa {
  readonly criarContexto: (projeto: string) => Promise<Contexto>;
  readonly criarArquivosDe: (pasta: string) => Promise<SistemaDeArquivos>;
  readonly relogio: Relogio;
  /** Versão do ezproof (vai para o hub e para a evidência). */
  readonly harness: string;
  /** Mensagem de acompanhamento (vai para o stderr). */
  readonly avisar: (linha: string) => void;
  readonly deps: DependenciasDaEmpresa;
}

export interface AssinaturaDeEvidencia {
  /** Texto da assinatura (a pasta de evidência a grava como está). */
  readonly assinatura: string;
  /** Impressão da chave, para a mensagem ao usuário. */
  readonly impressao: string;
}

export interface ExtensaoDeEmpresa {
  readonly contrato: number;
  /** Versão do pacote (semver), para o `license status` e para o suporte. */
  readonly versao: string;
  /** `hub *`, `login`, `approver *`, `audit ship|archive|sync|approvals`. O núcleo já passou o portão da licença. */
  executar(a: Argumentos, ambiente: AmbienteDaEmpresa): Promise<ResultadoDoComando>;
  /** G1/G3 assinados com a chave externa (`workflow step ... --with-key`). */
  aprovarGateComChave(ctx: Contexto, o: OpcoesDeEtapa, deps: DependenciasDaEmpresa): Promise<ResultadoDoComando>;
  /** Envio ao hub depois de um G3 gravado (`audit.auto`). Devolve o resultado do passo, com avisos somados. */
  envioAutomatico(
    ctx: Contexto,
    o: OpcoesDeEtapa,
    gravado: ResultadoDoComando,
    deps: DependenciasDaEmpresa,
  ): Promise<ResultadoDoComando>;
  /** Envio do que falta (hooks de sessão e `audit sync`). */
  sincronizar(ctx: Contexto, deps: DependenciasDaEmpresa, dryRun?: boolean): Promise<ResultadoDoComando>;
  /** Lembretes do início de sessão (login vencendo, último envio que falhou). */
  lembretes(ctx: Contexto, pastaDoEstado?: string | null): Promise<string[]>;
  /** `evidence verify` de uma pasta de evidência da empresa (vários repositórios). */
  verificarEvidenciaDaEmpresa(
    arquivos: SistemaDeArquivos,
    nomes: readonly string[],
    esperado: string | undefined,
  ): Promise<ResultadoDoComando & { readonly hashDoManifesto?: string }>;
  /** `evidence --sign`: assina o hash do manifesto com a chave privada da empresa. Lança se a chave não serve. */
  assinarEvidencia(chavePem: string, hashDoManifesto: string): AssinaturaDeEvidencia;
  /**
   * Opcional (não faz parte do contrato 1: pacote mais antigo não tem): confere no hub da empresa se os pacotes que o
   * `apply` vai gravar estão aprovados com o mesmo hash (ADR-0065). Devolve os motivos de recusa; vazio = pode instalar.
   * Só é chamado quando o projeto declara `packageApproval: "required"` em `.harness/audit-hub.json`; hub sem servidor, hub
   * inalcançável ou resposta fora do formato recusam (falha fechada).
   */
  conferirAprovacaoDePacotes?(
    ctx: Contexto,
    pacotes: readonly PacoteParaConferir[],
    deps: DependenciasDaEmpresa,
  ): Promise<readonly string[]>;
}

export type ResultadoDaCarga =
  | { readonly ok: true; readonly extensao: ExtensaoDeEmpresa }
  | { readonly ok: false; readonly motivo: 'ausente' | 'incompativel' | 'falhou'; readonly mensagem: string };

export const COMO_OBTER =
  'Os recursos de empresa (hub, painel, envio automático, login OIDC, chave externa, relatório assinado, pacotes de norma) ' +
  `vêm no pacote privado ${NOME_DO_PACOTE_DE_EMPRESA}, entregue com a licença: veja "ezproof license activate" e docs/guias/licenca.md.`;

const METODOS: readonly (keyof ExtensaoDeEmpresa)[] = [
  'executar',
  'aprovarGateComChave',
  'envioAutomatico',
  'sincronizar',
  'lembretes',
  'verificarEvidenciaDaEmpresa',
  'assinarEvidencia',
];

const semControle = (t: string): string => escaparInvisiveis(t.slice(0, 300));

/**
 * Carrega o pacote de empresa. `importar` é o `import()` real (ou um falso nos testes). Distingue "não está instalado"
 * (só quando falta o próprio pacote), "versão de contrato incompatível" e "falhou ao carregar" (erro dentro dele).
 */
/**
 * Pasta `node_modules` onde este ezproof está instalado. O pacote de empresa só vale se estiver nela: o Node procura nome
 * de pacote subindo por todas as pastas até a raiz do disco, e uma pasta `node_modules` plantada acima (disco
 * compartilhado, `C:\\`) executaria código de terceiro em quem nem tem o pacote.
 */
export function pastaDeInstalacaoDoEzProof(arquivoDesteModulo: string = fileURLToPath(import.meta.url)): string {
  const raiz = dirname(dirname(dirname(arquivoDesteModulo))); // dist/cli/<este arquivo> -> raiz do pacote
  return basename(dirname(raiz)) === 'node_modules' ? dirname(raiz) : join(raiz, 'node_modules');
}

/** `import()` real, mas só de dentro de `pasta`; achado fora dela é tratado como pacote ausente. */
export function importadorRestritoA(pasta: string): (nome: string) => Promise<unknown> {
  return async (nome) => {
    let alvo: string;
    try {
      // Mesma busca do import (subindo pastas), mas só resolve: dá o caminho para conferir antes de executar qualquer coisa.
      alvo = createRequire(import.meta.url).resolve(nome);
    } catch {
      throw Object.assign(new Error(`Cannot find package '${nome}'`), { code: 'ERR_MODULE_NOT_FOUND' });
    }
    const dentro = (base: string) => {
      const r = relative(base, alvo);
      return r !== '' && !r.startsWith('..') && !isAbsolute(r);
    };
    let real = pasta;
    try {
      real = realpathSync(pasta);
    } catch {
      // pasta inexistente: cai na comparação literal
    }
    if (!dentro(pasta) && !dentro(real)) {
      throw Object.assign(new Error(`Cannot find package '${nome}' (o que existe fora de ${pasta} é ignorado)`), {
        code: 'ERR_MODULE_NOT_FOUND',
      });
    }
    return import(pathToFileURL(alvo).href);
  };
}

export async function carregarExtensaoDeEmpresa(
  importar: (nome: string) => Promise<unknown> = importadorRestritoA(pastaDeInstalacaoDoEzProof()),
): Promise<ResultadoDaCarga> {
  let modulo: unknown;
  try {
    modulo = await importar(NOME_DO_PACOTE_DE_EMPRESA);
  } catch (e: unknown) {
    const codigo = typeof e === 'object' && e !== null && 'code' in e ? e.code : undefined;
    const texto = e instanceof Error ? e.message : String(e);
    // Só vale como "ausente" se o que faltou foi o próprio pacote, não uma dependência dele.
    if (codigo === 'ERR_MODULE_NOT_FOUND' && texto.includes(`'${NOME_DO_PACOTE_DE_EMPRESA}'`)) {
      return {
        ok: false,
        motivo: 'ausente',
        mensagem: `o pacote ${NOME_DO_PACOTE_DE_EMPRESA} não está instalado junto do ezproof (procurado no node_modules onde o ezproof está; instale os dois do mesmo jeito, os dois no projeto ou os dois globais). ${COMO_OBTER}`,
      };
    }
    return {
      ok: false,
      motivo: 'falhou',
      mensagem: `o pacote ${NOME_DO_PACOTE_DE_EMPRESA} não carregou: ${semControle(texto)}`,
    };
  }
  const candidato =
    typeof modulo === 'object' && modulo !== null && 'extensao' in modulo
      ? (modulo as { extensao: unknown }).extensao
      : undefined;
  if (typeof candidato !== 'object' || candidato === null) {
    return {
      ok: false,
      motivo: 'incompativel',
      mensagem: `${NOME_DO_PACOTE_DE_EMPRESA} não exporta "extensao"; atualize o pacote.`,
    };
  }
  const ext = candidato as Partial<ExtensaoDeEmpresa>;
  if (ext.contrato !== VERSAO_DO_CONTRATO_DE_EMPRESA) {
    return {
      ok: false,
      motivo: 'incompativel',
      mensagem: `${NOME_DO_PACOTE_DE_EMPRESA} ${typeof ext.versao === 'string' ? semControle(ext.versao) : '?'} fala o contrato ${semControle(String(ext.contrato))}, e este ezproof espera o ${VERSAO_DO_CONTRATO_DE_EMPRESA}; atualize os dois para versões que combinam.`,
    };
  }
  const faltando = METODOS.filter((m) => typeof ext[m] !== 'function');
  if (faltando.length > 0 || typeof ext.versao !== 'string') {
    return {
      ok: false,
      motivo: 'incompativel',
      mensagem: `${NOME_DO_PACOTE_DE_EMPRESA} está incompleto (faltam: ${faltando.join(', ') || 'versao'}).`,
    };
  }
  return { ok: true, extensao: ext as ExtensaoDeEmpresa };
}
