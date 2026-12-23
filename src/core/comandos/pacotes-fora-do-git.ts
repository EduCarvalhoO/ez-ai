// Pacotes fora do Git do cliente (ADR-0058): conferir se estão baixados (`ensure`), baixar pelo lockfile (`install`),
// voltar de versão (`rollback`) e passar um projeto antigo para o layout novo (`migrate`). Nada aqui executa código de
// pacote (ADR-0018); baixar é o `apply` do lockfile, com hash e assinatura conferidos como sempre.
import {
  ARQUIVO_DE_POLICY,
  ARQUIVO_DO_LOCK,
  ARQUIVO_PRINCIPAL,
  LOCK_ANTIGO,
  MAPA_DOS_ARQUIVOS,
} from '../configuracao/yaml-virtual.js';
import { hashDoConteudo } from '../lockfile/hash.js';
import { diferencaDeConfiguracao } from '../lockfile/integridade.js';
import { arquivosParaHash } from '../lockfile/integridade.js';
import { caminhosProjetados, pacoteInstalado } from './projecao.js';
import { tagsPermitidas, versaoMinimaDe } from '../configuracao/origem.js';
import { lerVersao } from '../resolucao/semver.js';
import { escaparInvisiveis as e } from '../seguranca/caminhos.js';
import { caminhosForaDoGit, manterArranque } from './arranque-do-projeto.js';
import {
  CAMINHO_DA_CONFIGURACAO,
  type Contexto,
  carregarConfigELock,
  carregarConfiguracao,
  carregarLockfile,
  lerPastaLocal,
  lerSeExiste,
  passoAPasso,
  pastaDoPacote,
  type ResultadoDoComando,
} from './base.js';
import { atualizar, restaurar, serializarConfiguracao } from './escrita.js';

export interface EstadoDosPacotes {
  readonly semProjeto: boolean;
  readonly ausentes: readonly string[];
  /** Instalado, mas com conteúdo diferente do que o lockfile trava, ou com arquivo projetado faltando. */
  readonly divergentes: readonly string[];
  /** Pacotes da configuração que o lockfile não trava (ou com origem trocada): falta `ezproof apply`. */
  readonly foraDoLock: readonly string[];
  readonly total: number;
  readonly erros: readonly string[];
}

/** Compara a configuração, o lockfile e o disco (pacotes e arquivos projetados). Só lê; nunca rede. */
export async function conferirPacotes(ctx: Contexto): Promise<EstadoDosPacotes> {
  const vazio = { ausentes: [], divergentes: [], foraDoLock: [], total: 0 };
  const config = await carregarConfiguracaoOuAusente(ctx);
  if (config === undefined) return { semProjeto: true, ...vazio, erros: [] };
  if (!config.ok) return { semProjeto: false, ...vazio, erros: config.erros };
  const lock = await carregarLockfile(ctx.arquivos);
  if (!lock.ok) return { semProjeto: false, ...vazio, erros: lock.erros };
  const ausentes: string[] = [];
  const divergentes: string[] = [];
  const adapters = (ctx.adapters ?? []).filter((a) => config.valor.environments.includes(a.environment));
  for (const t of lock.valor.packages) {
    const arquivos = await lerPastaLocal(ctx.arquivos, pastaDoPacote(t.name));
    if (arquivos.size === 0) {
      ausentes.push(t.name);
      continue;
    }
    const h = hashDoConteudo(arquivosParaHash(arquivos));
    if (!h.ok || h.valor !== t.hash) {
      divergentes.push(t.name);
      continue;
    }
    // Pacote baixado mas arquivo projetado apagado: a IA ficaria sem a regra que o pacote traz.
    try {
      const pacote = pacoteInstalado(t.name, arquivos);
      const projetados = pacote ? caminhosProjetados(adapters, pacote) : [];
      for (const c of projetados) {
        if (!(await ctx.arquivos.existe(c))) {
          divergentes.push(t.name);
          break;
        }
      }
    } catch {
      divergentes.push(t.name);
    }
  }
  const foraDoLock = diferencaDeConfiguracao(config.valor, lock.valor)
    .filter((d) => d.estado === 'novo' || d.estado === 'origem-trocada')
    .map((d) => d.name);
  return { semProjeto: false, ausentes, divergentes, foraDoLock, total: lock.valor.packages.length, erros: [] };
}

/** Configuração ou `undefined` quando o projeto não tem nenhuma (uma leitura só). */
async function carregarConfiguracaoOuAusente(ctx: Contexto) {
  const texto = await lerSeExiste(ctx.arquivos, CAMINHO_DA_CONFIGURACAO);
  return texto === undefined ? undefined : carregarConfiguracao(ctx.arquivos);
}

export interface OpcoesDeInstall {
  readonly dryRun: boolean;
  readonly force: boolean;
  readonly acceptPermissions: boolean;
}

/**
 * `ezproof ensure` (só confere) e `ezproof install` (confere e baixa o que falta). Pacote ausente ou diferente do lockfile
 * é erro: sem ele a IA trabalharia sem as regras. O texto do erro traz o passo a passo.
 */
export async function garantirPacotes(
  ctx: Contexto,
  opcoes: OpcoesDeInstall & { readonly baixar: boolean },
): Promise<ResultadoDoComando> {
  const estado = await conferirPacotes(ctx);
  if (estado.erros.length > 0) return { code: 1, output: [], erros: [...estado.erros] };
  if (estado.semProjeto) {
    return {
      code: 1,
      output: [],
      erros: [
        `Este projeto ainda não usa o ezproof.\n${passoAPasso(ctx.arquivos.raiz, ['ezproof setup'], 'o arquivo .harness/ezproof.yaml criado e os pacotes baixados')}`,
      ],
    };
  }
  if (estado.foraDoLock.length > 0) {
    return {
      code: 1,
      output: [],
      erros: [
        `Pacote(s) na configuração que o lockfile ainda não trava: ${estado.foraDoLock.map(e).join(', ')}.\n${passoAPasso(ctx.arquivos.raiz, ['ezproof plan (veja o que muda)', 'ezproof apply'], 'a versão travada no lockfile e o pacote instalado; leve o lockfile novo num PR')}`,
      ],
    };
  }
  const faltam = [...estado.ausentes, ...estado.divergentes];
  if (faltam.length === 0) {
    return { code: 0, output: [`Pacotes em dia (${estado.total}).`], erros: [] };
  }
  if (!opcoes.baixar) {
    return {
      code: 1,
      output: [],
      erros: [
        `Faltam pacotes ou eles diferem do lockfile: ${faltam.map(e).join(', ')}.\n${passoAPasso(ctx.arquivos.raiz, ['ezproof install'], 'os pacotes baixados e conferidos pelo hash do lockfile; depois repita o que estava fazendo')}`,
      ],
    };
  }
  const r = await restaurar(ctx, {
    nomes: faltam,
    approve: [],
    force: opcoes.force,
    acceptPermissions: opcoes.acceptPermissions,
    dryRun: opcoes.dryRun,
  });
  if (r.code !== 0) {
    // Se a falha foi edição à mão, a dica de acesso ao repositório confunde: o passo a passo certo já veio no erro.
    const editadoAMao = r.erros.some((x) => x.includes('editados à mão'));
    if (editadoAMao) return { code: 1, output: r.output, erros: [...r.erros] };
    return {
      code: 1,
      output: r.output,
      erros: [
        ...r.erros,
        `Não consegui baixar: ${faltam.map(e).join(', ')}. Confira o acesso ao repositório do pacote (repositório privado pede o Git logado: "gh auth login" e "gh auth setup-git") e rode "ezproof install" de novo.`,
      ],
    };
  }
  return { code: 0, output: r.output, erros: r.erros };
}

export interface OpcoesDeRollback extends OpcoesDeInstall {
  readonly nome: string;
  /** Versão exata para voltar (`1.2.0`); ausente = só lista as versões disponíveis. */
  readonly para?: string;
}

/** `ezproof rollback <pacote> [--to <versão>]`: volta o pacote a uma versão anterior, com as mesmas conferências do `update`. */
export async function voltarVersao(ctx: Contexto, o: OpcoesDeRollback): Promise<ResultadoDoComando> {
  if (o.nome.trim() === '') {
    return {
      code: 1,
      output: [],
      erros: [
        'rollback precisa do nome do pacote, por exemplo: ezproof rollback educarvalhoo/workflow-feature (rode `ezproof list` para ver os nomes).',
      ],
    };
  }
  const c = await carregarConfigELock(ctx.arquivos);
  if (!c.ok) return { code: 1, output: [], erros: [...c.erros] };
  const p = c.config.packages.find((x) => x.name === o.nome);
  const travado = c.lock.packages.find((x) => x.name === o.nome);
  if (!p || !travado) return { code: 1, output: [], erros: [`${e(o.nome)}: não está na configuração e no lockfile.`] };
  if (p.source.type !== 'github') {
    return {
      code: 1,
      output: [],
      erros: [`${e(o.nome)}: pacote local não tem versões para voltar; mude a pasta e rode "ezproof update".`],
    };
  }
  const todas = await ctx.git.listarTags(p.source.url);
  const tags = tagsPermitidas(p.source.url, todas)
    .map((t) => ({ t, v: lerVersao(t) }))
    .filter((x) => x.v !== undefined && !x.v.prerelease)
    .map((x) => x.t.replace(/^v/u, ''));
  if (o.para === undefined) {
    return {
      code: 0,
      output: [
        `${e(o.nome)} está na versão ${e(travado.version)}. Versões publicadas: ${tags.length > 0 ? tags.map(e).join(', ') : '(nenhuma tag encontrada)'}.`,
        passoAPasso(
          ctx.arquivos.raiz,
          [`ezproof rollback ${e(o.nome)} --to <versão>`],
          'o pacote na versão pedida, as notas de versão e o lockfile novo para você revisar e commitar',
        ),
      ],
      erros: [],
    };
  }
  const alvo = o.para.replace(/^v/u, '');
  const minima = versaoMinimaDe(p.source.url);
  if (minima !== undefined && todas.some((t) => t.replace(/^v/u, '') === alvo) && !tags.includes(alvo)) {
    return {
      code: 1,
      output: [],
      erros: [
        `${e(o.nome)}: a versão ${e(alvo)} usa o nome antigo do comando (ez-ai) e trava o projeto. A menor versão aceita é ${e(minima)}.`,
      ],
    };
  }
  if (!tags.includes(alvo)) {
    return {
      code: 1,
      output: [],
      erros: [`${e(o.nome)}: a versão "${e(o.para)}" não existe entre as tags de ${e(p.source.url)}.`],
    };
  }
  // A versão passa a ser exata na configuração: o intervalo antigo puxaria o pacote de volta para a mais nova.
  if (o.dryRun) {
    return {
      code: 0,
      output: [`dry-run: nada foi gravado. ${e(o.nome)} voltaria de ${e(travado.version)} para ${e(alvo)}.`],
      erros: [],
    };
  }
  const original = serializarConfiguracao(c.config);
  const nova = serializarConfiguracao({
    ...c.config,
    packages: c.config.packages.map((x) => (x.name === o.nome ? { ...x, version: alvo } : x)),
  });
  await ctx.arquivos.gravar(CAMINHO_DA_CONFIGURACAO, nova);
  let r: ResultadoDoComando;
  try {
    r = await atualizar(ctx, {
      nomes: [o.nome],
      approve: [],
      force: o.force,
      acceptPermissions: o.acceptPermissions,
      dryRun: false,
      details: false,
    });
  } catch (erro: unknown) {
    await ctx.arquivos.gravar(CAMINHO_DA_CONFIGURACAO, original);
    throw erro;
  }
  if (r.code !== 0) {
    await ctx.arquivos.gravar(CAMINHO_DA_CONFIGURACAO, original);
    return r;
  }
  return {
    ...r,
    output: [
      ...r.output,
      ...(o.dryRun
        ? []
        : [
            `A versão de ${e(o.nome)} ficou fixa em ${e(alvo)} na configuração; para voltar a acompanhar um intervalo, edite "version" em ${ARQUIVO_PRINCIPAL}.`,
          ]),
    ],
  };
}

const ARQUIVOS_PARA_MIGRAR = [...Object.keys(MAPA_DOS_ARQUIVOS), LOCK_ANTIGO];

/** `ezproof migrate`: JSON antigo vira os YAML novos, o `.gitignore` e o hook de arranque entram, e diz o que sair do Git. */
export async function migrar(ctx: Contexto, opcoes: { readonly dryRun: boolean }): Promise<ResultadoDoComando> {
  const port = ctx.arquivos;
  if (port.migrarParaYaml === undefined) {
    return { code: 1, output: [], erros: ['esta porta de arquivos não sabe migrar para YAML.'] };
  }
  const saida: string[] = [];
  const erros: string[] = [];
  const conferido = await carregarConfiguracao(port);
  if (!conferido.ok) return { code: 1, output: [], erros: conferido.erros };
  // Primeiro uma passada só de conferência: um conflito no meio não pode deixar a migração pela metade.
  for (const caminho of ARQUIVOS_PARA_MIGRAR) {
    if ((await port.migrarParaYaml(caminho, true)) === 'conflito') {
      erros.push(
        `${caminho}: o YAML novo já tem esta seção com outro conteúdo; resolva à mão (nada foi migrado nem apagado).`,
      );
    }
  }
  if (erros.length > 0) return { code: 1, output: saida, erros };
  for (const caminho of ARQUIVOS_PARA_MIGRAR) {
    const r = await port.migrarParaYaml(caminho, opcoes.dryRun);
    if (r === 'migrado') {
      const alvo = caminho === LOCK_ANTIGO ? ARQUIVO_DO_LOCK : (MAPA_DOS_ARQUIVOS[caminho]?.arquivo ?? '');
      saida.push(`${opcoes.dryRun ? 'migraria' : 'migrado'}: ${caminho} -> ${alvo}`);
    }
  }
  if (erros.length > 0) return { code: 1, output: saida, erros };
  if (saida.length === 0) saida.push('Nada a migrar: o projeto já usa os arquivos novos.');
  if (opcoes.dryRun) return { code: 0, output: ['dry-run: nada foi gravado.', ...saida], erros: [] };
  saida.push(...(await manterArranque(ctx)));
  const fora = (await caminhosForaDoGit(ctx)).map((c) => (c.endsWith('/') ? c.slice(0, -1) : c));
  const alvosDoAdd = [
    '.harness',
    '.gitignore',
    ...((await ctx.arquivos.existe('.claude/settings.json')) ? ['.claude'] : []),
  ];
  const comandos = [
    `git rm -r --cached --ignore-unmatch -- ${fora.map((c) => `"${c}"`).join(' ')}`,
    `git add -A ${alvosDoAdd.join(' ')}`,
    'git commit -m "chore: tira os pacotes do ezproof do Git e passa a configuração para YAML"',
  ];
  saida.push(
    passoAPasso(
      ctx.arquivos.raiz,
      comandos,
      'o Git deixa de acompanhar os pacotes e os arquivos projetados (os arquivos continuam no disco); a configuração nova entra no commit',
    ),
    'CODEOWNERS: se ele protege .harness/config.json, policy.json, lock.json ou outro arquivo por nome, troque por "/.harness/" (inclui ezproof.yaml, ezproof.policy.yaml e ezproof.lock.json); senão a proteção deixa de valer para os nomes novos.',
    `Arquivos que ficam no Git: ${ARQUIVO_PRINCIPAL}, ${ARQUIVO_DE_POLICY} (se existir), ${ARQUIVO_DO_LOCK} e os arquivos compartilhados (.claude/settings.json, .mcp.json, AGENTS.md).`,
  );
  return { code: 0, output: saida, erros: [] };
}
