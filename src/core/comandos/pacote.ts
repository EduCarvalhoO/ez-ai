// Comando `package` (ADR-0050): ajuda o dev a criar, completar, conferir, assinar e publicar um pacote da empresa, sem
// depender do manual. `new` e `add` só gravam dentro da pasta do pacote; `check` e `guide` só leem; `sign` grava só o
// bundle. Publicar (push da tag, merge no catálogo) fica com a pessoa: o ezproof mostra os comandos, não os roda.
import { ARQUIVO_DA_ASSINATURA, escolherRaiz, identidadeDoRepositorio } from '../assinatura/assinatura.js';
import { assinarComChave } from '../assinatura/chave.js';
import type { Configuracao } from '../configuracao/configuracao.js';
import { HOST_PUBLICO, hostConfiavel, partesDaUrl, repositorioOriginal } from '../configuracao/hosts.js';
import { canonizarRepositorio, problemaNaPastaLocal } from '../configuracao/origem.js';
import { hashDoConteudo } from '../lockfile/hash.js';
import { arquivosParaHash } from '../lockfile/integridade.js';
import { type Manifesto, validarManifesto } from '../manifesto/manifesto.js';
import { globsSeCruzam, PADROES_DE_SEGREDO } from '../manifesto/caminhos.js';
import { TIPOS_DE_COMPONENTE } from '../manifesto/schema.js';
import { avaliarQualidade } from '../qualidade/checklist.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { modoMaisRigido } from '../seguranca/scan.js';
import { carregarConfianca } from './assinatura.js';
import {
  CAMINHO_DA_CONFIGURACAO,
  type Contexto,
  carregarConfiguracao,
  formatarErros,
  lerPastaLocal,
  lerSeExiste,
  type ResultadoDoComando,
} from './base.js';
import { modoDoScan, resumirScan } from './scan.js';

const e = escaparInvisiveis;
const MANIFESTO = 'harness-package.json';
const WORKFLOW = '.github/workflows/release-assinada.yml';
const NOME = /^([a-z0-9](?:-?[a-z0-9]){0,38})\/([a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?)$/;
const ID = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
/** Variável de ambiente com a chave privada PEM do `package sign` (nunca argumento: argumento vaza no histórico). */
export const VARIAVEL_DA_CHAVE = 'EZPROOF_SIGNING_KEY';

const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

function problemaNaPasta(pasta: string): string | undefined {
  const p = problemaNaPastaLocal(pasta);
  return p ? `pasta inválida: ${e(p)}` : undefined;
}

/** Arquivos sob o caminho; vazio quando ele é um arquivo (ENOTDIR) ou não existe. */
async function listarSeForPasta(ctx: Contexto, caminho: string): Promise<readonly string[]> {
  try {
    return await ctx.arquivos.listar(caminho);
  } catch (erro: unknown) {
    const codigo = typeof erro === 'object' && erro !== null && 'code' in erro ? erro.code : undefined;
    if (codigo === 'ENOTDIR' || codigo === 'ENOENT') return [];
    throw erro;
  }
}

async function configDoProjeto(ctx: Contexto): Promise<Configuracao | undefined> {
  if (!(await ctx.arquivos.existe(CAMINHO_DA_CONFIGURACAO))) return undefined;
  const c = await carregarConfiguracao(ctx.arquivos);
  return c.ok ? c.valor : undefined;
}

/** Pastas ocultas onde as IAs guardam skills e agentes: podem ser origem de `package add`. */
const PASTAS_DE_IA = ['.claude', '.github', '.cursor', '.agents'];

// ---------------------------------------------------------------- new

export interface OpcoesDeNew {
  readonly pasta: string;
  readonly name: string;
  readonly repository: string;
  readonly description?: string;
  /** Raiz de chave da empresa; ausente = assinatura por workflow (Sigstore público ou privado). */
  readonly trustRoot?: string;
  readonly dryRun: boolean;
}

/** Workflow de release que assina com Sigstore keyless (github.com) ou com a chave da empresa (segredo do CI). */
export function workflowDeRelease(chave: boolean): string {
  const assinar = chave
    ? [
        '      - name: Assinar com a chave da empresa (segredo EZPROOF_SIGNING_KEY, nunca no repositório)',
        '        env:',
        `          EZPROOF_SIGNING_KEY: \${{ secrets.EZPROOF_SIGNING_KEY }}`,
        '        run: npx --yes ezproof@latest package sign .',
      ]
    : [
        '      - uses: sigstore/cosign-installer@756fe2d284c7292c4e9b62c8a28f1e5629c59532 # v4.1.3',
        '      - name: Calcular o hash e assinar (keyless, certificado do próprio workflow)',
        '        run: |',
        '          set -euo pipefail',
        '          mkdir "$RUNNER_TEMP/pacote" && git archive HEAD | tar -x -C "$RUNNER_TEMP/pacote"',
        '          (cd "$RUNNER_TEMP" && npx --yes ezproof@latest hash-package pacote) > hash.txt',
        '          cosign sign-blob --yes --bundle harness-package.sigstore.json hash.txt',
        '          rm hash.txt',
      ];
  return [
    '# Gerado por `ezproof package new` (ADR-0050). Assina o pacote quando uma tag v* é criada e grava o bundle na tag.',
    '# OBRIGATÓRIO: troque `ezproof@latest` por uma versão exata (o passo recebe a chave ou o token) e restrinja quem cria tag v*.',
    'name: release-assinada',
    'on:',
    '  push:',
    "    tags: ['v*']",
    'permissions:',
    '  contents: read',
    'jobs:',
    '  assinar:',
    '    runs-on: ubuntu-latest',
    '    permissions:',
    '      contents: write # commitar o bundle e mover a tag para esse commit',
    ...(chave ? [] : ['      id-token: write # token OIDC: vira o certificado Sigstore']),
    // A chave fica num environment protegido (aprovador obrigatório), não exposta a todo job que rodar por tag.
    ...(chave ? ['    environment: assinatura # crie em Settings > Environments, com revisor obrigatório'] : []),
    '    steps:',
    '      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
    '        with:',
    '          fetch-depth: 0',
    '      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0',
    '        with:',
    '          node-version: 24',
    ...assinar,
    '      - name: Publicar o bundle no commit da tag',
    '        run: |',
    '          git config user.name "github-actions[bot]"',
    '          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"',
    '          git add harness-package.sigstore.json',
    `          git commit -m "chore: bundle de assinatura de \${GITHUB_REF_NAME}"`,
    `          git tag -f "\${GITHUB_REF_NAME}"`,
    `          git push --force origin "refs/tags/\${GITHUB_REF_NAME}"`,
    '',
  ].join('\n');
}

export async function novoPacote(ctx: Contexto, o: OpcoesDeNew): Promise<ResultadoDoComando> {
  const naPasta = problemaNaPasta(o.pasta);
  if (naPasta) return falha(naPasta);
  const nome = NOME.exec(o.name);
  if (!nome) return falha('use --name <login>/<pacote> em minúsculas (ex.: acme/padroes-backend).');
  const repositorio = canonizarRepositorio(o.repository);
  const partes = partesDaUrl(repositorio);
  if (!partes)
    return falha('use --repository https://<host>/<login>/<repo> (ex.: https://github.com/acme/padroes-backend).');
  if (partes.owner !== nome[1])
    return falha(`o repositório precisa ser da conta "${e(nome[1] ?? '')}", dona do pacote.`);
  if (o.trustRoot !== undefined && !ID.test(o.trustRoot))
    return falha('--trust-root inválido (minúsculas, dígitos, hífen).');
  if ((await listarSeForPasta(ctx, o.pasta)).length > 0) {
    return falha(`${e(o.pasta)} já tem arquivos; o "package new" não sobrescreve. Use "package add" para completar.`);
  }
  const ghes = partes.host !== HOST_PUBLICO;
  const manifesto = {
    manifestVersion: 0,
    name: o.name,
    version: '0.1.0',
    description: o.description ?? `Pacote ${nome[2]} da empresa`,
    license: 'UNLICENSED',
    repository: repositorio,
    signature:
      o.trustRoot !== undefined
        ? { trustRoot: o.trustRoot }
        : {
            identity: `${repositorio}/${WORKFLOW}@refs/tags/v0.1.0`,
            issuer: ghes ? `https://${partes.host}/_services/token` : 'https://token.actions.githubusercontent.com',
          },
    components: [] as unknown[],
  };
  const readme = [
    `# ${o.name}`,
    '',
    manifesto.description,
    '',
    'Pacote do ezproof. Para conferir antes de publicar: `npx ezproof package check <pasta>`.',
    'Para o passo a passo de publicação: `npx ezproof package guide publish`.',
    '',
  ].join('\n');
  const arquivos: [string, string][] = [
    [`${o.pasta}/${MANIFESTO}`, `${JSON.stringify(manifesto, null, 2)}\n`],
    [`${o.pasta}/README.md`, readme],
    [`${o.pasta}/${WORKFLOW}`, workflowDeRelease(o.trustRoot !== undefined)],
  ];
  if (o.dryRun)
    return {
      code: 0,
      output: ['dry-run: nada foi gravado. Criaria:', ...arquivos.map(([c]) => `  ${e(c)}`)],
      erros: [],
    };
  for (const [c, t] of arquivos) await ctx.arquivos.gravar(c, t);
  const avisoGhes =
    ghes && o.trustRoot === undefined
      ? [
          'Atenção: em GitHub Enterprise a assinatura por workflow precisa de um Sigstore da empresa; declare-o em "trustRoots" e acrescente "trustRoot" na assinatura do manifesto (ezproof package guide trust-roots).',
        ]
      : [];
  return {
    code: 0,
    output: [
      `Pacote criado em ${e(o.pasta)}:`,
      ...arquivos.map(([c]) => `  ${e(c)}`),
      ...avisoGhes,
      `Próximo passo: ezproof package add ${e(o.pasta)} <arquivo-da-skill-ou-agente>`,
    ],
    erros: [],
  };
}

// ---------------------------------------------------------------- add

export interface OpcoesDeAddAoPacote {
  readonly pasta: string;
  /** Arquivo do componente, ou a pasta de uma skill (com SKILL.md). */
  readonly origem: string;
  readonly type?: string;
  readonly id?: string;
  readonly dryRun: boolean;
}

/** Tipo pelo caminho: SKILL.md (ou pasta com ele) = skill; .md em agents/agentes = agente; resto = instrução. */
export function tipoPeloCaminho(caminho: string, temSkill: boolean): (typeof TIPOS_DE_COMPONENTE)[number] {
  if (temSkill || caminho.endsWith('/SKILL.md') || caminho === 'SKILL.md') return 'skill';
  const pastas = caminho.split('/').slice(0, -1);
  if (pastas.includes('agents') || pastas.includes('agentes') || caminho.endsWith('.agent.md')) return 'agent';
  return 'instruction';
}

export async function adicionarAoPacote(ctx: Contexto, o: OpcoesDeAddAoPacote): Promise<ResultadoDoComando> {
  const naPasta = problemaNaPasta(o.pasta);
  if (naPasta) return falha(naPasta);
  const textoDoManifesto = await lerSeExiste(ctx.arquivos, `${o.pasta}/${MANIFESTO}`);
  if (textoDoManifesto === undefined) {
    return falha(
      `${e(o.pasta)} não tem ${MANIFESTO}. Crie o pacote antes: ezproof package new ${e(o.pasta)} --name <login>/<pacote> --repository <url>`,
    );
  }
  // O manifesto recém-criado ainda não tem componente (o schema pede ao menos um): só o resultado final é validado.
  let bruto: { name?: unknown; components?: Record<string, unknown>[] };
  try {
    bruto = JSON.parse(textoDoManifesto) as typeof bruto;
  } catch {
    return falha(`${e(o.pasta)}/${MANIFESTO} não é JSON válido.`);
  }
  if (typeof bruto !== 'object' || bruto === null) return falha(`${e(o.pasta)}/${MANIFESTO} não é um objeto JSON.`);
  const origem = o.origem.replace(/\\/g, '/').replace(/\/+$/, '');
  if (origem.split('/').some((s) => s === '..') || origem.startsWith('/') || /^[A-Za-z]:/.test(origem)) {
    return falha('a origem precisa ser um caminho relativo dentro do projeto (sem "..").');
  }
  // Nada de pasta oculta (.env, .harness, .git, .ssh) nem arquivo com cara de segredo: o pacote vai ser publicado.
  // Exceção: as pastas onde as IAs guardam skills e agentes (.claude, .github, .cursor, .agents), só no começo.
  const [primeiro, ...resto] = origem.split('/');
  const problemaDaOrigem = problemaNaPastaLocal(
    PASTAS_DE_IA.includes((primeiro ?? '').toLowerCase()) ? resto.join('/') || 'x' : origem,
  );
  if (problemaDaOrigem) return falha(`origem recusada: ${problemaDaOrigem}.`);
  if (PADROES_DE_SEGREDO.some((padrao) => globsSeCruzam(origem, padrao) || globsSeCruzam(`${origem}/x`, padrao))) {
    return falha('origem recusada: o caminho parece um segredo (ex.: .env, chave, credencial).');
  }
  // Pasta (skill com SKILL.md e arquivos de apoio) ou um arquivo só.
  const daPasta = (await listarSeForPasta(ctx, origem)).filter((c) => !c.split('/').some((s) => s === '.git'));
  const arquivo = daPasta.length === 0 ? await lerSeExiste(ctx.arquivos, origem) : undefined;
  if (daPasta.length === 0 && arquivo === undefined) return falha(`${e(origem)} não existe.`);
  const temSkill = daPasta.some((c) => c === `${origem}/SKILL.md`);
  if (daPasta.length > 0 && !temSkill)
    return falha(`${e(origem)} é uma pasta sem SKILL.md; aponte para o arquivo do componente.`);
  const tipo = o.type ?? tipoPeloCaminho(origem, temSkill);
  if (!(TIPOS_DE_COMPONENTE as readonly string[]).includes(tipo))
    return falha(`tipo "${e(tipo)}" desconhecido; use: ${TIPOS_DE_COMPONENTE.join(', ')}.`);
  if (tipo === 'hook' || tipo === 'mcp') {
    return falha(
      'hook e MCP pedem comando e permissões declarados: edite o manifesto à mão (ezproof package guide components).',
    );
  }
  const base = origem.split('/').pop() ?? '';
  const id =
    o.id ??
    (temSkill || base === 'SKILL.md'
      ? (origem.split('/').at(temSkill ? -1 : -2) ?? '')
      : base.replace(/(?:\.agent)?\.md$/, '')
    ).toLowerCase();
  if (!ID.test(id)) return falha(`id "${e(id)}" inválido; passe --id <minúsculas-e-hífen>.`);
  if ((bruto.components ?? []).some((c) => c?.id === id)) return falha(`o pacote já tem o componente "${e(id)}".`);
  const pastaDoTipo =
    { skill: 'skills', agent: 'agents', instruction: 'instructions', policy: 'policies' }[tipo] ?? 'outros';
  const copias: [string, string][] = [];
  let arquivoDoComponente: string;
  if (temSkill) {
    for (const c of daPasta)
      copias.push([`${pastaDoTipo}/${id}/${c.slice(origem.length + 1)}`, await ctx.arquivos.read(c)]);
    arquivoDoComponente = `${pastaDoTipo}/${id}/SKILL.md`;
  } else {
    arquivoDoComponente =
      tipo === 'skill' ? `${pastaDoTipo}/${id}/SKILL.md` : `${pastaDoTipo}/${id}.${tipo === 'policy' ? 'json' : 'md'}`;
    copias.push([arquivoDoComponente, arquivo ?? '']);
  }
  bruto.components = [...(bruto.components ?? []), { id, type: tipo, file: arquivoDoComponente }];
  const novo = `${JSON.stringify(bruto, null, 2)}\n`;
  const conferido = validarManifesto(novo);
  if (!conferido.ok) return falha(...formatarErros(`${o.pasta}/${MANIFESTO}`, conferido.erros));
  const alvos = [...copias.map(([c]) => `${o.pasta}/${c}`), `${o.pasta}/${MANIFESTO}`];
  if (o.dryRun)
    return { code: 0, output: ['dry-run: nada foi gravado. Gravaria:', ...alvos.map((a) => `  ${e(a)}`)], erros: [] };
  for (const [c, t] of copias) await ctx.arquivos.gravar(`${o.pasta}/${c}`, t);
  await ctx.arquivos.gravar(`${o.pasta}/${MANIFESTO}`, novo);
  return {
    code: 0,
    output: [
      `Componente "${e(id)}" (${tipo}) adicionado ao pacote ${e(conferido.valor.name)}:`,
      ...alvos.map((a) => `  ${e(a)}`),
      `Próximo passo: ezproof package check ${e(o.pasta)}`,
    ],
    erros: [],
  };
}

// ---------------------------------------------------------------- check

type Marca = 'ok' | 'erro' | 'aviso';
interface Item {
  readonly marca: Marca;
  readonly texto: string;
  readonly conserto?: string;
}

const SIMBOLO: Record<Marca, string> = { ok: '[ok]', erro: '[erro]', aviso: '[aviso]' };

/** Laudo "pronto para publicar?" de uma pasta de pacote. Só leitura, offline. */
export async function conferirPacote(ctx: Contexto, pasta: string): Promise<ResultadoDoComando> {
  const naPasta = problemaNaPasta(pasta);
  if (naPasta) return falha(naPasta);
  const arquivos = await lerPastaLocal(ctx.arquivos, pasta);
  if (arquivos.size === 0)
    return falha(
      `${e(pasta)}: pasta vazia ou inexistente. Para criar: ezproof package new ${e(pasta)} --name <login>/<pacote> --repository <url>`,
    );
  const itens: Item[] = [];
  const texto = arquivos.get(MANIFESTO);
  let manifesto: Manifesto | undefined;
  if (texto === undefined) {
    itens.push({
      marca: 'erro',
      texto: `falta ${MANIFESTO}`,
      conserto: `ezproof package new ${pasta} --name <login>/<pacote> --repository <url>`,
    });
  } else {
    const m = validarManifesto(texto);
    if (m.ok) {
      manifesto = m.valor;
      itens.push({
        marca: 'ok',
        texto: `manifesto válido (${m.valor.name} ${m.valor.version}, ${m.valor.components.length} componente(s))`,
      });
    } else {
      for (const x of formatarErros(MANIFESTO, m.erros))
        itens.push({
          marca: 'erro',
          texto: x,
          conserto: 'corrija o campo indicado (ezproof package guide components)',
        });
    }
  }
  if (manifesto) {
    if (manifesto.components.length === 0)
      itens.push({
        marca: 'erro',
        texto: 'o pacote não tem componentes',
        conserto: `ezproof package add ${pasta} <arquivo>`,
      });
    for (const c of manifesto.components) {
      if (!arquivos.has(c.file))
        itens.push({
          marca: 'erro',
          texto: `o componente "${c.id}" aponta para ${c.file}, que não existe`,
          conserto: 'corrija "file" no manifesto ou copie o arquivo',
        });
    }
  }
  const hash = hashDoConteudo(arquivosParaHash(arquivos));
  if (hash.ok) itens.push({ marca: 'ok', texto: `hash do conteúdo: ${hash.valor}` });
  else for (const x of hash.erros) itens.push({ marca: 'erro', texto: e(x.mensagem) });

  const config = await configDoProjeto(ctx);
  // Scan: o piso do projeto, e no mínimo "alta" (publicar algo com achado grave nunca passa).
  const modo = modoMaisRigido(config ? modoDoScan(config, {}) : 'never', 'high');
  const scan = resumirScan(arquivos, modo);
  if (scan.bloqueios.length > 0) {
    itens.push({
      marca: 'erro',
      texto: `scan: ${scan.bloqueios.length} achado(s) que bloqueiam (nível "${modo}")`,
      conserto: `ezproof scan ${pasta} e remova o conteúdo apontado`,
    });
  } else if (scan.total > 0) {
    itens.push({
      marca: 'aviso',
      texto: `scan: ${scan.total} achado(s) leves`,
      conserto: `revise com ezproof scan ${pasta}`,
    });
  } else itens.push({ marca: 'ok', texto: 'scan: nenhum achado' });

  const q = avaliarQualidade(arquivos);
  const errosQ = q.achados.filter((a) => a.gravidade === 'erro');
  const avisosQ = q.achados.filter((a) => a.gravidade === 'aviso');
  if (errosQ.length > 0) {
    for (const a of errosQ) itens.push({ marca: 'erro', texto: `qualidade: ${e(a.file)} ${a.rule}: ${a.mensagem}` });
  } else itens.push({ marca: 'ok', texto: `qualidade: ${q.components} componente(s) sem erro` });
  if (avisosQ.length > 0)
    itens.push({
      marca: 'aviso',
      texto: `qualidade: ${avisosQ.length} aviso(s)`,
      conserto: `ezproof quality ${pasta}`,
    });

  if (manifesto) itens.push(...(await itensDeAssinatura(ctx, manifesto, arquivos, config)));

  const erros = itens.filter((i) => i.marca === 'erro').length;
  const saida = itens.flatMap((i) => [
    `${SIMBOLO[i.marca]} ${i.texto}`,
    ...(i.conserto ? [`       conserto: ${i.conserto}`] : []),
  ]);
  saida.push(
    erros === 0
      ? `PRONTO para publicar. Passo a passo: ezproof package guide publish`
      : `NÃO PRONTO: ${erros} erro(s). Corrija e rode de novo: ezproof package check ${e(pasta)}`,
  );
  return { code: erros === 0 ? 0 : 1, output: saida, erros: [] };
}

async function itensDeAssinatura(
  ctx: Contexto,
  m: Manifesto,
  arquivos: ReadonlyMap<string, string>,
  config: Configuracao | undefined,
): Promise<Item[]> {
  const itens: Item[] = [];
  const repo = m.repository.toLowerCase();
  const host = partesDaUrl(repo)?.host ?? '';
  if (config) {
    if (!hostConfiavel(host, config.trustedHosts)) {
      itens.push({
        marca: 'erro',
        texto: `o host ${host} não é confiável neste projeto`,
        conserto: 'declare-o em "trustedHosts" (ezproof package guide hosts)',
      });
    }
    const permitido = config.allowedSources.some((o) => repositorioOriginal(o, config.trustedHosts) === repo);
    if (!permitido) {
      itens.push({
        marca: 'aviso',
        texto: `${repo} ainda não está em "allowedSources"`,
        conserto: `acrescente "${repo}" (ou o espelho dele) em allowedSources no .harness/config.json de quem vai instalar`,
      });
    }
  }
  const s = m.signature;
  if (!s) {
    itens.push({
      marca: 'aviso',
      texto: 'sem assinatura declarada: o pacote fica no nível "community"',
      conserto: 'ezproof package guide signing',
    });
    return itens;
  }
  if (s.trustRoot === undefined || !s.identity.startsWith('key:')) {
    const ok = identidadeDoRepositorio(s.identity, repo);
    const ref = s.identity.split('@')[1] ?? '';
    if (!ok)
      itens.push({
        marca: 'erro',
        texto: 'a identidade da assinatura não é um workflow (com @refs/tags/) do próprio repositório',
      });
    if (ref !== `refs/tags/v${m.version}`) {
      itens.push({
        marca: 'erro',
        texto: `a identidade cita ${ref || '(nada)'}, mas a versão é ${m.version}`,
        conserto: `troque o final da identidade por @refs/tags/v${m.version}`,
      });
    }
    const arquivoDoWorkflow = s.identity.split('/.github/workflows/')[1]?.split('@')[0];
    if (arquivoDoWorkflow && !arquivos.has(`.github/workflows/${arquivoDoWorkflow}`)) {
      itens.push({
        marca: 'erro',
        texto: `falta o workflow .github/workflows/${arquivoDoWorkflow} que assina o pacote`,
        conserto: 'ezproof package guide signing',
      });
    }
  } else if (!arquivos.has(WORKFLOW)) {
    itens.push({
      marca: 'aviso',
      texto: `sem ${WORKFLOW}: assine com "ezproof package sign" antes de criar a tag`,
      conserto: 'ezproof package guide signing',
    });
  }
  if (config) {
    const confianca = await carregarConfianca(ctx, config);
    if (!confianca.ok) itens.push(...confianca.erros.map((x) => ({ marca: 'erro' as const, texto: x })));
    else {
      const r = escolherRaiz(s, repo, confianca.valor);
      if ('reason' in r)
        itens.push({
          marca: 'erro',
          texto: `assinatura não seria aceita neste projeto: ${e(r.reason)}`,
          conserto: 'ezproof package guide trust-roots',
        });
      else
        itens.push({
          marca: 'ok',
          texto: `assinatura declarada aceita por este projeto (${s.trustRoot ?? 'Sigstore público'})`,
        });
    }
  }
  if (arquivos.has(ARQUIVO_DA_ASSINATURA)) {
    itens.push({
      marca: 'aviso',
      texto: `${ARQUIVO_DA_ASSINATURA} já existe na pasta; o workflow grava um novo a cada tag`,
      conserto: 'não versione o bundle à mão',
    });
  }
  return itens;
}

// ---------------------------------------------------------------- sign

/**
 * `package sign <pasta>`: assina o hash do pacote com a chave privada PEM da variável `EZPROOF_SIGNING_KEY` e grava o
 * bundle na pasta. Para pacote declarado com `signature.trustRoot` de chave. A chave chega pela CLI, nunca por arquivo
 * do projeto nem argumento.
 */
export async function assinarPacote(
  ctx: Contexto,
  pasta: string,
  chavePrivada: string | undefined,
): Promise<ResultadoDoComando> {
  const naPasta = problemaNaPasta(pasta);
  if (naPasta) return falha(naPasta);
  if (chavePrivada === undefined || chavePrivada.trim() === '') {
    return falha(
      `defina a variável ${VARIAVEL_DA_CHAVE} com a chave privada PEM (no CI, um segredo; nunca no repositório).`,
    );
  }
  const arquivos = await lerPastaLocal(ctx.arquivos, pasta);
  const texto = arquivos.get(MANIFESTO);
  if (texto === undefined) return falha(`${e(pasta)} não tem ${MANIFESTO}.`);
  const m = validarManifesto(texto);
  if (!m.ok) return falha(...formatarErros(`${pasta}/${MANIFESTO}`, m.erros));
  if (!m.valor.signature?.identity.startsWith('key:')) {
    return falha('o manifesto não declara assinatura por chave ("signature": { "trustRoot": "<raiz>" }).');
  }
  const h = hashDoConteudo(arquivosParaHash(arquivos));
  if (!h.ok) return falha(...h.erros.map((x) => e(x.mensagem)));
  let bundle: string;
  try {
    bundle = assinarComChave(chavePrivada, h.valor);
  } catch {
    // Nunca ecoa a chave nem a mensagem da biblioteca (pode citar trechos do PEM).
    return falha(`a chave em ${VARIAVEL_DA_CHAVE} não é uma chave privada PEM EC (P-256) ou RSA válida.`);
  }
  await ctx.arquivos.gravar(`${pasta}/${ARQUIVO_DA_ASSINATURA}`, bundle);
  return {
    code: 0,
    output: [
      `assinado ${h.valor} com a raiz "${e(m.valor.signature.trustRoot ?? '')}": ${e(pasta)}/${ARQUIVO_DA_ASSINATURA}`,
    ],
    erros: [],
  };
}

// ---------------------------------------------------------------- guide

export const TOPICOS_DO_GUIA = [
  'overview',
  'publish',
  'sources',
  'signing',
  'trust-roots',
  'hosts',
  'catalog',
  'components',
] as const;

/** Guia embutido (o "manual de bolso" que o agente de ajuda lê). Texto em português, como o resto da saída. */
export function guia(topico: string, pasta = '<pasta do projeto>'): string[] {
  const t: Record<(typeof TOPICOS_DO_GUIA)[number], string[]> = {
    overview: [
      'Pacotes da empresa no ezproof, em 5 passos:',
      '  1. Criar: ezproof package new pacotes/meu-pacote --name <login>/<pacote> --repository https://github.com/<login>/<pacote>',
      '  2. Completar: ezproof package add pacotes/meu-pacote .claude/skills/minha-skill',
      '  3. Conferir: ezproof package check pacotes/meu-pacote (manifesto, scan, qualidade, assinatura)',
      '  4. Publicar: ezproof package guide publish (repositório próprio + tag vX.Y.Z assinada)',
      '  5. Instalar nos projetos: allowedSources + ezproof add <url> --range "^X.Y.0" (ezproof package guide sources)',
      `Tópicos: ${TOPICOS_DO_GUIA.join(', ')}. Ex.: ezproof package guide signing`,
    ],
    publish: [
      `Publicar um pacote da empresa (terminal na pasta do projeto, ${pasta}):`,
      '  1. Rode: ezproof package check pacotes/meu-pacote   (esperado: termina em PRONTO)',
      '  2. No GitHub da empresa, crie o repositório com o endereço exato de "repository" do manifesto.',
      '  3. Copie o CONTEÚDO de pacotes/meu-pacote para a raiz desse repositório; commit e push na branch principal.',
      '  4. Rode, no clone do repositório do pacote: git tag v0.1.0 && git push origin v0.1.0   (a tag é a versão do manifesto)',
      '  5. Acompanhe a action "release-assinada": ela grava harness-package.sigstore.json e move a tag.',
      '  6. Num projeto de teste: acrescente a URL em "allowedSources" e rode: ezproof add <url> --range "^0.1.0" e ezproof list',
      '  Esperado: o ezproof list mostra o pacote com "confiança: verified". Se aparecer "community", veja ezproof package guide signing.',
      'Nova versão: suba "version" no manifesto (e o final da identidade, @refs/tags/vX.Y.Z), rode o check e crie a tag nova.',
      'Catálogo da empresa (opcional): ezproof package guide catalog.',
    ],
    sources: [
      'De onde se instala: só o que está em "allowedSources" de .harness/config.json, por URL exata.',
      '  "allowedSources": ["https://github.com/acme/padroes-backend"]',
      'Depois: ezproof add https://github.com/acme/padroes-backend --range "^1.0.0" e ezproof apply.',
      'Exigir assinatura: "minTrust": "verified" (pacote sem assinatura conferida é recusado).',
      'Acrescentar origem é afrouxar: no PR, o validate --server exige review de um aprovador.',
    ],
    signing: [
      'Três jeitos de assinar (o manifesto declara qual; o projeto decide o que aceita):',
      '  a) Sigstore público (padrão, repositório público no github.com): o workflow .github/workflows/release-assinada.yml',
      '     assina sem chave. Manifesto: "signature": { "identity": "<repo>/.github/workflows/release-assinada.yml@refs/tags/vX.Y.Z",',
      '     "issuer": "https://token.actions.githubusercontent.com" }. Expõe o nome do repositório no registro público Rekor.',
      '  b) Sigstore da empresa (privado): igual ao (a), mais "trustRoot": "<nome>" no manifesto e a raiz em trustRoots.',
      '  c) Chave da empresa: manifesto "signature": { "trustRoot": "<nome>" }; o CI roda',
      `     ${VARIAVEL_DA_CHAVE}=<segredo> ezproof package sign . antes de gravar a tag. Nada vai para registro público.`,
      'Gerar a chave (uma vez, fora do repositório; o ideal é um KMS):',
      '  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out empresa.key   (EC P-256 ou RSA; Ed25519 não)',
      '  openssl pkey -in empresa.key -pubout -out .harness/trust/empresa.pub',
      'Guarde empresa.key como segredo do CI (EZPROOF_SIGNING_KEY) e apague a cópia local.',
    ],
    'trust-roots': [
      'Raízes de confiança (.harness/config.json), além do Sigstore público:',
      '  "trustRoots": [',
      '    { "name": "acme-chave", "kind": "key", "file": ".harness/trust/acme.pub", "owners": ["https://github.com/acme"] },',
      '    { "name": "acme-sigstore", "kind": "sigstore", "file": ".harness/trust/acme-trusted-root.json" }',
      '  ],',
      '  "publicSigstore": false   (opcional: só as raízes da empresa valem)',
      '"owners" limita para quem a raiz assina (obrigatório em "key"). O arquivo fica versionado: trocar a raiz passa por PR.',
      'A raiz "sigstore" é o trusted_root.json do Sigstore da empresa (Fulcio + Rekor próprios).',
    ],
    hosts: [
      'Hosts além do github.com (.harness/config.json):',
      '  "trustedHosts": [',
      '    { "host": "github.acme.com.br", "kind": "ghes" },',
      '    { "host": "git.acme.com.br", "kind": "mirror", "mirrorOf": "github.com" }',
      '  ]',
      '"ghes": GitHub Enterprise Server. A assinatura por workflow do GHES precisa de uma raiz "sigstore" da empresa',
      '  (o Sigstore público não aceita o GHES) ou de uma raiz "key".',
      '"mirror": espelho Git interno (mesmo caminho dono/repo). O manifesto e a assinatura continuam os do original;',
      '  o espelho só serve os bytes. allowedSources cita a URL do espelho.',
      'validate --server no GHES: defina GITHUB_API_URL (o runner do GHES já define).',
    ],
    catalog: [
      'Catálogo da empresa: um repositório com catalogo.json + harness-package.sigstore.json, assinado como um pacote.',
      '  catalogo.json: { "catalogVersion": 0, "packages": [ { "name": "acme/padroes", "description": "...",',
      '    "repository": "https://github.com/acme/padroes", "tags": ["backend"] } ] }',
      'Nos projetos: "catalog": { "repository": "<url>", "repositoryId": "<id numérico>", "workflow": "assinar-catalogo.yml" }',
      '  ou, assinado com chave: "catalog": { "repository": "<url>", "trustRoot": "acme-chave" }.',
      'Depois: ezproof search <termo>. Estar no catálogo não aprova: o add confere origem, assinatura e scan.',
    ],
    components: [
      'Tipos de componente: instruction, agent, skill, policy (hook e mcp exigem comando e permissões declarados).',
      'Cada um: { "id": "<minúsculas-e-hífen>", "type": "<tipo>", "file": "<caminho no pacote>" }.',
      'ezproof package add <pasta> <arquivo-ou-pasta-da-skill> copia e registra; para hook/mcp edite o manifesto à mão.',
      'Formato completo: schemas/package-manifest.v0.schema.json.',
    ],
  };
  const linhas = (t as Record<string, string[]>)[topico];
  return linhas ?? [`tópico "${e(topico)}" desconhecido; use: ${TOPICOS_DO_GUIA.join(', ')}.`];
}

export function mostrarGuia(topico: string | undefined, pasta?: string): ResultadoDoComando {
  const alvo = topico ?? 'overview';
  const ok = (TOPICOS_DO_GUIA as readonly string[]).includes(alvo);
  return { code: ok ? 0 : 1, output: ok ? guia(alvo, pasta) : [], erros: ok ? [] : guia(alvo) };
}
