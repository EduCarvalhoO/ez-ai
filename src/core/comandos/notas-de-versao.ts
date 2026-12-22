// Notas de versão na atualização (ADR-0058): lê o CHANGELOG.md do pacote e devolve só as seções das versões que a
// pessoa está recebendo (maiores que a instalada, até a nova). Puro.
import { lerVersao } from '../resolucao/semver.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';

const TITULO = /^#{1,3}\s*\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\]?(?:\s.*)?$/u;
const MAX_LINHAS = 40;

function maior(a: string, b: string): number {
  const x = lerVersao(a);
  const y = lerVersao(b);
  if (!x || !y) return 0;
  return x.maior - y.maior || x.menor - y.menor || x.correcao - y.correcao;
}

/** Linhas das notas entre `de` (exclusive) e `ate` (inclusive); vazio se o pacote não traz CHANGELOG ou não tem as versões. */
export function notasDeVersao(changelog: string | undefined, de: string, ate: string): string[] {
  if (changelog === undefined) return [];
  const saida: string[] = [];
  let incluir = false;
  for (const linha of changelog.split(/\r?\n/u)) {
    const t = TITULO.exec(linha);
    if (t?.[1] !== undefined) {
      incluir = maior(t[1], de) > 0 && maior(t[1], ate) <= 0;
      if (incluir) saida.push(`versão ${t[1]}`);
      continue;
    }
    if (incluir && linha.trim() !== '') saida.push(linha.trimEnd());
  }
  const limpas = saida.map(escaparInvisiveis);
  return limpas.length > MAX_LINHAS
    ? [...limpas.slice(0, MAX_LINHAS), `... mais ${limpas.length - MAX_LINHAS} linha(s) no CHANGELOG.md do pacote`]
    : limpas;
}
