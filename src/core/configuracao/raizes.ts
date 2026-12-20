// Raízes de confiança configuráveis (ADR-0050, D3 da análise de 2026-11-10). O Sigstore público, fixado no código,
// continua o padrão; a empresa pode acrescentar a raiz do Sigstore privado dela (`trusted_root.json`) ou uma chave
// pública própria (ex.: guardada num KMS), e pode desligar o público. Os arquivos ficam versionados em
// `.harness/trust/`, então trocar a raiz é uma mudança de configuração revisada no PR.
import { partesDaUrl } from './hosts.js';

export const PASTA_DAS_RAIZES = '.harness/trust';
export const TIPOS_DE_RAIZ = ['sigstore', 'key'] as const;
export type TipoDeRaiz = (typeof TIPOS_DE_RAIZ)[number];
/** Nome reservado do Sigstore público no lockfile e nas mensagens. */
export const RAIZ_PUBLICA = 'sigstore-public';
/** Limite do arquivo da raiz (JSON do Sigstore ou chave PEM). */
export const LIMITE_DO_ARQUIVO_DA_RAIZ = 256 * 1024;

export interface RaizDeConfianca {
  /** Nome curto, citado no manifesto (`signature.trustRoot`) e gravado no lockfile. */
  readonly name: string;
  readonly kind: TipoDeRaiz;
  /** Caminho dentro de `.harness/trust/`: `trusted_root.json` (sigstore) ou chave pública PEM (key). */
  readonly file: string;
  /**
   * Donos para quem a raiz pode assinar, como `https://<host>/<dono>`. Obrigatório em `key` (uma chave sem escopo
   * assinaria qualquer pacote); em `sigstore` restringe além da identidade do workflow, que já prende ao repositório.
   */
  readonly owners: readonly string[];
}

/** A raiz pode assinar pelo repositório dado (dono na lista, sem diferenciar caixa); lista vazia = qualquer um. */
export function raizCobre(raiz: RaizDeConfianca, repositorio: string): boolean {
  if (raiz.owners.length === 0) return raiz.kind !== 'key';
  const p = partesDaUrl(repositorio.toLowerCase());
  if (!p) return false;
  const dono = `https://${p.host}/${p.owner}`;
  return raiz.owners.some((o) => o.toLowerCase() === dono);
}

/** Problemas de coerência (validação semântica da configuração). */
export function problemasNasRaizes(raizes: readonly RaizDeConfianca[]): { indice: number; mensagem: string }[] {
  const problemas: { indice: number; mensagem: string }[] = [];
  const nomes = new Set<string>();
  raizes.forEach((r, i) => {
    if (r.name === RAIZ_PUBLICA)
      problemas.push({ indice: i, mensagem: `"${RAIZ_PUBLICA}" é reservado ao Sigstore público` });
    if (nomes.has(r.name)) problemas.push({ indice: i, mensagem: `raiz "${r.name}" repetida` });
    nomes.add(r.name);
    if (!r.file.startsWith(`${PASTA_DAS_RAIZES}/`) || r.file.split('/').some((s) => s === '..' || s === '.')) {
      problemas.push({ indice: i, mensagem: `o arquivo precisa ficar dentro de ${PASTA_DAS_RAIZES}/` });
    }
    if (r.kind === 'key' && r.owners.length === 0) {
      problemas.push({ indice: i, mensagem: 'raiz de chave precisa de "owners" (para quem ela pode assinar)' });
    }
  });
  return problemas;
}
