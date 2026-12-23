// Comandos `evidence` e `evidence verify` (ADR-0047): geram e conferem, offline, a pasta de evidência para auditor.
// Só lê o log, o lockfile, a policy e o `apm.lock.yaml`; só grava dentro da pasta de saída, e nunca por cima de arquivo.
import type { VerificadorDeAssinatura } from '../assinatura/assinatura.js';
import { impressaoDaChave } from '../assinatura/chave.js';
import { CAMINHO_DO_LOCKFILE_APM, lerLockfileApm } from '../apm/lockfile-apm.js';
import { RefInexistente } from '../auditoria/ficha.js';
import { lerAuditoria } from '../auditoria/registro.js';
import {
  conferirEvidencia,
  type EntradaApm,
  montarArquivos,
  montarRelatorio,
  type RegraAtiva,
  sha256,
} from '../evidencia/relatorio.js';
import type { EntradaDeConciliacao } from '../evidencia/mudancas.js';
import type { Lockfile } from '../lockfile/lockfile.js';
import { validarManifesto } from '../manifesto/manifesto.js';
import { validarPolicy } from '../policy/policy.js';
import type { SistemaDeArquivos } from '../portas/index.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import {
  type Contexto,
  carregarConfiguracao,
  carregarLockfile,
  lerSeExiste,
  PASTA_DOS_PACOTES,
  passoAPasso,
  type ResultadoDoComando,
} from './base.js';
import { CAMINHO_DA_POLICY_DO_PROJETO } from './politicas.js';

/** Bundle da assinatura do manifesto da evidência (ADR-0050); fica fora do manifesto, porque assina o hash dele. */
export const ARQUIVO_DA_ASSINATURA_DA_EVIDENCIA = 'manifest.sigstore.json';

/** Conferência de quem emitiu: o verificador e a chave pública PEM da empresa. */
export interface ConferenciaDoEmissor {
  readonly verificador: VerificadorDeAssinatura;
  readonly chavePublica: string;
}

export interface OpcoesDeEvidencia {
  /**
   * Assina o hash do manifesto com a chave privada da empresa (`--sign`, variável EZPROOF_SIGNING_KEY). Quem assina é o
   * pacote @ezproof/empresa (ADR-0054); o núcleo só grava o resultado. Deve lançar se a chave não servir.
   */
  readonly assinador?: {
    readonly assinar: (hashDoManifesto: string) => { readonly assinatura: string; readonly impressao: string };
  };
  /** `AAAA-MM-DD`. */
  readonly from?: string;
  readonly to?: string;
  /** Pasta de saída, relativa ao projeto. Padrão: `.harness/evidence/<instante>`. */
  readonly output?: string;
  readonly dryRun: boolean;
  /** Caminhos viram hash no relatório e no trecho do log (ADR-0068). */
  readonly redactPaths?: boolean;
  /** Concilia os commits da branch principal no período com as fichas; precisa de git (ADR-0068). */
  readonly reconcile?: boolean;
  /** Branch principal da conciliação; padrão: origin/main, depois main. */
  readonly main?: string;
}

export const PADRAO_DE_DATA = /^\d{4}-\d{2}-\d{2}$/;

const erro = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

/** Regras de policy em vigor que o relatório lista: a do projeto e os componentes `policy` dos pacotes instalados. */
export async function regrasAtivas(
  arquivos: SistemaDeArquivos,
  lock: Lockfile,
  organizacao: string | undefined,
): Promise<{ readonly regras: RegraAtiva[]; readonly avisos: string[] }> {
  const regras: RegraAtiva[] = [];
  const avisos: string[] = [];
  const projeto = await lerSeExiste(arquivos, CAMINHO_DA_POLICY_DO_PROJETO);
  if (projeto !== undefined) {
    const p = validarPolicy(projeto, 'project');
    if (p.ok) {
      for (const r of p.valor.rules) {
        regras.push({ id: r.id, effect: r.effect, category: r.category, level: 'project', source: 'project' });
      }
    } else
      avisos.push(`aviso: ${CAMINHO_DA_POLICY_DO_PROJETO} inválido; as regras do projeto ficaram fora do relatório.`);
  }
  for (const pacote of lock.packages) {
    const pasta = `${PASTA_DOS_PACOTES}/${pacote.name}`;
    const manifestoTexto = await lerSeExiste(arquivos, `${pasta}/harness-package.json`);
    if (manifestoTexto === undefined) continue;
    const m = validarManifesto(manifestoTexto);
    if (!m.ok) continue;
    for (const c of m.valor.components.filter((x) => x.type === 'policy')) {
      const texto = await lerSeExiste(arquivos, `${pasta}/${c.file}`);
      const p = texto === undefined ? undefined : validarPolicy(texto, 'package');
      if (!p?.ok) {
        avisos.push(`aviso: policy "${escaparInvisiveis(c.id)}" do pacote ${escaparInvisiveis(pacote.name)} ilegível.`);
        continue;
      }
      const nivel = organizacao === pacote.name ? 'organization' : 'package';
      for (const r of p.valor.rules) {
        regras.push({ id: r.id, effect: r.effect, category: r.category, level: nivel, source: pacote.name });
      }
    }
  }
  return { regras, avisos };
}

export async function gerarEvidencia(ctx: Contexto, opcoes: OpcoesDeEvidencia): Promise<ResultadoDoComando> {
  for (const [nome, v] of [
    ['--from', opcoes.from],
    ['--to', opcoes.to],
  ] as const) {
    if (v !== undefined && !PADRAO_DE_DATA.test(v)) return erro(`${nome} usa o formato AAAA-MM-DD (ex.: 2026-12-01)`);
  }
  if (opcoes.from !== undefined && opcoes.to !== undefined && opcoes.from > opcoes.to) {
    return erro('--from é depois de --to');
  }
  const config = await carregarConfiguracao(ctx.arquivos);
  if (!config.ok) return erro(...config.erros);
  const lock = await carregarLockfile(ctx.arquivos);
  if (!lock.ok) return erro(...lock.erros);
  const log = await lerAuditoria(ctx.arquivos);
  if (!log.ok) {
    return erro(
      `${log.mensagem}\n${passoAPasso(ctx.arquivos.raiz, ['ezproof audit repair --dry-run', 'ezproof audit repair'], 'a corrente volta a fechar; depois repita "ezproof evidence"')}`,
    );
  }
  const { regras, avisos } = await regrasAtivas(ctx.arquivos, lock.valor, config.valor.organizationPolicy);
  const apmTexto = await lerSeExiste(ctx.arquivos, CAMINHO_DO_LOCKFILE_APM);
  let apm: EntradaApm;
  if (apmTexto !== undefined) {
    const lido = lerLockfileApm(apmTexto);
    apm = lido.ok
      ? { ok: true, valor: lido.valor }
      : { ok: false, erro: lido.erros.map((e) => `${e.caminho} ${e.mensagem}`.trim()).join('; ') };
  }
  let conciliacao: EntradaDeConciliacao | undefined;
  if (opcoes.reconcile) {
    if (ctx.leitorDeGit === undefined) return erro('--reconcile precisa ler o git, que este ambiente não tem.');
    let falhaDaLeitura = '';
    for (const ref of opcoes.main !== undefined ? [opcoes.main] : ['origin/main', 'main']) {
      try {
        conciliacao = { ref, ...(await ctx.leitorDeGit.commitsDaPrincipal(ref, opcoes.from, opcoes.to)) };
        break;
      } catch (e) {
        falhaDaLeitura = e instanceof Error ? e.message : String(e);
        // Só a ref que NÃO existe passa para a próxima candidata; qualquer outra falha (ambígua, git quebrado) para aqui.
        if (!(e instanceof RefInexistente)) return erro(`--reconcile: ${escaparInvisiveis(falhaDaLeitura)}`);
      }
    }
    if (conciliacao === undefined)
      return erro(`--reconcile: ${escaparInvisiveis(falhaDaLeitura)} Informe --main <branch>.`);
  }
  const agora = ctx.relogio.agora().toISOString();
  const { relatorio, eventos } = montarRelatorio({
    eventos: log.eventos,
    lockfile: lock.valor,
    regras,
    ...(apm ? { apm } : {}),
    ...(opcoes.from ? { from: opcoes.from } : {}),
    ...(opcoes.to ? { to: opcoes.to } : {}),
    ...(opcoes.redactPaths ? { redactPaths: true } : {}),
    ...(conciliacao ? { conciliacao } : {}),
    geradoEm: agora,
    harness: ctx.harness,
  });
  const arquivos = montarArquivos(relatorio, eventos);
  const hashDoManifesto = `sha256:${sha256(arquivos.get('manifest.json') ?? '')}`;
  let assinatura: { readonly assinatura: string; readonly impressao: string } | undefined;
  if (opcoes.assinador !== undefined) {
    try {
      assinatura = opcoes.assinador.assinar(hashDoManifesto);
    } catch {
      // Nunca ecoa a chave nem a mensagem da biblioteca.
      return erro(
        'a chave em EZPROOF_SIGNING_KEY não é uma chave privada PEM EC (P-256) ou RSA válida; nada foi gravado.',
      );
    }
  }
  const pasta = opcoes.output ?? `.harness/evidence/${agora.replace(/[:.]/g, '-')}`;
  const resumo = `${relatorio.installed.length} pacote(s), ${eventos.length} evento(s) no período, ${relatorio.controls.filter((c) => c.status === 'evidenced').length}/${relatorio.controls.length} controle(s) com evidência`;
  if (opcoes.dryRun) {
    return {
      code: 0,
      output: [
        `dry-run: nada foi gravado. Geraria em ${escaparInvisiveis(pasta)}/: ${[...arquivos.keys()].join(', ')}`,
        resumo,
      ],
      erros: avisos,
    };
  }
  for (const [nome, conteudo] of arquivos) {
    // criarExclusivo recusa arquivo que já existe, sem checar e usar o mesmo caminho depois.
    if (!(await ctx.arquivos.criarExclusivo(`${pasta}/${nome}`, conteudo))) {
      return erro(
        `${escaparInvisiveis(pasta)}/${nome} já existe; escolha outra pasta com --output (nada é sobrescrito).`,
      );
    }
  }
  if (assinatura !== undefined) {
    if (!(await ctx.arquivos.criarExclusivo(`${pasta}/${ARQUIVO_DA_ASSINATURA_DA_EVIDENCIA}`, assinatura.assinatura))) {
      return erro(`${escaparInvisiveis(pasta)}/${ARQUIVO_DA_ASSINATURA_DA_EVIDENCIA} já existe; nada é sobrescrito.`);
    }
  }
  return {
    code: 0,
    output: [
      `Relatório de evidência gravado em ${escaparInvisiveis(pasta)}/ (${resumo}).`,
      assinatura !== undefined
        ? `Manifesto ${hashDoManifesto} assinado pela chave ${assinatura.impressao} (${ARQUIVO_DA_ASSINATURA_DA_EVIDENCIA}). Quem confere: ezproof evidence verify <pasta> --key <chave-publica.pem>`
        : `Hash do manifesto (guarde, ou gere assinado com --sign e EZPROOF_SIGNING_KEY): ${hashDoManifesto}`,
      'Mapeamento de controles é rascunho e só "apoia" o controle; não é parecer de conformidade.',
      'Para conferir, em qualquer máquina: ezproof evidence verify <pasta> (offline).',
    ],
    erros: avisos,
  };
}

export const MAXIMO_DE_ARQUIVOS_NA_EVIDENCIA = 20;
/** Manifesto da evidência da empresa (vários repositórios); quem confere é o pacote @ezproof/empresa (ADR-0054). */
export const ARQUIVO_DO_MANIFESTO_DA_EMPRESA = 'company-manifest.json';

type ConferenciaInterna = ResultadoDoComando & { readonly hashDoManifesto?: string };

/** Conferência da evidência da empresa, fornecida pelo pacote de empresa (ausente = recusa com a explicação). */
export type VerificadorDaEvidenciaDaEmpresa = (
  arquivos: SistemaDeArquivos,
  nomes: readonly string[],
  esperado: string | undefined,
) => Promise<ConferenciaInterna>;

/**
 * Confere uma pasta de evidência. A conferência prova que a pasta é coerente por dentro; para provar que é a pasta
 * original, passe `esperado` (`sha256:<hex>` do manifesto, anotado quando o relatório foi gerado ou assinado à parte).
 */
export async function verificarEvidencia(
  arquivos: SistemaDeArquivos,
  esperado?: string,
  emissor?: ConferenciaDoEmissor,
  daEmpresa?: VerificadorDaEvidenciaDaEmpresa,
): Promise<ResultadoDoComando> {
  const todos = await arquivos.listar('');
  const temAssinatura = todos.includes(ARQUIVO_DA_ASSINATURA_DA_EVIDENCIA);
  const nomes = todos.filter((n) => n !== ARQUIVO_DA_ASSINATURA_DA_EVIDENCIA);
  const { hashDoManifesto, ...r } = nomes.includes(ARQUIVO_DO_MANIFESTO_DA_EMPRESA)
    ? await (daEmpresa?.(arquivos, nomes, esperado) ??
        Promise.resolve<ConferenciaInterna>(
          erro(
            'Esta pasta é uma evidência da empresa (vários repositórios), conferida pelo pacote @ezproof/empresa, que não está instalado. Veja docs/guias/licenca.md.',
          ),
        ))
    : await verificarEvidenciaDoProjeto(arquivos, nomes, esperado);
  if (r.code !== 0 || hashDoManifesto === undefined) return r;
  // O hash assinado é o do manifesto que a conferência leu (uma leitura só: sem trocar a pasta entre as duas).
  const hash = hashDoManifesto;
  if (emissor === undefined) {
    return temAssinatura
      ? {
          ...r,
          output: [
            ...r.output,
            `A pasta traz ${ARQUIVO_DA_ASSINATURA_DA_EVIDENCIA}: para conferir quem emitiu, repita com --key <chave-publica.pem> da empresa.`,
          ],
        }
      : r;
  }
  if (!temAssinatura)
    return erro(
      `Evidência sem assinatura: falta ${ARQUIVO_DA_ASSINATURA_DA_EVIDENCIA}; quem emitiu não pode ser conferido.`,
    );
  let impressao: string;
  try {
    impressao = impressaoDaChave(emissor.chavePublica);
  } catch {
    return erro('a chave passada em --key não é uma chave pública PEM válida.');
  }
  const conferido = await emissor.verificador.verificar({
    bundle: await arquivos.read(ARQUIVO_DA_ASSINATURA_DA_EVIDENCIA),
    artefato: hash,
    identity: 'key:evidence',
    issuer: 'key',
    raiz: { kind: 'key', conteudo: emissor.chavePublica },
  });
  if (!conferido.ok) {
    return erro(
      `Evidência NÃO confere: a assinatura não é desta chave (${impressao}) ou o manifesto mudou: ${escaparInvisiveis(conferido.reason)}.`,
    );
  }
  return { ...r, output: [...r.output, `Emitida pela chave ${impressao}: assinatura do manifesto conferida.`] };
}

async function verificarEvidenciaDoProjeto(
  arquivos: SistemaDeArquivos,
  nomes: readonly string[],
  esperado: string | undefined,
): Promise<ConferenciaInterna> {
  if (nomes.length > MAXIMO_DE_ARQUIVOS_NA_EVIDENCIA) {
    return erro(`Evidência NÃO confere: a pasta tem ${nomes.length} arquivos; uma evidência tem só 4.`);
  }
  const mapa = new Map<string, string>();
  for (const caminho of nomes) mapa.set(caminho, await arquivos.read(caminho));
  const r = conferirEvidencia(mapa);
  const hash = `sha256:${sha256(mapa.get('manifest.json') ?? '')}`;
  if (esperado !== undefined && esperado !== hash) {
    return erro(
      `Evidência NÃO confere: o hash do manifesto é ${hash}, diferente do esperado (${escaparInvisiveis(esperado)}).`,
    );
  }
  if (!r.ok) return erro('Evidência NÃO confere:', ...r.problemas.map((p) => `  - ${p}`));
  return {
    code: 0,
    output: [
      `Evidência confere: ${mapa.size} arquivo(s) com hash correto e corrente do log fechada (${r.eventos} evento(s)).`,
      `Escopo: confere a pasta contra o próprio manifesto, não contra o log atual do projeto.${esperado === undefined ? ' Para provar que é a pasta original, use --expect com o hash guardado (ou --key, se foi assinada).' : ''}`,
      `Hash do manifesto: ${hash}${esperado === undefined ? ' (compare com o que foi anotado na entrega; use --expect para conferir sozinho)' : ' (igual ao esperado)'}`,
    ],
    erros: [],
    hashDoManifesto: hash,
  };
}
