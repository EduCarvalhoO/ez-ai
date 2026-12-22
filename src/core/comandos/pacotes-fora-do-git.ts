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
import { arquivosParaHash } from '../lockfile/integridade.js';
import { lerVersao } from '../resolucao/semver.js';
import { escaparInvisiveis as e } from '../seguranca/caminhos.js';
import { caminhosForaDoGit, manterArranque } from './arranque-do-projeto.js';
import {
  CAMINHO_DA_CONFIGURACAO,
  type Contexto,
  carregarConfigELock,
  carregarConfiguracao,
  lerPastaLocal,
  passoAPasso,
  pastaDoPacote,
  type ResultadoDoComando,
} from './base.js';
import { atualizar, restaurar, serializarConfiguracao } from './escrita.js';

export interface EstadoDosPacotes {
  readonly semProjeto: boolean;
  readonly ausentes: readonly string[];
  /** Instalado, mas com conteúdo diferente do que o lockfile trava (versão velha ou edição à mão). */
  readonly divergentes: readonly string[];
  readonly total: number;
  readonly erros: readonly string[];
}

/** Compara o que está em `.harness/packages/` com o lockfile. Só lê; nunca rede. */
export async function conferirPacotes(ctx: Contexto): Promise<EstadoDosPacotes> {
  if (!(await ctx.arquivos.existe(CAMINHO_DA_CONFIGURACAO))) {
    return { semProjeto: true, ausentes: [], divergentes: [], total: 0, erros: [] };
  }
  const c = await carregarConfigELock(ctx.arquivos);
  if (!c.ok) return { semProjeto: false, ausentes: [], divergentes: [], total: 0, erros: c.erros };
  const ausentes: string[] = [];
  const divergentes: string[] = [];
  for (const t of c.lock.packages) {
    const arquivos = await lerPastaLocal(ctx.arquivos, pastaDoPacote(t.name));
    if (arquivos.size === 0) ausentes.push(t.name);
    else {
      const h = hashDoConteudo(arquivosParaHash(arquivos));
      if (!h.ok || h.valor !== t.hash) divergentes.push(t.name);
    }
  }
  return { semProjeto: false, ausentes, divergentes, total: c.lock.packages.length, erros: [] };
}

export interface OpcoesDeInstall {
  readonly dryRun: boolean;
  readonly force: boolean;
  readonly acceptPermissions: boolean;
}

/**
 * `ez-ai ensure` (só confere) e `ez-ai install` (confere e baixa o que falta). Pacote ausente ou diferente do lockfile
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
        `Este projeto ainda não usa o ez-ai.\n${passoAPasso(ctx.arquivos.raiz, ['ez-ai setup'], 'o arquivo .harness/ez-ai.yaml criado e os pacotes baixados')}`,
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
        `Faltam pacotes ou eles diferem do lockfile: ${faltam.map(e).join(', ')}.\n${passoAPasso(ctx.arquivos.raiz, ['ez-ai install'], 'os pacotes baixados e conferidos pelo hash do lockfile; depois repita o que estava fazendo')}`,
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
    return {
      code: 1,
      output: r.output,
      erros: [
        ...r.erros,
        `Não consegui baixar: ${faltam.map(e).join(', ')}. Confira o acesso ao repositório do pacote (repositório privado pede o Git logado: "gh auth login" e "gh auth setup-git") e rode "ez-ai install" de novo.`,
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

/** `ez-ai rollback <pacote> [--to <versão>]`: volta o pacote a uma versão anterior, com as mesmas conferências do `update`. */
export async function voltarVersao(ctx: Contexto, o: OpcoesDeRollback): Promise<ResultadoDoComando> {
  const c = await carregarConfigELock(ctx.arquivos);
  if (!c.ok) return { code: 1, output: [], erros: [...c.erros] };
  const p = c.config.packages.find((x) => x.name === o.nome);
  const travado = c.lock.packages.find((x) => x.name === o.nome);
  if (!p || !travado) return { code: 1, output: [], erros: [`${e(o.nome)}: não está na configuração e no lockfile.`] };
  if (p.source.type !== 'github') {
    return {
      code: 1,
      output: [],
      erros: [`${e(o.nome)}: pacote local não tem versões para voltar; mude a pasta e rode "ez-ai update".`],
    };
  }
  const tags = (await ctx.git.listarTags(p.source.url))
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
          [`ez-ai rollback ${e(o.nome)} --to <versão>`],
          'o pacote na versão pedida, as notas de versão e o lockfile novo para você revisar e commitar',
        ),
      ],
      erros: [],
    };
  }
  const alvo = o.para.replace(/^v/u, '');
  if (!tags.includes(alvo)) {
    return {
      code: 1,
      output: [],
      erros: [`${e(o.nome)}: a versão "${e(o.para)}" não existe entre as tags de ${e(p.source.url)}.`],
    };
  }
  // A versão passa a ser exata na configuração: o intervalo antigo puxaria o pacote de volta para a mais nova.
  const original = serializarConfiguracao(c.config);
  const nova = serializarConfiguracao({
    ...c.config,
    packages: c.config.packages.map((x) => (x.name === o.nome ? { ...x, version: alvo } : x)),
  });
  await ctx.arquivos.gravar(CAMINHO_DA_CONFIGURACAO, nova);
  const r = await atualizar(ctx, {
    nomes: [o.nome],
    approve: [],
    force: o.force,
    acceptPermissions: o.acceptPermissions,
    dryRun: o.dryRun,
    details: false,
  });
  if (r.code !== 0 || o.dryRun) await ctx.arquivos.gravar(CAMINHO_DA_CONFIGURACAO, original);
  if (r.code !== 0) return r;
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

/** `ez-ai migrate`: JSON antigo vira os YAML novos, o `.gitignore` e o hook de arranque entram, e diz o que sair do Git. */
export async function migrar(ctx: Contexto, opcoes: { readonly dryRun: boolean }): Promise<ResultadoDoComando> {
  const port = ctx.arquivos;
  if (port.migrarParaYaml === undefined) {
    return { code: 1, output: [], erros: ['esta porta de arquivos não sabe migrar para YAML.'] };
  }
  const saida: string[] = [];
  const erros: string[] = [];
  const conferido = await carregarConfiguracao(port);
  if (!conferido.ok) return { code: 1, output: [], erros: conferido.erros };
  for (const caminho of ARQUIVOS_PARA_MIGRAR) {
    const r = await port.migrarParaYaml(caminho, opcoes.dryRun);
    if (r === 'migrado') {
      const alvo = caminho === LOCK_ANTIGO ? ARQUIVO_DO_LOCK : (MAPA_DOS_ARQUIVOS[caminho]?.arquivo ?? '');
      saida.push(`${opcoes.dryRun ? 'migraria' : 'migrado'}: ${caminho} -> ${alvo}`);
    } else if (r === 'conflito') {
      erros.push(`${caminho}: o YAML novo já tem esta seção com outro conteúdo; resolva à mão (nada foi apagado).`);
    }
  }
  if (erros.length > 0) return { code: 1, output: saida, erros };
  if (saida.length === 0) saida.push('Nada a migrar: o projeto já usa os arquivos novos.');
  if (opcoes.dryRun) return { code: 0, output: ['dry-run: nada foi gravado.', ...saida], erros: [] };
  saida.push(...(await manterArranque(ctx)));
  const fora = (await caminhosForaDoGit(ctx)).map((c) => (c.endsWith('/') ? c.slice(0, -1) : c));
  const comandos = [
    `git rm -r --cached --ignore-unmatch -- ${fora.map((c) => `"${c}"`).join(' ')}`,
    `git add -A .harness .gitignore .claude`,
    'git commit -m "chore: tira os pacotes do ez-ai do Git e passa a configuração para YAML"',
  ];
  saida.push(
    passoAPasso(
      ctx.arquivos.raiz,
      comandos,
      'o Git deixa de acompanhar os pacotes e os arquivos projetados (os arquivos continuam no disco); a configuração nova entra no commit',
    ),
    `Arquivos que ficam no Git: ${ARQUIVO_PRINCIPAL}, ${ARQUIVO_DE_POLICY} (se existir), ${ARQUIVO_DO_LOCK} e os arquivos compartilhados (.claude/settings.json, .mcp.json, AGENTS.md).`,
  );
  return { code: 0, output: saida, erros: [] };
}
