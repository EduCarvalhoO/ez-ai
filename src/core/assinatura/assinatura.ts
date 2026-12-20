// Assinatura de pacotes (F7, ADR-0035). O pacote carrega um bundle Sigstore (`harness-package.sigstore.json`) que
// assina o hash do conteúdo; a identidade esperada vem do manifesto, mas só vale se for um workflow do PRÓPRIO
// repositório de onde o pacote foi baixado. Sem isso, um pacote adulterado poderia trazer a "sua" assinatura.
// Núcleo puro: a verificação criptográfica fica atrás da porta `VerificadorDeAssinatura` (src/plataforma).
import {
  EMISSOR_DO_GITHUB,
  emissorDoHost,
  HOST_PUBLICO,
  type HostConfiavel,
  partesDaUrl,
  repositorioOriginal,
} from '../configuracao/hosts.js';
import type { Origem } from '../configuracao/origem.js';
import { RAIZ_PUBLICA, type RaizDeConfianca, raizCobre } from '../configuracao/raizes.js';
import type { Manifesto } from '../manifesto/manifesto.js';

/** Arquivo do pacote com o bundle Sigstore. Fica fora do hash do conteúdo, porque assina esse hash. */
export const ARQUIVO_DA_ASSINATURA = 'harness-package.sigstore.json';

/** Limite do bundle (texto JSON); maior que isso é recusado antes de qualquer análise. */
export const LIMITE_DO_BUNDLE = 256 * 1024;

export interface IdentidadeAssinante {
  /** URI do workflow que assinou, como no certificado Fulcio (ex.: `https://github.com/a/b/.github/workflows/x.yml@refs/tags/v1`). */
  readonly identity: string;
  /** Emissor do token OIDC (GitHub Actions público ou `https://<ghes>/_services/token`); `key` na assinatura por chave. */
  readonly issuer: string;
  /** Raiz de confiança da empresa que conferiu (ADR-0050); ausente = Sigstore público. */
  readonly trustRoot?: string;
}

/** Material de uma raiz da empresa, já lido de `.harness/trust/`. */
export type MaterialDaRaiz =
  | { readonly kind: 'sigstore'; readonly conteudo: string }
  | { readonly kind: 'key'; readonly conteudo: string };

/** Raiz declarada na configuração com o conteúdo do arquivo. */
export interface RaizCarregada extends RaizDeConfianca {
  readonly conteudo: string;
}

/** O que o projeto aceita como confiável (configuração): hosts, raízes e se o Sigstore público vale. */
export interface ConfiancaDoProjeto {
  readonly hosts: readonly HostConfiavel[];
  readonly publicSigstore: boolean;
  readonly raizes: readonly RaizCarregada[];
}

export const CONFIANCA_PADRAO: ConfiancaDoProjeto = { hosts: [], publicSigstore: true, raizes: [] };

/**
 * Assinante estável, para detectar troca de dono: repositório + arquivo do workflow (sem o ref, que muda a cada versão)
 * e a raiz que conferiu. Trocar de raiz também é trocar de assinante.
 */
export function assinanteEstavel(s: IdentidadeAssinante): string {
  return `${s.identity.split('@')[0]}#${s.trustRoot ?? RAIZ_PUBLICA}`;
}

export interface PedidoDeVerificacao extends IdentidadeAssinante {
  /** Conteúdo do bundle (JSON). */
  readonly bundle: string;
  /** Texto assinado: o hash do conteúdo do pacote (`sha256:<hex>`). */
  readonly artefato: string;
  /**
   * ID numérico imutável do repositório de origem (extensão Fulcio 1.3.6.1.4.1.57264.1.15). Quando dado, o certificado
   * precisa carregá-lo igual: nome de repositório pode ser renomeado ou recriado por outra pessoa, o ID não.
   */
  readonly idDoRepositorio?: string;
  /** SHA do commit assinado (extensão Fulcio 1.3.6.1.4.1.57264.1.13): amarra a assinatura ao commit exato da tag. */
  readonly commit?: string;
  /** Raiz da empresa a usar; ausente = Sigstore público fixado no código. Em `key`, identidade e emissor não contam. */
  readonly raiz?: MaterialDaRaiz;
}

/** Porta: confere um bundle Sigstore. Nunca lança por assinatura ruim; devolve o motivo. */
export interface VerificadorDeAssinatura {
  verificar(
    pedido: PedidoDeVerificacao,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly reason: string }>;
}

export type ResultadoDaAssinatura =
  | { readonly estado: 'verificada'; readonly signature: IdentidadeAssinante }
  | { readonly estado: 'ausente' | 'invalida' | 'unavailable'; readonly reason: string };

/** A identidade do certificado precisa ser um workflow do repositório de origem (comparação sem diferenciar caixa). */
export function identidadeDoRepositorio(identidade: string, repositorioUrl: string): boolean {
  const prefixo = `${repositorioUrl.toLowerCase()}/.github/workflows/`;
  return (
    // Só tags assinam: quem tem push numa branch qualquer do repositório não vira assinante.
    identidade.toLowerCase().startsWith(prefixo) &&
    identidade.includes('@refs/tags/') &&
    !(identidade.slice(prefixo.length).split('@')[0] ?? '').includes('/')
  );
}

/**
 * Confere a assinatura de um pacote de repositório Git. Falha fechada: qualquer dúvida é `ausente`, `invalida` ou
 * `unavailable`, nunca `verificada`. O hash recebido é o já calculado do conteúdo (sem o bundle).
 *
 * O repositório de referência é o original da origem (o próprio, ou o de cima quando a origem é um espelho, ADR-0050):
 * o manifesto precisa citá-lo e a identidade do certificado precisa ser um workflow dele.
 */
export async function conferirAssinatura(
  verificador: VerificadorDeAssinatura | undefined,
  origem: Origem,
  manifesto: Manifesto,
  arquivos: ReadonlyMap<string, string>,
  hash: string,
  confianca: ConfiancaDoProjeto = CONFIANCA_PADRAO,
): Promise<ResultadoDaAssinatura> {
  if (origem.type !== 'github') return { estado: 'ausente', reason: 'pacote local não é assinado' };
  const declarada = manifesto.signature;
  if (!declarada) return { estado: 'ausente', reason: 'o manifesto não declara `assinatura`' };
  const repositorio = repositorioOriginal(origem.url, confianca.hosts);
  if (manifesto.repository.toLowerCase() !== repositorio.toLowerCase()) {
    return { estado: 'invalida', reason: `o manifesto cita ${manifesto.repository}, mas a origem é ${repositorio}` };
  }
  const escolha = escolherRaiz(declarada, repositorio, confianca);
  if ('reason' in escolha) return { estado: 'invalida', reason: escolha.reason };
  const bundle = arquivos.get(ARQUIVO_DA_ASSINATURA);
  if (bundle === undefined) return { estado: 'ausente', reason: `falta ${ARQUIVO_DA_ASSINATURA} no pacote` };
  if (bundle.length > LIMITE_DO_BUNDLE) {
    return { estado: 'invalida', reason: `${ARQUIVO_DA_ASSINATURA} passa de ${LIMITE_DO_BUNDLE} caracteres` };
  }
  if (!verificador) return { estado: 'unavailable', reason: 'este ambiente não tem verificador de assinatura' };
  let r: Awaited<ReturnType<VerificadorDeAssinatura['verificar']>>;
  try {
    r = await verificador.verificar({
      bundle,
      artefato: hash,
      identity: declarada.identity,
      issuer: declarada.issuer,
      ...(escolha.raiz ? { raiz: escolha.raiz } : {}),
    });
  } catch (erro: unknown) {
    return { estado: 'invalida', reason: erro instanceof Error ? erro.message : String(erro) };
  }
  return r.ok
    ? {
        estado: 'verificada',
        signature: {
          identity: declarada.identity,
          issuer: declarada.issuer,
          ...(declarada.trustRoot !== undefined ? { trustRoot: declarada.trustRoot } : {}),
        },
      }
    : { estado: 'invalida', reason: r.reason };
}

/**
 * Qual raiz confere o assinante declarado, com as regras que valem antes de qualquer criptografia: a raiz precisa estar
 * declarada no projeto e cobrir o dono do repositório; por workflow, a identidade é do repositório e o emissor é o do
 * host dele; o Sigstore público só assina github.com e só vale se o projeto não o desligou.
 */
export function escolherRaiz(
  declarada: IdentidadeAssinante,
  repositorio: string,
  confianca: ConfiancaDoProjeto,
): { readonly raiz?: MaterialDaRaiz } | { readonly reason: string } {
  const host = partesDaUrl(repositorio)?.host ?? '';
  if (declarada.trustRoot === undefined) {
    if (!confianca.publicSigstore) {
      return {
        reason: 'o projeto desligou o Sigstore público ("publicSigstore": false) e o pacote não cita "trustRoot"',
      };
    }
    if (host !== HOST_PUBLICO) {
      return { reason: `o Sigstore público só assina workflows do github.com; ${host} precisa de uma raiz da empresa` };
    }
    if (declarada.issuer !== EMISSOR_DO_GITHUB) return { reason: `emissor "${declarada.issuer}" inesperado` };
    if (!identidadeDoRepositorio(declarada.identity, repositorio)) {
      return {
        reason: `a identidade "${declarada.identity}" não é um workflow do repositório de origem ${repositorio}`,
      };
    }
    return {};
  }
  const raiz = confianca.raizes.find((x) => x.name === declarada.trustRoot);
  if (!raiz) return { reason: `a raiz "${declarada.trustRoot}" não está declarada em "trustRoots" deste projeto` };
  if (!raizCobre(raiz, repositorio)) {
    return { reason: `a raiz "${raiz.name}" não pode assinar por ${repositorio} (fora de "owners")` };
  }
  if (raiz.kind === 'key') {
    if (declarada.identity !== `key:${raiz.name}`) {
      return { reason: `a raiz "${raiz.name}" é uma chave: o manifesto declara só "trustRoot", sem identidade` };
    }
    return { raiz: { kind: 'key', conteudo: raiz.conteudo } };
  }
  if (declarada.issuer !== emissorDoHost(host)) {
    return { reason: `emissor "${declarada.issuer}" não é o do host ${host} (${emissorDoHost(host)})` };
  }
  if (!identidadeDoRepositorio(declarada.identity, repositorio)) {
    return { reason: `a identidade "${declarada.identity}" não é um workflow do repositório de origem ${repositorio}` };
  }
  return { raiz: { kind: 'sigstore', conteudo: raiz.conteudo } };
}

/** Texto curto do resultado, para mensagens. */
export function descreverAssinatura(r: ResultadoDaAssinatura): string {
  if (r.estado !== 'verificada') return `${r.estado}: ${r.reason}`;
  const raiz = r.signature.trustRoot ? `, raiz ${r.signature.trustRoot}` : '';
  return `assinatura verificada (${r.signature.identity}${raiz})`;
}
