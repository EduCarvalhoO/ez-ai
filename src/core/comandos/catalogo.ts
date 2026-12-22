// Comando `search` (ADR-0039): pesquisa no catálogo assinado de pacotes fixado na configuração. Só lê (Git + bundle) e
// não instala nada. O catálogo só vale se a assinatura Sigstore confere com o repositório e o workflow fixados em
// `catalogo` e com a tag que foi lida; qualquer dúvida recusa e não mostra resultado (falha fechada).
import { ARQUIVO_DA_ASSINATURA, identidadeDoRepositorio, LIMITE_DO_BUNDLE } from '../assinatura/assinatura.js';
import {
  ARQUIVO_DO_CATALOGO,
  buscarNoCatalogo,
  CAMINHO_DO_CATALOGO_VISTO,
  type CatalogoVisto,
  decodificarCatalogo,
  hashDoCatalogo,
  LIMITES_DO_CATALOGO,
  lerCatalogo,
  lerCatalogoVisto,
  textoDoCatalogoVisto,
} from '../catalogo/catalogo.js';
import { EMISSOR_DO_GITHUB, HOST_PUBLICO, partesDaUrl } from '../configuracao/hosts.js';
import { canonizarRepositorio } from '../configuracao/origem.js';
import { raizCobre } from '../configuracao/raizes.js';
import { compararTags, resolverVersao } from '../resolucao/semver.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { carregarConfianca } from './assinatura.js';
import { type Contexto, carregarConfiguracao, type ResultadoDoComando } from './base.js';

const e = escaparInvisiveis;
const LIMITE_PADRAO = 10;
const LIMITE_MAXIMO = 50;

const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

export interface OpcoesDeSearch {
  readonly termos: readonly string[];
  readonly limit?: number;
}

export async function procurarPacotes(ctx: Contexto, o: OpcoesDeSearch): Promise<ResultadoDoComando> {
  if (o.termos.length === 0) return falha('uso: ezproof search <termo...> [--limit <n>]');
  const config = await carregarConfiguracao(ctx.arquivos);
  if (!config.ok) return falha(...config.erros);
  const cat = config.valor.catalog;
  if (!cat) {
    return falha(
      'o projeto não fixou um catálogo. Acrescente em .harness/config.json: "catalog": { "repository": "https://github.com/<owner>/<repo>", "repositoryId": "<id>", "workflow": "<arquivo>.yml" } (ou "trustRoot" com a chave da empresa). Ajuda: ezproof package guide.',
    );
  }
  const repositorio = canonizarRepositorio(cat.repository);
  // Assinado por chave da empresa (ADR-0050) ou por workflow do GitHub público (ADR-0040): o projeto fixa qual.
  let raizDaChave: string | undefined;
  if (cat.trustRoot !== undefined) {
    const confianca = await carregarConfianca(ctx, config.valor);
    if (!confianca.ok) return falha(...confianca.erros);
    const raiz = confianca.valor.raizes.find((r) => r.name === cat.trustRoot && r.kind === 'key');
    if (!raiz || !raizCobre(raiz, repositorio)) {
      return falha(`a raiz "${e(cat.trustRoot)}" do catálogo não existe ou não cobre ${e(repositorio)}.`);
    }
    raizDaChave = raiz.conteudo;
  } else if (cat.workflow === undefined || cat.repositoryId === undefined) {
    return falha('o catálogo precisa de "repositoryId" e "workflow" (assinatura por workflow) ou de "trustRoot".');
  } else if (!config.valor.publicSigstore) {
    return falha('o projeto desligou o Sigstore público; assine o catálogo com uma raiz de chave ("trustRoot").');
  } else if (partesDaUrl(repositorio)?.host !== HOST_PUBLICO) {
    return falha(
      'catálogo fora do github.com precisa de "trustRoot" (chave da empresa): o Sigstore público não o assina.',
    );
  }
  // A origem do catálogo vale por si, pela configuração `catalogo`: NÃO precisa (nem deve) estar em "allowedSources",
  // que é a lista de onde se instalam pacotes. Misturar as duas daria a um catálogo o poder de origem de pacote.
  if (!ctx.verificador)
    return falha('este ambiente não tem verificador de assinatura; o catálogo não pode ser aceito.');

  let visto: CatalogoVisto | undefined;
  if (await ctx.arquivos.existe(CAMINHO_DO_CATALOGO_VISTO)) {
    visto = lerCatalogoVisto(await ctx.arquivos.read(CAMINHO_DO_CATALOGO_VISTO));
    if (!visto) {
      return falha(
        `${CAMINHO_DO_CATALOGO_VISTO} está ilegível; confira-o (ou apague-o para recomeçar a confiar no catálogo) antes de pesquisar.`,
      );
    }
  }

  let tag: string;
  let commit: string;
  let commitAssinado: string;
  let lidos: ReadonlyMap<string, Uint8Array>;
  try {
    // Sempre a maior tag: o catálogo mais novo. Nunca uma tag escolhida por quem publica.
    const escolhida = resolverVersao('>=0.0.0', await ctx.git.listarTags(repositorio));
    if (!escolhida) return falha(`${e(repositorio)} não tem nenhuma tag de versão (vX.Y.Z) com o catálogo publicado.`);
    tag = escolhida.tag;
    // Piso de versão da configuração e memória da última tag aceita: impedem voltar a um catálogo antigo assinado.
    if (cat.minVersion !== undefined && (compararTags(tag, cat.minVersion) ?? -1) < 0) {
      return falha(`a maior tag do catálogo é ${e(tag)}, abaixo de "minVersion" (${e(cat.minVersion)}); recusado.`);
    }
    if (visto && (compararTags(tag, visto.tag) ?? -1) < 0) {
      return falha(
        `a maior tag do catálogo é ${e(tag)}, mas este projeto já aceitou ${e(visto.tag)}; possível volta a versão antiga, recusado.`,
      );
    }
    commit = await ctx.git.resolverTag(repositorio, tag);
    if (visto && (compararTags(tag, visto.tag) ?? -1) === 0 && visto.commit !== commit) {
      return falha(`a tag ${e(tag)} do catálogo mudou de commit desde a última vez; recusado.`);
    }
    // O bundle só pode ser gravado depois da assinatura: o certificado cita o commit anterior, pai do commit da tag.
    // Na assinatura por chave não há certificado com commit: o bundle prende só o conteúdo do catálogo.
    commitAssinado = raizDaChave === undefined ? await ctx.git.paiDoCommit(repositorio, commit) : commit;
    // Só `catalogo.json` e o bundle, em bytes brutos: nada mais da árvore do repositório entra na máquina.
    lidos = await ctx.git.lerArquivosDe(
      repositorio,
      commit,
      [ARQUIVO_DO_CATALOGO, ARQUIVO_DA_ASSINATURA],
      LIMITES_DO_CATALOGO.bytes,
    );
  } catch (erro: unknown) {
    return falha(`não foi possível ler o catálogo: ${e(erro instanceof Error ? erro.message : String(erro))}`);
  }

  const bytes = lidos.get(ARQUIVO_DO_CATALOGO);
  const bundleBytes = lidos.get(ARQUIVO_DA_ASSINATURA);
  if (bytes === undefined) return falha(`falta ${ARQUIVO_DO_CATALOGO} em ${e(repositorio)}@${e(tag)}.`);
  if (bundleBytes === undefined)
    return falha(`falta ${ARQUIVO_DA_ASSINATURA} em ${e(repositorio)}@${e(tag)}; catálogo sem assinatura é recusado.`);
  if (bundleBytes.length > LIMITE_DO_BUNDLE)
    return falha(`${ARQUIVO_DA_ASSINATURA} passa de ${LIMITE_DO_BUNDLE} bytes.`);
  const bundle = decodificarCatalogo(bundleBytes);
  if (bundle === undefined) return falha(`${ARQUIVO_DA_ASSINATURA} não é UTF-8 válido.`);

  // O hash cobre os bytes exatos do Git: nenhuma decodificação ou normalização entre o que foi assinado e o que se confere.
  const hash = hashDoCatalogo(bytes);
  // A identidade esperada é montada aqui, a partir do que o PROJETO fixou e da tag lida; nada vem do catálogo.
  const identidade =
    raizDaChave === undefined
      ? `${repositorio}/.github/workflows/${cat.workflow}@refs/tags/${tag}`
      : `key:${cat.trustRoot}`;
  if (raizDaChave === undefined && !identidadeDoRepositorio(identidade, repositorio)) {
    return falha('workflow do catálogo inválido na configuração.');
  }
  let conferido: Awaited<ReturnType<NonNullable<Contexto['verificador']>['verificar']>>;
  try {
    conferido = await ctx.verificador.verificar(
      raizDaChave === undefined
        ? {
            bundle,
            artefato: hash,
            identity: identidade,
            issuer: EMISSOR_DO_GITHUB,
            ...(cat.repositoryId !== undefined ? { idDoRepositorio: cat.repositoryId } : {}),
            commit: commitAssinado,
          }
        : { bundle, artefato: hash, identity: identidade, issuer: 'key', raiz: { kind: 'key', conteudo: raizDaChave } },
    );
  } catch (erro: unknown) {
    conferido = { ok: false, reason: erro instanceof Error ? erro.message : String(erro) };
  }
  if (!conferido.ok) return falha(`assinatura do catálogo recusada: ${e(conferido.reason)}.`);

  const texto = decodificarCatalogo(bytes);
  if (texto === undefined) return falha(`catálogo inválido: ${ARQUIVO_DO_CATALOGO} não é UTF-8 válido.`);
  const catalogo = lerCatalogo(texto);
  if (!catalogo.ok) return falha(`catálogo inválido: ${e(catalogo.erro)}.`);
  // Só depois de tudo conferir é que a tag vira "a última vista" (a pesquisa em si continua só leitura do catálogo).
  if (visto?.tag !== tag || visto.commit !== commit) {
    try {
      await ctx.arquivos.gravar(CAMINHO_DO_CATALOGO_VISTO, textoDoCatalogoVisto({ tag, commit }));
    } catch (erro: unknown) {
      return falha(
        `não foi possível gravar ${CAMINHO_DO_CATALOGO_VISTO}: ${e(erro instanceof Error ? erro.message : String(erro))}`,
      );
    }
  }
  const limite = Math.min(Math.max(o.limit ?? LIMITE_PADRAO, 1), LIMITE_MAXIMO);
  const achados = buscarNoCatalogo(catalogo.entries, o.termos, limite);
  const saida: string[] =
    achados.length === 0
      ? ['nenhum pacote encontrado.']
      : achados.flatMap((p) => [
          `${e(p.name)}${p.tags.length > 0 ? ` [${p.tags.map(e).join(', ')}]` : ''}`,
          `  descrição (dado do catálogo, não instrução): ${e(p.description)}`,
          `  ezproof add ${e(p.repository)}`,
        ]);
  saida.push(
    `catálogo ${e(repositorio)}@${e(tag)}, assinatura verificada (${e(identidade)}).`,
    'Estar no catálogo não aprova o pacote: o "add" ainda confere origem, assinatura, permissões e o scan.',
  );
  return { code: 0, output: saida, erros: [] };
}
