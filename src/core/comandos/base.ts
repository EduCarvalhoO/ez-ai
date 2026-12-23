// Base dos comandos (ADR-0015): o núcleo recebe as portas e devolve um resultado com as linhas de saída e o código;
// quem imprime e liga o mundo real é src/cli. Nenhum comando aqui grava fora da porta de arquivos.
import type { EntradaDoMapa } from '../conhecimento/busca.js';
import type { Adapter } from '../adaptadores/contrato.js';
import type { VerificadorDeAssinatura } from '../assinatura/assinatura.js';
import type { LeitorDeGit } from '../auditoria/ficha.js';
import { type ContextoDeAuditoria, registrarEvento } from '../auditoria/registro.js';
import type { COMANDOS_DA_CLI } from '../auditoria/schema.js';
import { type Configuracao, validarConfiguracao } from '../configuracao/configuracao.js';
import { tagsPermitidas } from '../configuracao/origem.js';
import type { ErroDeContrato } from '../contratos/resultado.js';
import { hashDoConteudo } from '../lockfile/hash.js';
import { arquivosParaHash } from '../lockfile/integridade.js';
import { type Lockfile, validarLockfile } from '../lockfile/lockfile.js';
import { type Manifesto, validarManifesto } from '../manifesto/manifesto.js';
import type { EnviadorDeTelemetria, Git, IndiceDeBusca, SistemaDeArquivos } from '../portas/index.js';
import { resolverVersao } from '../resolucao/semver.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';

export const CAMINHO_DA_CONFIGURACAO = '.harness/config.json';
export const CAMINHO_DO_LOCKFILE = '.harness/lock.json';

/** Tudo o que um comando precisa do mundo, por portas. */
export interface Contexto extends ContextoDeAuditoria {
  readonly git: Git;
  /** Verificador Sigstore (ADR-0035). Sem ele, nenhum pacote chega a `verificado` e `minTrust` acima de comunidade recusa. */
  readonly verificador?: VerificadorDeAssinatura;
  /** Adapters de ambiente (ADR-0025), compostos pela CLI. Sem eles, `apply` só instala em `.harness/packages/`. */
  readonly adapters?: readonly Adapter[];
  /** Porta de rede da telemetria (ADR-0029); só o comando `export` a usa. Sem ela, nada sai da máquina. */
  readonly enviador?: EnviadorDeTelemetria;
  /** Índice C1 da base de conhecimento (ADR-0032); ausente quando `node:sqlite` não existe no Node em uso. */
  readonly indice?: IndiceDeBusca;
  /** Mapa C0 guardado numa sessão longa (servidor MCP, M3); ausente = recalcula a cada chamada. */
  readonly mapaEmCache?: () => Promise<readonly EntradaDoMapa[]>;
  /**
   * Arquivos alterados do projeto em relação a uma base do git (ADR-0055), para `workflow analyze`. O núcleo não roda
   * git: a CLI fornece. Ausente = só vale `--changed`.
   */
  readonly arquivosAlterados?: (base?: string) => Promise<readonly string[]>;
  /**
   * Leitura do Git para a ficha de mudança (ADR-0068): commits, arquivos com linhas e a lista de commits da branch
   * principal (conciliação). O núcleo não executa git; ausente = sem ficha e sem conciliação.
   */
  readonly leitorDeGit?: LeitorDeGit;
  /**
   * Conferência da lista de pacotes aprovados pelo hub da empresa (ADR-0065). Só existe quando o projeto tem hub com
   * servidor e o pacote de empresa está instalado; devolve os motivos de recusa (vazio = pode instalar). Sem ele, nada muda.
   */
  readonly conferirPacotesDaEmpresa?: (pacotes: readonly PacoteParaConferir[]) => Promise<readonly string[]>;
}

/** O que o `apply` está prestes a gravar de um pacote que vem de repositório (hash = o do lockfile, `sha256:<hex>`). */
export interface PacoteParaConferir {
  readonly name: string;
  readonly version: string;
  readonly hash: string;
  /** Commit exato que o `apply` baixou (a aprovação amarra commit e hash). */
  readonly commit?: string;
}

/**
 * Lê um arquivo que pode não existir numa só operação: devolve `undefined` se faltar (ENOENT ou ENOTDIR). Evita checar o
 * caminho e depois usá-lo (padrão de código, "arquivos sem corrida").
 */
export async function lerSeExiste(arquivos: SistemaDeArquivos, caminho: string): Promise<string | undefined> {
  try {
    return await arquivos.read(caminho);
  } catch (erro: unknown) {
    const codigo = typeof erro === 'object' && erro !== null && 'code' in erro ? erro.code : undefined;
    if (codigo === 'ENOENT' || codigo === 'ENOTDIR') return undefined;
    throw erro;
  }
}

export const PASTA_DOS_PACOTES = '.harness/packages';
export const PASTA_LOCAL = '.harness/local';

export const pastaDoPacote = (nome: string): string => `${PASTA_DOS_PACOTES}/${nome}`;
export const pastaLocalDoPacote = (nome: string): string => `${PASTA_LOCAL}/${nome}`;

/** Resultado de um comando: linhas para o stdout, avisos e erros para o stderr, e o código de saída. */
export interface ResultadoDoComando {
  readonly code: 0 | 1;
  readonly output: readonly string[];
  readonly erros: readonly string[];
}

export function formatarErros(arquivo: string, erros: readonly ErroDeContrato[]): string[] {
  return erros.map((e) => `${arquivo}${e.caminho}: ${escaparInvisiveis(e.mensagem)} [${e.rule}]`);
}

/**
 * Texto de ação humana no formato guiado (pedido do Eduardo, 2026-12-19): pasta, terminal, comandos na ordem e o
 * resultado esperado. Devolve linhas para acrescentar depois da mensagem de recusa.
 */
export function passoAPasso(pasta: string, passos: readonly string[], esperado: string): string {
  return [
    `Passo a passo, no terminal, dentro da pasta do projeto (${pasta}):`,
    ...passos.map((p, i) => `  ${i + 1}. Rode: ${p}`),
    `  Esperado: ${esperado}`,
  ].join('\n');
}

export type Carregado<T> = { readonly ok: true; readonly valor: T } | { readonly ok: false; readonly erros: string[] };

export async function carregarConfiguracao(arquivos: SistemaDeArquivos): Promise<Carregado<Configuracao>> {
  // Uma leitura só (AGENTS.md: sem checar e depois usar o mesmo caminho).
  const texto = await lerSeExiste(arquivos, CAMINHO_DA_CONFIGURACAO);
  if (texto === undefined) {
    return {
      ok: false,
      erros: [
        `O projeto ainda não foi iniciado (falta a configuração em .harness/ezproof.yaml). O mais simples é "ezproof setup" (instala tudo de uma vez); "ezproof init" cria só a configuração vazia.\n${passoAPasso(arquivos.raiz, ['ezproof init  (ou, para instalar tudo de uma vez: ezproof setup)'], 'a mensagem de projeto iniciado e o arquivo .harness/ezproof.yaml criado; depois repita o comando anterior')}`,
      ],
    };
  }
  const r = validarConfiguracao(texto);
  return r.ok ? r : { ok: false, erros: formatarErros(CAMINHO_DA_CONFIGURACAO, r.erros) };
}

/** Lockfile ausente vale como vazio (nada instalado ainda). */
export async function carregarLockfile(arquivos: SistemaDeArquivos): Promise<Carregado<Lockfile>> {
  const texto = await lerSeExiste(arquivos, CAMINHO_DO_LOCKFILE);
  if (texto === undefined) return { ok: true, valor: { lockfileVersion: 0, packages: [] } };
  const r = validarLockfile(texto);
  return r.ok ? r : { ok: false, erros: formatarErros(CAMINHO_DO_LOCKFILE, r.erros) };
}

/** Configuração e lockfile juntos, que quase todo comando precisa; o primeiro que falha devolve os erros. */
export async function carregarConfigELock(
  arquivos: SistemaDeArquivos,
): Promise<
  | { readonly ok: true; readonly config: Configuracao; readonly lock: Lockfile }
  | { readonly ok: false; readonly erros: readonly string[] }
> {
  const config = await carregarConfiguracao(arquivos);
  if (!config.ok) return config;
  const lock = await carregarLockfile(arquivos);
  if (!lock.ok) return lock;
  return { ok: true, config: config.valor, lock: lock.valor };
}

export interface PacoteLido {
  readonly arquivos: ReadonlyMap<string, string>;
  readonly manifesto: Manifesto;
  readonly hash: string;
  readonly commit?: string;
  readonly tag?: string;
}

/** Conteúdo de um pacote local: a árvore da pasta, com caminhos relativos a ela. Symlink é recusado pela porta. */
export async function lerPastaLocal(arquivos: SistemaDeArquivos, pasta: string): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  for (const caminho of await arquivos.listar(pasta)) {
    mapa.set(caminho.slice(pasta.length + 1), await arquivos.read(caminho));
  }
  return mapa;
}

/** Valida o manifesto do conteúdo, a existência do arquivo de cada componente e o hash. Lança com mensagem acionável. */
export function examinarPacote(
  nome: string,
  arquivos: ReadonlyMap<string, string>,
): { manifesto: Manifesto; hash: string } {
  const texto = arquivos.get('harness-package.json');
  if (texto === undefined) throw new Error(`${nome}: falta harness-package.json na raiz do pacote.`);
  const m = validarManifesto(texto);
  if (!m.ok)
    throw new Error(`${nome}: manifesto inválido: ${formatarErros('harness-package.json', m.erros).join('; ')}`);
  for (const c of m.valor.components) {
    if (!arquivos.has(c.file))
      throw new Error(`${nome}: o componente "${c.id}" aponta para "${c.file}", que não está no pacote.`);
  }
  const h = hashDoConteudo(arquivosParaHash(arquivos));
  if (!h.ok) throw new Error(`${nome}: ${h.erros.map((e) => escaparInvisiveis(e.mensagem)).join('; ')}`);
  return { manifesto: m.valor, hash: h.valor };
}

/** Lê um pacote da configuração (resolvendo a versão) ou do lockfile (commit exato), com manifesto e hash. */
export async function obterPacote(
  ctx: Contexto,
  origem: { readonly type: 'github'; readonly url: string } | { readonly type: 'local'; readonly caminho: string },
  nome: string,
  alvo: { readonly intervalo?: string; readonly commit?: string; readonly tag?: string },
): Promise<PacoteLido> {
  if (origem.type === 'local') {
    // Fim de linha CRLF vira LF (ADR-0058): o Git do Windows (`core.autocrlf`) reescreve o texto no clone e o hash do
    // pacote local mudaria sem ninguém ter editado nada. Vale só para pacote local; o remoto é lido por commit.
    const arquivos = new Map(
      [...(await lerPastaLocal(ctx.arquivos, origem.caminho))].map(([c, t]) => [c, t.replaceAll('\r\n', '\n')]),
    );
    return { arquivos, ...examinarPacote(nome, arquivos) };
  }
  let commit = alvo.commit;
  let tag = alvo.tag;
  if (commit === undefined) {
    const tags = tagsPermitidas(origem.url, await ctx.git.listarTags(origem.url));
    const achada = alvo.intervalo === undefined ? undefined : resolverVersao(alvo.intervalo, tags);
    if (!achada)
      throw new Error(`${nome}: nenhuma tag semver estável de ${origem.url} satisfaz "${alvo.intervalo ?? ''}".`);
    tag = achada.tag;
    commit = await ctx.git.resolverTag(origem.url, achada.tag);
  }
  const arquivos = await ctx.git.lerArquivos(origem.url, commit);
  return { arquivos, commit, ...(tag ? { tag } : {}), ...examinarPacote(nome, arquivos) };
}

/**
 * Executa o comando e registra o evento de auditoria. Sem `.harness/config.json` ou em `--dry-run` nada é gravado
 * (dry-run não altera arquivo, e o log também é arquivo). Falha ao auditar vira aviso, nunca esconde o resultado.
 */
export async function executarComAuditoria(
  ctx: Contexto,
  comando: (typeof COMANDOS_DA_CLI)[number],
  dryRun: boolean,
  corpo: () => Promise<
    ResultadoDoComando & { readonly packages?: readonly { key: string; version?: string; commit?: string }[] }
  >,
): Promise<ResultadoDoComando> {
  const r = await corpo();
  if (dryRun || !(await ctx.arquivos.existe(CAMINHO_DA_CONFIGURACAO))) return r;
  try {
    await registrarEvento(ctx, {
      type: 'operation',
      result: r.code === 0 ? 'executed' : 'failed',
      ...(r.code === 0 ? {} : { reasonCode: 'validation-rejected' as const }),
      data: { command: comando, dryRun, packages: r.packages ?? [] },
    });
  } catch (erro: unknown) {
    const msg = erro instanceof Error ? erro.message : String(erro);
    return { ...r, erros: [...r.erros, `aviso: não consegui registrar na auditoria: ${escaparInvisiveis(msg)}`] };
  }
  return r;
}
