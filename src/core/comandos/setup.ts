// `ezproof setup` e atualização automática dos pacotes oficiais (ADR-0052). O setup junta numa ordem só o que o dev fazia
// à mão: init, origens (as oficiais já vêm liberadas), add do workflow-feature e dos pacotes de norma pedidos, catálogo
// oficial e apply. Ele nunca aceita permissão nem aprovação própria sozinho: isso continua sendo da pessoa.
import { canonizarRepositorio, ORIGENS_OFICIAIS } from '../configuracao/origem.js';
import { ESPELHO_OFICIAL, HOST_DO_ESPELHO_OFICIAL } from '../configuracao/hosts.js';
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
import { garantirPacotes } from './pacotes-fora-do-git.js';
import { manterArranque, manterGitignore } from './arranque-do-projeto.js';
import { type Configuracao, validarConfiguracao } from '../configuracao/configuracao.js';

/** Pacote principal que o setup sempre instala. */
export const PACOTE_PRINCIPAL = 'https://github.com/educarvalhoo/workflow-feature';

/** Pacotes de norma que o setup instala com `--with` (nome curto → origem oficial). */
export const PACOTES_DE_NORMA: Readonly<Record<string, string>> = {
  'policy-owasp-agentic': `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-owasp-agentic`,
  // ISO 27001 e SOC 2 são pagas: os repositórios são privados e a cópia vem do espelho do servidor de licenças (ADR-0061).
  'policy-iso27001': `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-iso27001`,
  'policy-soc2': `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-soc2`,
  // LGPD e Banco Central (ADR-0072): mesmas condições, pelo mesmo espelho.
  'policy-lgpd': `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-lgpd`,
  'policy-bacen': `https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/policy-bacen`,
};

/** A origem usa o espelho oficial, então o projeto precisa declará-lo em `trustedHosts`. */
export function usaOEspelhoOficial(origem: string): boolean {
  return origem.startsWith(`https://${HOST_DO_ESPELHO_OFICIAL}/`);
}

/** Catálogo oficial assinado (docs/guias/catalogo-de-pacotes.md). */
export const CATALOGO_OFICIAL = {
  repository: 'https://github.com/educarvalhoo/ezproof-catalogo',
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
  // Projeto que já tem configuração com pacotes (clone novo, outro dev): só baixa o que o lockfile trava (ADR-0058).
  if (await ctx.arquivos.existe(CAMINHO_DA_CONFIGURACAO)) {
    const existente = await carregarConfiguracao(ctx.arquivos);
    if (existente.ok && existente.valor.packages.length > 0 && o.with.length === 0) {
      const r = await garantirPacotes(ctx, {
        baixar: true,
        dryRun: o.dryRun,
        force: false,
        acceptPermissions: o.acceptPermissions,
      });
      if (r.code !== 0) return r;
      const arranque = await manterArranque(ctx, { dryRun: o.dryRun });
      return {
        code: 0,
        output: [
          'Este projeto já tem a configuração do ezproof; o setup só baixou o que o lockfile trava.',
          ...r.output,
          ...arranque,
        ],
        erros: r.erros,
      };
    }
  }
  if (!(await ctx.arquivos.existe(CAMINHO_DA_CONFIGURACAO))) {
    if (o.dryRun) {
      return {
        code: 0,
        output: [
          'dry-run: nada foi gravado. O setup faria, nesta ordem:',
          `  init (.harness/ezproof.yaml), catálogo oficial e "autoUpdate": "notify"`,
          `  add ${PACOTE_PRINCIPAL} --range "${INTERVALO_DOS_OFICIAIS}"`,
          ...o.with.map((n) => `  add ${PACOTES_DE_NORMA[n]} --range "${INTERVALO_DOS_OFICIAIS}"`),
          '  apply (para e pergunta se houver permissão nova)',
        ],
        erros: [],
      };
    }
    const r = await init(ctx, { dryRun: false, ...(o.environments ? { environments: o.environments } : {}) });
    if (r.code !== 0) return r;
    saida.push(...r.output, ...(await manterGitignore(ctx)));
  }
  const config = await carregarConfiguracao(ctx.arquivos);
  if (!config.ok) return falha(...config.erros);
  // Catálogo oficial e atualização automática só entram se a pessoa ainda não escolheu outra coisa.
  // Quem instalou as regras pela URL antiga do GitHub (repositório privado agora) não migra sozinho: dizer o passo,
  // antes de gravar qualquer coisa.
  for (const n of o.with) {
    const origem = PACOTES_DE_NORMA[n] ?? '';
    if (!usaOEspelhoOficial(origem)) continue;
    const nome = `educarvalhoo/${n}`;
    const instalado = config.valor.packages.find((p) => p.name === nome);
    if (instalado && !(instalado.source.type === 'github' && usaOEspelhoOficial(instalado.source.url))) {
      return falha(
        `${nome} já está instalado pela origem antiga (o repositório do GitHub agora é privado). Na pasta do projeto, rode "ezproof remove ${nome}" e depois "ezproof setup --with ${n}" de novo.`,
      );
    }
  }
  const hostJaDeclarado = config.valor.trustedHosts.find((h) => h.host === HOST_DO_ESPELHO_OFICIAL);
  if (
    hostJaDeclarado !== undefined &&
    (hostJaDeclarado.kind !== ESPELHO_OFICIAL.kind || hostJaDeclarado.mirrorOf !== ESPELHO_OFICIAL.mirrorOf)
  ) {
    return falha(
      `trustedHosts já declara ${HOST_DO_ESPELHO_OFICIAL} de outro jeito (kind "${hostJaDeclarado.kind}"); ele precisa ser um espelho de github.com. Corrija em .harness/ezproof.yaml e rode o setup de novo.`,
    );
  }
  const precisaDoEspelho =
    o.with.some((n) => usaOEspelhoOficial(PACOTES_DE_NORMA[n] ?? '')) &&
    !config.valor.trustedHosts.some((h) => h.host === HOST_DO_ESPELHO_OFICIAL);
  const ajustada = {
    ...config.valor,
    ...(config.valor.catalog ? {} : { catalog: { ...CATALOGO_OFICIAL } }),
    ...(config.valor.autoUpdate ? {} : { autoUpdate: 'notify' as const }),
    ...(precisaDoEspelho ? { trustedHosts: [...config.valor.trustedHosts, ESPELHO_OFICIAL] } : {}),
  };
  if (!config.valor.catalog || !config.valor.autoUpdate || precisaDoEspelho) {
    const texto = serializarConfiguracao(ajustada);
    const valido = validarConfiguracao(texto);
    if (!valido.ok) return falha(...formatarErros(CAMINHO_DA_CONFIGURACAO, valido.erros));
    if (!o.dryRun) await ctx.arquivos.gravar(CAMINHO_DA_CONFIGURACAO, texto);
    if (!config.valor.catalog || !config.valor.autoUpdate) {
      saida.push(
        `${o.dryRun ? 'gravaria' : 'gravado'}: catálogo oficial e aviso de atualização dos pacotes oficiais (autoUpdate: notify)`,
      );
    }
    if (precisaDoEspelho) {
      saida.push(
        `${o.dryRun ? 'declararia' : 'declarado'} em trustedHosts: ${HOST_DO_ESPELHO_OFICIAL} (servidor de licenças, de onde vêm as regras ISO 27001 e SOC 2)`,
      );
    }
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
      'Pronto. Confira com "ezproof list" e "ezproof doctor". No Git vão só .harness/ezproof.yaml, o lockfile e os arquivos compartilhados; os pacotes são baixados por "ezproof install".',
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
  if (!config.ok || (config.valor.autoUpdate !== 'official' && config.valor.autoUpdate !== 'notify')) {
    return { code: 0, output: [], erros: [] };
  }
  const nomes = nomesOficiais(config.valor);
  if (nomes.length === 0) return { code: 0, output: [], erros: [] };
  if (config.valor.autoUpdate === 'notify') {
    // ADR-0058: baixa e confere (dry-run), mostra as notas de versão e deixa a decisão com a pessoa.
    const visto = await atualizar(ctx, {
      nomes,
      approve: [],
      force: false,
      acceptPermissions: false,
      dryRun: true,
      exigirAssinatura: true,
    });
    if (visto.code !== 0)
      return {
        code: 0,
        output: [],
        erros: ['aviso: não consegui conferir atualização dos pacotes oficiais:', ...visto.erros.map((l) => `  ${l}`)],
      };
    if (!visto.output.some((l) => l.startsWith('~ '))) return { code: 0, output: [], erros: [] };
    return {
      code: 0,
      output: [
        'Há atualização dos pacotes oficiais (nada foi mudado):',
        ...visto.output.filter((l) => l !== 'dry-run: nada foi gravado.').map((l) => `  ${l}`),
        'Para aceitar: ezproof update (para ficar na versão atual, não faça nada; para voltar depois: ezproof rollback <pacote>).',
      ],
      erros: [],
    };
  }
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
