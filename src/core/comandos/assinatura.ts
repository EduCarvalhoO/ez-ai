// Decisão de assinatura no `add`/`apply`/`update`/`validate` (ADR-0035). Uma regra só, usada pelos quatro comandos.
import {
  assinanteEstavel,
  type ConfiancaDoProjeto,
  conferirAssinatura,
  descreverAssinatura,
  type IdentidadeAssinante,
  type RaizCarregada,
} from '../assinatura/assinatura.js';
import { HOST_DO_ESPELHO_OFICIAL, partesDaUrl } from '../configuracao/hosts.js';
import { LIMITE_DO_ARQUIVO_DA_RAIZ } from '../configuracao/raizes.js';
import type { Configuracao } from '../configuracao/configuracao.js';
import type { Origem } from '../configuracao/origem.js';
import { problemaNaPastaLocal } from '../configuracao/origem.js';
import { hashDoConteudo } from '../lockfile/hash.js';
import { arquivosParaHash } from '../lockfile/integridade.js';
import type { PacoteTravado } from '../lockfile/lockfile.js';
import type { Manifesto } from '../manifesto/manifesto.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { type Contexto, lerPastaLocal, lerSeExiste, type ResultadoDoComando } from './base.js';

const e = escaparInvisiveis;

export interface DecisaoDeAssinatura {
  /** Assinante conferido agora; vai para o lockfile. Ausente = pacote sem assinatura válida (nível comunidade). */
  readonly signature?: IdentidadeAssinante;
  readonly erros: readonly string[];
}

/**
 * Lê os arquivos das raízes de `trustRoots` (ADR-0050). Arquivo ausente, grande demais ou vazio vira erro: a raiz foi
 * declarada e não pode ser ignorada em silêncio (falha fechada).
 */
export async function carregarConfianca(
  ctx: Contexto,
  config: Configuracao,
): Promise<
  { readonly ok: true; readonly valor: ConfiancaDoProjeto } | { readonly ok: false; readonly erros: string[] }
> {
  const raizes: RaizCarregada[] = [];
  const erros: string[] = [];
  for (const raiz of config.trustRoots) {
    const conteudo = await lerSeExiste(ctx.arquivos, raiz.file);
    if (conteudo === undefined) erros.push(`raiz "${e(raiz.name)}": ${e(raiz.file)} não existe.`);
    else if (conteudo.length > LIMITE_DO_ARQUIVO_DA_RAIZ || conteudo.trim() === '') {
      erros.push(`raiz "${e(raiz.name)}": ${e(raiz.file)} vazio ou maior que ${LIMITE_DO_ARQUIVO_DA_RAIZ} caracteres.`);
    } else raizes.push({ ...raiz, conteudo });
  }
  if (erros.length > 0) return { ok: false, erros };
  return {
    ok: true,
    valor: { hosts: config.trustedHosts, publicSigstore: config.publicSigstore, raizes },
  };
}

/**
 * Regras, nesta ordem:
 * 1. Assinatura que afirma existir mas não confere (identidade de outro repositório, bundle adulterado) é recusada.
 * 2. Pacote que já foi verificado antes (lockfile) e agora não está mais, ou mudou de assinante, é recusado:
 *    troca de assinante é troca de dono (ADR-0017) e só passa por `remove` + `add`.
 * 3. `minTrust` de `verificado` ou `oficial` exige assinatura conferida.
 * Pacote sem assinatura declarada, sem exigência no projeto, segue como `comunidade`.
 */
export async function decidirAssinatura(
  ctx: Contexto,
  config: Configuracao,
  nome: string,
  origem: Origem,
  travado: PacoteTravado | undefined,
  lido: { readonly manifesto: Manifesto; readonly arquivos: ReadonlyMap<string, string>; readonly hash: string },
): Promise<DecisaoDeAssinatura> {
  if (origem.type !== 'github') return { erros: [] };
  const confianca = await carregarConfianca(ctx, config);
  if (!confianca.ok) return { erros: confianca.erros };
  const r = await conferirAssinatura(
    ctx.verificador,
    origem,
    lido.manifesto,
    lido.arquivos,
    lido.hash,
    confianca.valor,
  );
  // Regras pagas vindas do espelho do servidor de licenças (ADR-0061): sem assinatura conferida contra o repositório
  // original não entram, mesmo sem `minTrust`; um espelho comprometido não consegue entregar conteúdo sem assinatura.
  const doEspelhoOficial = partesDaUrl(origem.url)?.host === HOST_DO_ESPELHO_OFICIAL;
  const exige = config.minTrust === 'verified' || config.minTrust === 'official' || doEspelhoOficial;
  if (r.estado === 'verificada') {
    const antes = travado?.signature;
    // O ref (`@refs/tags/vX`) muda a cada versão; o assinante é o repositório + o arquivo do workflow + a raiz.
    if (antes && assinanteEstavel(antes) !== assinanteEstavel(r.signature)) {
      return {
        erros: [
          `${e(nome)}: o assinante mudou de "${e(assinanteEstavel(antes))}" para "${e(assinanteEstavel(r.signature))}"; troca de dono ou de raiz exige aprovação explícita (faça "remove" e depois "add").`,
        ],
      };
    }
    return { signature: r.signature, erros: [] };
  }
  if (r.estado === 'invalida') {
    return { erros: [`${e(nome)}: assinatura recusada: ${e(r.reason)}.`] };
  }
  if (travado?.signature) {
    return {
      erros: [
        `${e(nome)}: o pacote estava assinado por "${e(travado.signature.identity)}" e agora não está (${e(descreverAssinatura(r))}); recusado.`,
      ],
    };
  }
  if (exige) {
    return {
      erros: [
        doEspelhoOficial
          ? `${e(nome)}: o pacote vem do espelho do servidor de licenças e precisa de assinatura conferida contra o repositório original (${e(descreverAssinatura(r))}); recusado.`
          : `${e(nome)}: a configuração exige confiança "${config.minTrust}" e o pacote não tem assinatura conferida (${e(descreverAssinatura(r))}).`,
      ],
    };
  }
  return { erros: [] };
}

/**
 * `hash-package <pasta>`: imprime o hash do conteúdo de uma pasta de pacote (sem o bundle). É o texto que o workflow de
 * release do pacote assina com Sigstore (ADR-0035). Só leitura; a pasta segue as mesmas regras de pasta local.
 */
export async function hashDoPacote(ctx: Contexto, pasta: string): Promise<ResultadoDoComando> {
  const problema = problemaNaPastaLocal(pasta);
  if (problema) return { code: 1, output: [], erros: [`pasta inválida: ${e(problema)}`] };
  const arquivos = await lerPastaLocal(ctx.arquivos, pasta);
  if (arquivos.size === 0) return { code: 1, output: [], erros: [`${e(pasta)}: pasta vazia ou inexistente.`] };
  const h = hashDoConteudo(arquivosParaHash(arquivos));
  return h.ok
    ? { code: 0, output: [h.valor], erros: [] }
    : { code: 1, output: [], erros: h.erros.map((x) => e(x.mensagem)) };
}
