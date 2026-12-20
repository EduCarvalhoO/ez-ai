// Comandos `evidence` e `evidence verify` (ADR-0047): geram e conferem, offline, a pasta de evidência para auditor.
// Só lê o log, o lockfile, a policy e o `apm.lock.yaml`; só grava dentro da pasta de saída, e nunca por cima de arquivo.
import { CAMINHO_DO_LOCKFILE_APM, lerLockfileApm } from '../apm/lockfile-apm.js';
import { lerAuditoria } from '../auditoria/registro.js';
import {
  conferirEvidencia,
  type EntradaApm,
  montarArquivos,
  montarRelatorio,
  type RegraAtiva,
  sha256,
} from '../evidencia/relatorio.js';
import { ARQUIVO_DO_MANIFESTO_DA_EMPRESA, conferirEvidenciaDaEmpresa } from '../hub/evidencia-da-empresa.js';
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

export interface OpcoesDeEvidencia {
  /** `AAAA-MM-DD`. */
  readonly from?: string;
  readonly to?: string;
  /** Pasta de saída, relativa ao projeto. Padrão: `.harness/evidence/<instante>`. */
  readonly output?: string;
  readonly dryRun: boolean;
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
      `${log.mensagem}\n${passoAPasso(ctx.arquivos.raiz, ['ez-ai audit repair --dry-run', 'ez-ai audit repair'], 'a corrente volta a fechar; depois repita "ez-ai evidence"')}`,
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
  const agora = ctx.relogio.agora().toISOString();
  const { relatorio, eventos } = montarRelatorio({
    eventos: log.eventos,
    lockfile: lock.valor,
    regras,
    ...(apm ? { apm } : {}),
    ...(opcoes.from ? { from: opcoes.from } : {}),
    ...(opcoes.to ? { to: opcoes.to } : {}),
    geradoEm: agora,
    harness: ctx.harness,
  });
  const arquivos = montarArquivos(relatorio, eventos);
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
  return {
    code: 0,
    output: [
      `Relatório de evidência gravado em ${escaparInvisiveis(pasta)}/ (${resumo}).`,
      `Hash do manifesto (guarde ou assine à parte): sha256:${sha256(arquivos.get('manifest.json') ?? '')}`,
      'Mapeamento de controles é rascunho e só "apoia" o controle; não é parecer de conformidade.',
      'Para conferir, em qualquer máquina: ez-ai evidence verify <pasta> (offline).',
    ],
    erros: avisos,
  };
}

export const MAXIMO_DE_ARQUIVOS_NA_EVIDENCIA = 20;
/** Evidência da empresa: 4 arquivos por corrente, mais o resumo; folga para centenas de repositórios e devs. */
export const MAXIMO_DE_ARQUIVOS_NA_EVIDENCIA_DA_EMPRESA = 20_000;
/** Teto de tamanho total (caracteres) lido pelo `evidence verify` da empresa (B4). */
export const MAXIMO_DE_BYTES_NA_EVIDENCIA_DA_EMPRESA = 512 * 1024 * 1024;

async function verificarEvidenciaDaEmpresa(
  arquivos: SistemaDeArquivos,
  nomes: readonly string[],
  esperado: string | undefined,
): Promise<ResultadoDoComando> {
  if (nomes.length > MAXIMO_DE_ARQUIVOS_NA_EVIDENCIA_DA_EMPRESA) {
    return erro(
      `Evidência da empresa NÃO confere: a pasta tem ${nomes.length} arquivos (limite ${MAXIMO_DE_ARQUIVOS_NA_EVIDENCIA_DA_EMPRESA}).`,
    );
  }
  const mapa = new Map<string, string>();
  let bytes = 0;
  for (const caminho of nomes) {
    const conteudo = await arquivos.read(caminho);
    bytes += conteudo.length;
    if (bytes > MAXIMO_DE_BYTES_NA_EVIDENCIA_DA_EMPRESA) {
      return erro(
        `Evidência da empresa NÃO confere: a pasta passa de ${MAXIMO_DE_BYTES_NA_EVIDENCIA_DA_EMPRESA} bytes.`,
      );
    }
    mapa.set(caminho, conteudo);
  }
  const hash = `sha256:${sha256(mapa.get(ARQUIVO_DO_MANIFESTO_DA_EMPRESA) ?? '')}`;
  if (esperado !== undefined && esperado !== hash) {
    return erro(
      `Evidência da empresa NÃO confere: o hash do manifesto é ${hash}, diferente do esperado (${escaparInvisiveis(esperado)}).`,
    );
  }
  const r = conferirEvidenciaDaEmpresa(mapa);
  if (!r.ok) return erro('Evidência da empresa NÃO confere:', ...r.problemas.map((p) => `  - ${p}`));
  return {
    code: 0,
    output: [
      `Evidência da empresa confere: ${r.correntes} corrente(s), ${r.eventos} evento(s), ${mapa.size} arquivo(s) com hash correto.`,
      `Hash do manifesto da empresa: ${hash}${esperado === undefined ? ' (compare com o que foi anotado na entrega; use --expect para conferir sozinho)' : ' (igual ao esperado)'}`,
    ],
    erros: [],
  };
}

/**
 * Confere uma pasta de evidência. A conferência prova que a pasta é coerente por dentro; para provar que é a pasta
 * original, passe `esperado` (`sha256:<hex>` do manifesto, anotado quando o relatório foi gerado ou assinado à parte).
 */
export async function verificarEvidencia(arquivos: SistemaDeArquivos, esperado?: string): Promise<ResultadoDoComando> {
  const nomes = await arquivos.listar('');
  if (nomes.includes(ARQUIVO_DO_MANIFESTO_DA_EMPRESA)) return verificarEvidenciaDaEmpresa(arquivos, nomes, esperado);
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
      `Hash do manifesto: ${hash}${esperado === undefined ? ' (compare com o que foi anotado na entrega; use --expect para conferir sozinho)' : ' (igual ao esperado)'}`,
    ],
    erros: [],
  };
}
