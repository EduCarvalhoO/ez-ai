// `package submit` (ADR-0065): monta o item que vai para a fila de aprovação do hub da empresa. Este arquivo só LÊ: a pasta
// do pacote (ou a configuração do projeto) e o que está publicado na tag; a rede do hub fica no pacote de empresa
// (`@ezproof/empresa`), que recebe o corpo pronto. O que vai para aprovação é o conteúdo da TAG publicada (o mesmo que o
// `apply` baixa), nunca a pasta local.
import { diferencaDePermissoes } from '../manifesto/permissoes.js';
import { canonizarRepositorio, problemaNaPastaLocal } from '../configuracao/origem.js';
import { hashDoConteudo } from '../lockfile/hash.js';
import { arquivosParaHash } from '../lockfile/integridade.js';
import { type Manifesto, validarManifesto } from '../manifesto/manifesto.js';
import { type Afrouxamento, afrouxamentosDePolicy } from '../policy/afrouxamentos.js';
import { type Policy, type Regra, validarPolicy } from '../policy/policy.js';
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
  /**
   * Última versão deste pacote aprovada no painel (quem sabe é o hub; o pacote de empresa informa). Com ela, o envio
   * diz o que mudou desde o que a empresa já aceitou: regras novas, regras afrouxadas e permissões novas. Sem ela
   * (primeiro envio), tudo aparece como novo.
   */
  readonly base?: { readonly version: string; readonly commit: string };
}

/** Lista para a fila dentro dos tetos do contrato; passou, a última linha avisa quantas ficaram de fora. */
function dentroDoTeto(todas: readonly string[], onde: string): string[] {
  if (todas.length <= MAXIMO_DE_LINHAS && todas.every((t) => t.length <= MAXIMO_DE_TEXTO)) return [...todas];
  const cabem = todas.slice(0, MAXIMO_DE_LINHAS - 1).map((t) => t.slice(0, MAXIMO_DE_TEXTO));
  return [...cabem, `… e mais ${todas.length - cabem.length} item(ns) ou texto cortado: confira ${onde} na origem`];
}

/** Policies de um pacote, por id do componente. Policy ilegível entra em `ilegiveis` (não dá para comparar). */
function policiesDoConteudo(
  manifesto: Manifesto,
  arquivos: ReadonlyMap<string, string>,
): { readonly policies: Map<string, Policy>; readonly ilegiveis: string[] } {
  const policies = new Map<string, Policy>();
  const ilegiveis: string[] = [];
  for (const c of manifesto.components.filter((x) => x.type === 'policy')) {
    const texto = arquivos.get(c.file);
    // Pacote de regras da organização aceita campos que o de pacote comum não aceita: vale o nível que validar.
    const lida =
      texto === undefined ? undefined : [validarPolicy(texto, 'organization'), validarPolicy(texto, 'package')];
    const ok = lida?.find((r) => r.ok);
    if (ok?.ok) policies.set(c.id, ok.valor);
    else ilegiveis.push(c.id);
  }
  return { policies, ilegiveis };
}

const regraEmPalavras = (policy: string, r: Regra): string =>
  `${policy} · ${r.id}: ${r.effect} em ${r.category}${r.critical ? ' (crítica)' : ''}`;

function afrouxamentoEmPalavras(policy: string, a: Afrouxamento): string {
  const regra = `${policy} · ${a.rule}`;
  switch (a.type) {
    case 'rule-removed':
      return `${regra}: regra removida`;
    case 'rule-changed':
      return `${regra}: mudou ${a.campo === 'category' ? 'a categoria' : 'a marca'} (deixou de cobrir o que cobria)`;
    case 'effect-downgraded':
      return `${regra}: efeito enfraquecido de ${a.antes} para ${a.depois}`;
    case 'pattern-removed':
      return `${regra}: deixou de cobrir o padrão ${a.item}`;
    case 'exception-widened':
      return `${regra}: exceção nova ${a.item}`;
    case 'packages-narrowed':
      return `${regra}: passou a valer para menos pacotes`;
    case 'critical-disabled':
      return `${regra}: deixou de ser crítica`;
  }
}

/** Regras novas e regras afrouxadas da versão enviada em relação à base (sem base: todas as regras são novas). */
function mudancasDeRegras(
  novo: { readonly manifesto: Manifesto; readonly arquivos: ReadonlyMap<string, string> },
  base: { readonly manifesto: Manifesto; readonly arquivos: ReadonlyMap<string, string> } | undefined,
): { readonly novas: string[]; readonly afrouxadas: string[] } {
  const depois = policiesDoConteudo(novo.manifesto, novo.arquivos);
  const antes = base ? policiesDoConteudo(base.manifesto, base.arquivos) : undefined;
  const novas: string[] = [];
  const afrouxadas: string[] = [];
  for (const id of depois.ilegiveis) novas.push(`${id}: policy que não valida; confira o arquivo na origem`);
  for (const [id, policy] of depois.policies) {
    const antiga = antes?.policies.get(id);
    const conhecidas = new Set((antiga?.rules ?? []).map((r) => r.id));
    for (const r of policy.rules) if (!conhecidas.has(r.id)) novas.push(regraEmPalavras(id, r));
  }
  if (antes !== undefined) {
    const vazia: Policy = { policyVersion: 0, rules: [] };
    for (const [id, antiga] of antes.policies) {
      // Policy que a versão nova não traz mais (ou que deixou de validar): tudo o que ela restringia conta como afrouxado.
      const atual = depois.policies.get(id) ?? vazia;
      for (const a of afrouxamentosDePolicy(antiga, atual)) afrouxadas.push(afrouxamentoEmPalavras(id, a));
    }
    for (const id of antes.ilegiveis)
      afrouxadas.push(`${id}: a policy da versão aprovada não valida mais; não deu para comparar`);
  }
  // Sem teto aqui: quem monta o item conta o total antes de cortar.
  return { novas, afrouxadas };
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
  return todas;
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
  // Comparação com o que a empresa já aprovou (a base vem do hub). A base é lida pelo COMMIT aprovado, não pela tag:
  // mover ou apagar a tag antiga não esconde o que afrouxou. Se mesmo assim não der para ler, o gestor fica sabendo
  // pela própria lista de regras afrouxadas (o aviso não fica só no terminal de quem envia).
  let base: Awaited<ReturnType<typeof obterPacote>> | undefined;
  let semComparacao: string | undefined;
  if (o.base !== undefined && o.base.version !== manifesto.version) {
    try {
      const lida = await obterPacote(
        ctx,
        { type: 'github', url: canonizarRepositorio(manifesto.repository) },
        manifesto.name,
        { commit: o.base.commit },
      );
      if (lida.manifesto.name !== manifesto.name || lida.manifesto.version !== o.base.version)
        throw new Error('o commit aprovado tem outro manifesto');
      base = lida;
    } catch (erro: unknown) {
      semComparacao = `não foi possível comparar com a versão aprovada ${o.base.version}: confira regras e permissões na origem antes de aprovar`;
      linhas.push(
        `aviso: não consegui comparar com a versão aprovada ${e(o.base.version)} (${e(erro instanceof Error ? erro.message : String(erro)).replace(/[\r\n]+/g, ' ')}); o gestor será avisado de que não houve comparação.`,
      );
    }
  }
  const comparadas = mudancasDeRegras(lido, base);
  const regras = {
    novas: comparadas.novas,
    afrouxadas: semComparacao === undefined ? comparadas.afrouxadas : [semComparacao, ...comparadas.afrouxadas],
  };
  const permissoesDaBase = new Set(base ? permissoesDeclaradas(base.manifesto) : []);
  const permissoesNovas = permissoesDeclaradas(lido.manifesto).filter((x) => !permissoesDaBase.has(x));
  // Com base, entra também o que o `update` já trata como aumento (ADR-0027): componente novo e troca do que um
  // componente executa (comando de hook ou de servidor MCP), mesmo com as permissões declaradas iguais.
  if (base !== undefined)
    for (const a of diferencaDePermissoes(base.manifesto, lido.manifesto)) {
      if (a.type === 'componente-novo') permissoesNovas.unshift(`${a.componente}: componente novo`);
      else if (a.type === 'execucao-alterada')
        permissoesNovas.unshift(`${a.componente} · ${a.campo} mudou: de "${a.antes}" para "${a.depois}"`);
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
    // Calculado nesta máquina, a partir da tag publicada: a tela diz ao gestor que foi informado por quem enviou.
    review: {
      rulesAdded: dentroDoTeto(regras.novas, 'as regras'),
      rulesLoosened: dentroDoTeto(regras.afrouxadas, 'as regras'),
      permissionsAdded: dentroDoTeto(permissoesNovas, 'o manifesto'),
      scan: { status, findings: achados.total },
    },
  };
  linhas.push(
    base
      ? `comparado com a versão aprovada ${e(base.manifesto.version)}: ${regras.novas.length} regra(s) nova(s), ${comparadas.afrouxadas.length} afrouxada(s), ${permissoesNovas.length} permissão(ões) nova(s).`
      : `sem versão aprovada para comparar: ${regras.novas.length} regra(s) e ${permissoesNovas.length} permissão(ões) vão como novas.`,
  );
  for (const a of comparadas.afrouxadas.slice(0, MAXIMO_DE_LINHAS)) linhas.push(`  regra afrouxada: ${e(a)}`);
  linhas.unshift(
    `${e(manifesto.name)} ${e(manifesto.version)}  commit ${lido.commit.slice(0, 12)}  hash ${lido.hash.slice(0, 19)}…  scan: ${status} (${achados.total} achado(s))`,
  );
  return {
    ok: true,
    envio: { corpo: `${JSON.stringify(item)}\n`, pacote: manifesto.name, versao: manifesto.version, linhas },
  };
}
