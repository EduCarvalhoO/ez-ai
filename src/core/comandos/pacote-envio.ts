// `package submit` (ADR-0065): monta o item que vai para a fila de aprovação do hub da empresa. Este arquivo só LÊ: a pasta
// do pacote (ou a configuração do projeto) e o que está publicado na tag; a rede do hub fica no pacote de empresa
// (`@ezproof/empresa`), que recebe o corpo pronto. O que vai para aprovação é o conteúdo da TAG publicada (o mesmo que o
// `apply` baixa), nunca a pasta local.
import { canonizarRepositorio, problemaNaPastaLocal } from '../configuracao/origem.js';
import { hashDoConteudo } from '../lockfile/hash.js';
import { arquivosParaHash } from '../lockfile/integridade.js';
import { type Manifesto, validarManifesto } from '../manifesto/manifesto.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { carregarConfigELock, type Contexto, formatarErros, lerPastaLocal, obterPacote } from './base.js';
import { resumirScan } from './scan.js';

const e = escaparInvisiveis;
const MANIFESTO = 'harness-package.json';
/** Mesmos tetos do contrato da fila (ADR-0065): listas de até 50 textos de até 200 caracteres, resumo de até 300. */
const MAXIMO_DE_LINHAS = 50;
const MAXIMO_DE_TEXTO = 200;
const MAXIMO_DO_RESUMO = 300;
/** `<login>/<pacote>` ou `<login>/<pacote>@<versão>`: pacote já instalado no projeto (oficial, de norma, da empresa). */
const REFERENCIA =
  /^([a-z0-9](?:-?[a-z0-9]){0,38}\/[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?)(?:@(\d{1,6}\.\d{1,6}\.\d{1,6}))?$/;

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

/** Permissões declaradas por cada componente, uma por linha; passou do teto, a última linha avisa quantas ficaram de fora. */
function permissoesDeclaradas(manifesto: Manifesto): string[] {
  const todas: string[] = [];
  for (const c of manifesto.components) {
    const permissoes: unknown = (c as { permissions?: unknown }).permissions;
    if (typeof permissoes !== 'object' || permissoes === null) continue;
    for (const [tipo, valores] of Object.entries(permissoes)) {
      if (!Array.isArray(valores)) continue;
      for (const v of valores) {
        const texto = typeof v === 'string' ? v : JSON.stringify(v);
        todas.push(`${c.id} · ${tipo}: ${texto}`);
      }
    }
  }
  const cabem = todas.slice(0, MAXIMO_DE_LINHAS - 1).map((t) => t.slice(0, MAXIMO_DE_TEXTO));
  if (todas.length <= MAXIMO_DE_LINHAS && todas.every((t) => t.length <= MAXIMO_DE_TEXTO)) return todas;
  const cortadas = todas.length - cabem.length;
  return [...cabem, `… e mais ${cortadas} item(ns) ou texto cortado: confira o manifesto na origem`];
}

/** Manifesto de partida: da pasta local, ou do projeto quando o argumento é `<login>/<pacote>[@versão]`. */
async function origemDoEnvio(
  ctx: Contexto,
  alvo: string,
): Promise<
  | { ok: true; manifesto: Pick<Manifesto, 'name' | 'version' | 'repository'>; local?: ReadonlyMap<string, string> }
  | { ok: false; erros: string[] }
> {
  const ref = REFERENCIA.exec(alvo);
  if (ref?.[1] !== undefined && !alvo.includes('..')) {
    const carregado = await carregarConfigELock(ctx.arquivos);
    if (!carregado.ok) return { ok: false, erros: [...carregado.erros] };
    const p = carregado.config.packages.find((c) => c.name === ref[1]);
    if (p === undefined || p.source.type !== 'github')
      return { ok: false, erros: [`${e(ref[1])}: não é um pacote de repositório da configuração deste projeto.`] };
    const travado = carregado.lock.packages.find((t) => t.name === ref[1]);
    const versao = ref[2] ?? travado?.version;
    if (versao === undefined)
      return { ok: false, erros: [`${e(ref[1])}: informe a versão (${e(ref[1])}@x.y.z); ainda não está no lockfile.`] };
    return { ok: true, manifesto: { name: p.name, version: versao, repository: p.source.url } };
  }
  const problema = problemaNaPastaLocal(alvo);
  if (problema) return { ok: false, erros: [`pasta inválida: ${e(problema)}`] };
  const local = await lerPastaLocal(ctx.arquivos, alvo);
  const texto = local.get(MANIFESTO);
  if (texto === undefined)
    return {
      ok: false,
      erros: [`${e(alvo)}: falta ${MANIFESTO}. Confira com: ezproof package check ${e(alvo)}`],
    };
  const m = validarManifesto(texto);
  if (!m.ok)
    return {
      ok: false,
      erros: [...formatarErros(MANIFESTO, m.erros), `Confira com: ezproof package check ${e(alvo)}`],
    };
  return { ok: true, manifesto: m.valor, local };
}

export async function montarEnvioDePacote(
  ctx: Contexto,
  alvo: string,
  o: OpcoesDoEnvio = {},
): Promise<ResultadoDoEnvio> {
  const falha = (...erros: string[]): ResultadoDoEnvio => ({ ok: false, erros });
  const origem = await origemDoEnvio(ctx, alvo);
  if (!origem.ok) return origem;
  const { manifesto, local } = origem;
  const tag = `v${manifesto.version}`;
  let lido: Awaited<ReturnType<typeof obterPacote>>;
  try {
    lido = await obterPacote(ctx, { type: 'github', url: canonizarRepositorio(manifesto.repository) }, manifesto.name, {
      intervalo: manifesto.version,
    });
  } catch (erro: unknown) {
    return falha(
      `${e(manifesto.name)}: não consegui ler a versão ${e(manifesto.version)} em ${e(manifesto.repository)}: ${e(erro instanceof Error ? erro.message : String(erro))}`,
      `Se a versão ainda não foi publicada, faça o push da tag ${tag} (ezproof package guide publish) e rode de novo. Versão de pré-lançamento (com "-") não entra na fila. O que vai para aprovação é o que está na tag.`,
    );
  }
  if (lido.commit === undefined) return falha(`${e(manifesto.name)}: a tag ${tag} não resolveu para um commit.`);
  if (lido.manifesto.name !== manifesto.name || lido.manifesto.version !== manifesto.version)
    return falha(
      `a tag ${tag} publicada tem outro manifesto (${e(lido.manifesto.name)} ${e(lido.manifesto.version)}); publique a versão pedida.`,
    );
  const linhas: string[] = [];
  if (local !== undefined) {
    const hashLocal = hashDoConteudo(arquivosParaHash(local));
    if (!hashLocal.ok || hashLocal.valor !== lido.hash)
      linhas.push(
        'aviso: a pasta local é diferente do que está publicado na tag; o que vai para aprovação é o publicado. Se mudou algo, publique uma versão nova.',
      );
  }
  const achados = resumirScan(lido.arquivos, 'never');
  const trancaria = resumirScan(lido.arquivos, 'high').bloqueios.length > 0;
  const status = achados.total === 0 ? 'ok' : trancaria ? 'falha' : 'atencao';
  const resumo = (o.summary ?? lido.manifesto.description).trim().slice(0, MAXIMO_DO_RESUMO);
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
    // Regras novas e afrouxadas ainda não são calculadas aqui: a tela mostra "nenhuma informada" e manda conferir a origem.
    review: {
      rulesAdded: [],
      rulesLoosened: [],
      permissionsAdded: permissoesDeclaradas(lido.manifesto),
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
