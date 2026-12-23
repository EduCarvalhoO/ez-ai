// `package submit` (ADR-0065): monta o item que vai para a fila de aprovação do hub da empresa. Este arquivo só LÊ: a pasta
// do pacote e o que está publicado na tag; a rede do hub fica no pacote de empresa (`@ezproof/empresa`), que recebe o
// corpo pronto. O que vai para aprovação é o conteúdo da TAG publicada (o mesmo que o `apply` baixa), nunca a pasta local.
import { canonizarRepositorio, problemaNaPastaLocal } from '../configuracao/origem.js';
import { arquivosParaHash } from '../lockfile/integridade.js';
import { hashDoConteudo } from '../lockfile/hash.js';
import { validarManifesto } from '../manifesto/manifesto.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { type Contexto, formatarErros, lerPastaLocal, obterPacote } from './base.js';
import { resumirScan } from './scan.js';

const e = escaparInvisiveis;
const MANIFESTO = 'harness-package.json';
/** Mesmos tetos do contrato da fila (ADR-0065): listas de até 50 textos de até 200 caracteres, resumo de até 300. */
const MAXIMO_DE_LINHAS = 50;
const MAXIMO_DE_TEXTO = 200;
const MAXIMO_DO_RESUMO = 300;

export interface EnvioDePacote {
  /** JSON do item da fila (`PUT /v1/pacotes/fila`); o servidor reescreve quem enviou. */
  readonly corpo: string;
  readonly pacote: string;
  readonly versao: string;
  /** Linhas para o terminal: o que vai e os avisos. */
  readonly linhas: readonly string[];
}

export type ResultadoDoEnvio =
  | { readonly ok: true; readonly envio: EnvioDePacote }
  | { readonly ok: false; readonly erros: string[] };

export interface OpcoesDoEnvio {
  /** Texto curto para a fila; sem ele usa a descrição do manifesto. */
  readonly summary?: string;
}

function permissoesDeclaradas(permissoes: unknown): string[] {
  if (typeof permissoes !== 'object' || permissoes === null) return [];
  const saida: string[] = [];
  for (const [tipo, valores] of Object.entries(permissoes)) {
    if (!Array.isArray(valores)) continue;
    for (const v of valores) {
      const texto = typeof v === 'string' ? v : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
      saida.push(`${tipo}: ${texto}`.slice(0, MAXIMO_DE_TEXTO));
    }
  }
  return saida.slice(0, MAXIMO_DE_LINHAS);
}

export async function montarEnvioDePacote(
  ctx: Contexto,
  pasta: string,
  o: OpcoesDoEnvio = {},
): Promise<ResultadoDoEnvio> {
  const falha = (...erros: string[]): ResultadoDoEnvio => ({ ok: false, erros });
  const problema = problemaNaPastaLocal(pasta);
  if (problema) return falha(`pasta inválida: ${e(problema)}`);
  const local = await lerPastaLocal(ctx.arquivos, pasta);
  const textoDoManifesto = local.get(MANIFESTO);
  if (textoDoManifesto === undefined)
    return falha(`${e(pasta)}: falta ${MANIFESTO}. Confira com: ezproof package check ${e(pasta)}`);
  const m = validarManifesto(textoDoManifesto);
  if (!m.ok) return falha(...formatarErros(MANIFESTO, m.erros), `Confira com: ezproof package check ${e(pasta)}`);
  const manifesto = m.valor;
  const tag = `v${manifesto.version}`;
  let lido: Awaited<ReturnType<typeof obterPacote>>;
  try {
    lido = await obterPacote(ctx, { type: 'github', url: canonizarRepositorio(manifesto.repository) }, manifesto.name, {
      intervalo: manifesto.version,
    });
  } catch (erro: unknown) {
    return falha(
      `${e(manifesto.name)}: não achei a versão ${e(manifesto.version)} publicada em ${e(manifesto.repository)} (${e(erro instanceof Error ? erro.message : String(erro))}).`,
      `Publique primeiro: faça o push da tag ${tag} (ezproof package guide publicar) e rode este comando de novo. O que vai para aprovação é o que está na tag.`,
    );
  }
  if (lido.commit === undefined) return falha(`${e(manifesto.name)}: a tag ${tag} não resolveu para um commit.`);
  if (lido.manifesto.name !== manifesto.name || lido.manifesto.version !== manifesto.version)
    return falha(
      `a tag ${tag} publicada tem outro manifesto (${e(lido.manifesto.name)} ${e(lido.manifesto.version)}); publique a versão desta pasta.`,
    );
  const linhas: string[] = [];
  const hashLocal = hashDoConteudo(arquivosParaHash(local));
  if (!hashLocal.ok || hashLocal.valor !== lido.hash)
    linhas.push(
      'aviso: a pasta local é diferente do que está publicado na tag; o que vai para aprovação é o publicado. Se mudou algo, publique uma versão nova.',
    );
  const achados = resumirScan(lido.arquivos, 'never');
  const trancaria = resumirScan(lido.arquivos, 'high').bloqueios.length > 0;
  const status = achados.total === 0 ? 'ok' : trancaria ? 'falha' : 'atencao';
  const resumo = (o.summary ?? manifesto.description).trim().slice(0, MAXIMO_DO_RESUMO);
  const item = {
    queueVersion: 0,
    package: manifesto.name,
    version: manifesto.version,
    source: { repository: canonizarRepositorio(manifesto.repository), commit: lido.commit },
    contentHash: lido.hash,
    // O servidor troca quem enviou pela credencial; aqui só preenche o formato.
    submittedBy: { type: 'human', id: await ctx.identity.atorAtual().catch(() => 'ezproof') },
    origin: 'dev',
    submittedAt: ctx.relogio.agora().toISOString(),
    summary: resumo,
    draft: false,
    review: {
      rulesAdded: [],
      rulesLoosened: [],
      permissionsAdded: permissoesDeclaradas((manifesto as { permissions?: unknown }).permissions),
      scan: { status, findings: achados.total },
    },
  };
  linhas.unshift(
    `${e(manifesto.name)} ${e(manifesto.version)}  commit ${lido.commit.slice(0, 12)}  hash ${lido.hash.slice(0, 19)}…  scan: ${status} (${achados.total} achado(s))`,
  );
  return {
    ok: true,
    envio: { corpo: `${JSON.stringify(item)}\n`, pacote: manifesto.name, versao: manifesto.version, linhas },
  };
}
