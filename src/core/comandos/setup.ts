// `ez-ai setup` e atualização automática dos pacotes oficiais (ADR-0052). O setup junta numa ordem só o que o dev fazia
// à mão: init, origens (as oficiais já vêm liberadas), add do workflow-feature e dos pacotes de norma pedidos, catálogo
// oficial e apply. Ele nunca aceita permissão nem aprovação própria sozinho: isso continua sendo da pessoa.
import { canonizarRepositorio, ORIGENS_OFICIAIS } from '../configuracao/origem.js';
import { escaparInvisiveis as e } from '../seguranca/caminhos.js';
import {
  CAMINHO_DA_CONFIGURACAO,
  type Contexto,
  carregarConfiguracao,
  formatarErros,
  type ResultadoDoComando,
} from './base.js';
import { adicionar, atualizar, aplicar, serializarConfiguracao } from './escrita.js';
import { init } from './init.js';
import { type Configuracao, validarConfiguracao } from '../configuracao/configuracao.js';

/** Pacote principal que o setup sempre instala. */
export const PACOTE_PRINCIPAL = 'https://github.com/educarvalhoo/workflow-feature';

/** Pacotes de norma que o setup instala com `--with` (nome curto → origem oficial). */
export const PACOTES_DE_NORMA: Readonly<Record<string, string>> = {
  'policy-owasp-agentic': 'https://github.com/educarvalhoo/policy-owasp-agentic',
  'policy-iso27001': 'https://github.com/educarvalhoo/policy-iso27001',
  'policy-soc2': 'https://github.com/educarvalhoo/policy-soc2',
};

/** Catálogo oficial assinado (docs/guias/catalogo-de-pacotes.md). */
export const CATALOGO_OFICIAL = {
  repository: 'https://github.com/educarvalhoo/ez-ai-catalogo',
  repositoryId: '1453406314',
  workflow: 'assinar-catalogo.yml',
} as const;

/**
 * Intervalo dos oficiais: a versão mais nova dentro da major 0 (o `^` do 0.x travaria a minor). Trocar de major é
 * mudança que quebra e fica com a pessoa (`update` depois de mudar o intervalo).
 */
export const INTERVALO_DOS_OFICIAIS = '>=0.1.0 <1.0.0';

export interface OpcoesDoSetup {
  readonly environments?: readonly string[];
  /** Nomes curtos de `PACOTES_DE_NORMA`. */
  readonly with: readonly string[];
  readonly acceptPermissions: boolean;
  /** Ids de aprovação própria que a pessoa nomeou (`--approve`), repassados ao apply. */
  readonly approve?: readonly string[];
  readonly dryRun: boolean;
}

const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

export async function configurarProjeto(ctx: Contexto, o: OpcoesDoSetup): Promise<ResultadoDoComando> {
  const desconhecidos = o.with.filter((n) => !Object.hasOwn(PACOTES_DE_NORMA, n));
  if (desconhecidos.length > 0) {
    return falha(
      `--with: ${desconhecidos.map(e).join(', ')} desconhecido(s); use ${Object.keys(PACOTES_DE_NORMA).join(', ')}.`,
    );
  }
  const saida: string[] = [];
  if (!(await ctx.arquivos.existe(CAMINHO_DA_CONFIGURACAO))) {
    if (o.dryRun) {
      return {
        code: 0,
        output: [
          'dry-run: nada foi gravado. O setup faria, nesta ordem:',
          `  init (${CAMINHO_DA_CONFIGURACAO}), catálogo oficial e "autoUpdate": "official"`,
          `  add ${PACOTE_PRINCIPAL} --range "${INTERVALO_DOS_OFICIAIS}"`,
          ...o.with.map((n) => `  add ${PACOTES_DE_NORMA[n]} --range "${INTERVALO_DOS_OFICIAIS}"`),
          '  apply (para e pergunta se houver permissão nova)',
        ],
        erros: [],
      };
    }
    const r = await init(ctx, { dryRun: false, ...(o.environments ? { environments: o.environments } : {}) });
    if (r.code !== 0) return r;
    saida.push(...r.output);
  }
  const config = await carregarConfiguracao(ctx.arquivos);
  if (!config.ok) return falha(...config.erros);
  // Catálogo oficial e atualização automática só entram se a pessoa ainda não escolheu outra coisa.
  const ajustada = {
    ...config.valor,
    ...(config.valor.catalog ? {} : { catalog: { ...CATALOGO_OFICIAL } }),
    ...(config.valor.autoUpdate ? {} : { autoUpdate: 'official' as const }),
  };
  if (!config.valor.catalog || !config.valor.autoUpdate) {
    const texto = serializarConfiguracao(ajustada);
    const valido = validarConfiguracao(texto);
    if (!valido.ok) return falha(...formatarErros(CAMINHO_DA_CONFIGURACAO, valido.erros));
    if (!o.dryRun) await ctx.arquivos.gravar(CAMINHO_DA_CONFIGURACAO, texto);
    saida.push(
      `${o.dryRun ? 'gravaria' : 'gravado'}: catálogo oficial e atualização automática dos pacotes oficiais em ${CAMINHO_DA_CONFIGURACAO}`,
    );
  }
  const instalados = new Set(config.valor.packages.map((p) => (p.source.type === 'github' ? p.source.url : '')));
  for (const origem of [PACOTE_PRINCIPAL, ...o.with.map((n) => PACOTES_DE_NORMA[n] ?? '')]) {
    if (instalados.has(canonizarRepositorio(origem))) {
      saida.push(`já registrado: ${origem}`);
      continue;
    }
    const r = await adicionar(ctx, { source: origem, version: INTERVALO_DOS_OFICIAIS, dryRun: o.dryRun });
    if (r.code !== 0) return { code: 1, output: saida, erros: r.erros };
    saida.push(...r.output.filter((l) => !l.startsWith('Nada foi instalado ainda')));
  }
  const r = await aplicar(ctx, {
    nomes: [],
    approve: o.approve ?? [],
    force: false,
    acceptPermissions: o.acceptPermissions,
    dryRun: o.dryRun,
  });
  if (r.code !== 0) return { code: 1, output: saida, erros: r.erros };
  return {
    code: 0,
    output: [
      ...saida,
      ...r.output,
      'Pronto. Confira com "ez-ai list" e "ez-ai doctor"; os arquivos novos vão para o Git num PR, como qualquer mudança.',
    ],
    erros: r.erros,
  };
}

/** Pacotes da configuração que vêm de uma origem oficial (a atualização automática só mexe nesses). */
export function nomesOficiais(config: Pick<Configuracao, 'packages'>): string[] {
  const oficiais = new Set(ORIGENS_OFICIAIS.map(canonizarRepositorio));
  return config.packages.filter((p) => p.source.type === 'github' && oficiais.has(p.source.url)).map((p) => p.name);
}

/**
 * Com `"autoUpdate": "official"`, atualiza os pacotes oficiais para a versão mais nova do intervalo, só se a assinatura
 * confere e não há permissão nova nem aprovação própria pendente (senão, só avisa o que a pessoa precisa rodar).
 */
export async function atualizarOficiais(ctx: Contexto): Promise<ResultadoDoComando> {
  const config = await carregarConfiguracao(ctx.arquivos);
  if (!config.ok || config.valor.autoUpdate !== 'official') return { code: 0, output: [], erros: [] };
  const nomes = nomesOficiais(config.valor);
  if (nomes.length === 0) return { code: 0, output: [], erros: [] };
  const r = await atualizar(ctx, {
    nomes,
    approve: [],
    force: false,
    acceptPermissions: false,
    dryRun: false,
    exigirAssinatura: true,
  });
  if (r.code !== 0) {
    return {
      code: 0,
      output: [],
      erros: [
        'aviso: a atualização automática dos pacotes oficiais parou (nada foi trocado):',
        ...r.erros.map((l) => `  ${l}`),
      ],
    };
  }
  const mudou = r.output.some((l) => l !== 'Nada a fazer.');
  return {
    code: 0,
    output: mudou
      ? ['pacotes oficiais atualizados (confira o diff e leve ao PR):', ...r.output.map((l) => `  ${l}`)]
      : [],
    erros: [],
  };
}
