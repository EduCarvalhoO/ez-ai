// Comandos do hub de auditoria (ADR-0049): `hub init|add|status|verify|evidence` rodam dentro do clone do repositório
// central da empresa; `audit ship` e `audit archive` rodam no repositório de código e escrevem no hub. Nada aqui usa
// rede: quem faz `git push` do hub é a pessoa ou o CI. Nada é gravado por cima: cada pacote é uma pasta nova.
import { idDaCorrente, type AncoraDoLog, PADRAO_DO_NOME } from '../auditoria/ancora.js';
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import { arquivarMeses, lerAuditoria, mesesDoLog } from '../auditoria/registro.js';
import {
  ARQUIVO_DO_MANIFESTO_DO_PACOTE,
  CAMINHO_DO_HUB,
  correntesDoRepositorio,
  GITATTRIBUTES_DO_HUB,
  type Hub,
  lerCorrente,
  lotesDeEventos,
  montarPacote,
  type PacoteLido,
  pastaDaCorrente,
  repositoriosNaoCadastrados,
  serializarHub,
  ultimoPacote,
  validarHub,
} from '../hub/hub.js';
import { sha256 } from '../evidencia/relatorio.js';
import { ARQUIVO_DO_MANIFESTO_DA_EMPRESA, montarEvidenciaDaEmpresa } from '../hub/evidencia-da-empresa.js';
import { validarLockfile } from '../lockfile/lockfile.js';
import type { Relogio, SistemaDeArquivos } from '../portas/index.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { estadoDoItem } from '../workflow/motor.js';
import { RECUSA_DE_AGENTE } from './auditoria.js';
import {
  CAMINHO_DO_LOCKFILE,
  type Contexto,
  carregarConfiguracao,
  formatarErros,
  lerSeExiste,
  passoAPasso,
  type ResultadoDoComando,
} from './base.js';
import { serializarLockfile } from './escrita.js';
import { PADRAO_DE_DATA, regrasAtivas } from './evidencia.js';
import { carregarConfiguracaoDoWorkflow } from './workflow.js';
import { montarPainel } from '../hub/painel.js';
import { type ChavesDeAprovadores, conferirGatesAssinados, validarChaves } from '../aprovacao/chave-externa.js';
import { CAMINHO_DO_DESTINO_DO_HUB, type ConfiguracaoDoDestino, validarDestino } from '../hub/destino.js';

/** O que os comandos do hub precisam: os arquivos do clone do hub, o relógio e a versão do ez-ai. */
export interface ContextoDoHub {
  readonly arquivos: SistemaDeArquivos;
  readonly relogio: Relogio;
  readonly harness: string;
  /**
   * Texto do arquivo de chaves confiável vindo de fora do hub (`--keys`, por exemplo o `approver-keys.json` da branch
   * protegida do repositório de código, lido pelo CI). Tem precedência sobre o `approver-keys.json` do hub (ADR-0051).
   */
  readonly chavesConfiaveis?: string;
}

const erro = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });
const t = escaparInvisiveis;

export async function carregarHub(
  arquivos: SistemaDeArquivos,
): Promise<{ ok: true; hub: Hub } | { ok: false; erros: string[] }> {
  const texto = await lerSeExiste(arquivos, CAMINHO_DO_HUB);
  if (texto === undefined) {
    return {
      ok: false,
      erros: [
        `${CAMINHO_DO_HUB} não existe em ${arquivos.raiz}: esta pasta não é o clone do hub de auditoria.\n${passoAPasso(arquivos.raiz, ['git clone <url-do-repositório-de-auditoria-da-empresa>', 'ez-ai hub init <nome-da-empresa>'], 'o hub passa a ter ez-ai-hub.json, .gitattributes e README.md')}`,
      ],
    };
  }
  const r = validarHub(texto);
  return r.ok ? { ok: true, hub: r.valor } : { ok: false, erros: formatarErros(CAMINHO_DO_HUB, r.erros) };
}

const README_DO_HUB = (nome: string): string =>
  [
    `# Hub de auditoria: ${nome}`,
    '',
    'Repositório gerado pelo ez-ai (ADR-0049). Recebe os pacotes de auditoria de cada repositório de código e de cada dev.',
    '',
    '- `ez-ai-hub.json`: repositórios que podem enviar pacotes (`ez-ai hub add <repo>`).',
    '- `repos/<repo>/<corrente>/<seq>-<seq>/`: um pacote por envio; nunca edite nem apague.',
    '- Conferir tudo: `ez-ai hub verify`. Evidência da empresa: `ez-ai hub evidence --from AAAA-MM-DD --to AAAA-MM-DD`.',
    '- Proteja a branch principal: sem force push e sem apagar (veja o guia de auditoria central do ez-ai).',
    '',
  ].join('\n');

export async function iniciarHub(h: ContextoDoHub, nome: string, dryRun: boolean): Promise<ResultadoDoComando> {
  const novo: Hub = { hubVersion: 0, name: nome, repositories: [] };
  const valido = validarHub(serializarHub(novo));
  if (!valido.ok) return erro(...formatarErros('hub', valido.erros));
  if (dryRun)
    return { code: 0, output: [`dry-run: criaria ${CAMINHO_DO_HUB}, .gitattributes e README.md.`], erros: [] };
  if (!(await h.arquivos.criarExclusivo(CAMINHO_DO_HUB, serializarHub(novo)))) {
    return erro(`${CAMINHO_DO_HUB} já existe; use "ez-ai hub add <repo>" para cadastrar repositórios.`);
  }
  const avisos: string[] = [];
  if (!(await h.arquivos.criarExclusivo('.gitattributes', GITATTRIBUTES_DO_HUB))) {
    const atual = (await lerSeExiste(h.arquivos, '.gitattributes')) ?? '';
    if (!atual.includes('repos/** -text')) {
      avisos.push(
        `aviso: .gitattributes já existia e não foi alterado; acrescente a linha "repos/** -text linguist-generated=true gitlab-generated=true" (sem ela, o Git do Windows pode trocar o fim de linha e o hash dos pacotes deixa de bater).`,
      );
    }
  }
  await h.arquivos.criarExclusivo('README.md', README_DO_HUB(nome));
  return {
    code: 0,
    output: [
      `Hub "${t(nome)}" criado.`,
      passoAPasso(
        h.arquivos.raiz,
        [
          'ez-ai hub add <repo> (um por repositório de código)',
          'git add -A',
          'git commit -m "chore(audit): cria o hub"',
          'git push',
        ],
        'o hub fica no servidor Git da empresa, pronto para receber pacotes',
      ),
    ],
    erros: avisos,
  };
}

export async function incluirNoHub(
  h: ContextoDoHub,
  nome: string,
  descricao: string | undefined,
  dryRun: boolean,
): Promise<ResultadoDoComando> {
  const hub = await carregarHub(h.arquivos);
  if (!hub.ok) return erro(...hub.erros);
  const novo: Hub = {
    ...hub.hub,
    repositories: [...hub.hub.repositories, { name: nome, ...(descricao ? { description: descricao } : {}) }],
  };
  const texto = serializarHub(novo);
  const valido = validarHub(texto);
  if (!valido.ok) return erro(...formatarErros(CAMINHO_DO_HUB, valido.erros));
  if (dryRun) return { code: 0, output: [`dry-run: cadastraria "${t(nome)}".`], erros: [] };
  await h.arquivos.gravar(CAMINHO_DO_HUB, texto);
  return {
    code: 0,
    output: [`Repositório "${t(nome)}" cadastrado (${novo.repositories.length} no hub). Faça commit e push do hub.`],
    erros: [],
  };
}

/** Teto de pacotes lidos numa conferência do hub (B4): acima disso, divida o hub por período ou por área. */
export const MAXIMO_DE_PACOTES_POR_CONFERENCIA = 100_000;

export interface Conferencia {
  readonly linhas: string[];
  readonly problemas: string[];
  readonly avisos: string[];
  readonly correntes: Awaited<ReturnType<typeof lerCorrente>>[];
  /** Gates assinados com chave externa, por `repo/corrente/seq`: `true` = confere com o approver-keys.json do hub. */
  readonly gatesAssinados: Map<string, boolean>;
}

/** Chaves dos aprovadores guardadas no hub (ADR-0051): a âncora fora da máquina do dev para conferir G1/G3 assinados. */
export const CAMINHO_DAS_CHAVES_DO_HUB = 'approver-keys.json';

export async function carregarChavesDoHub(
  arquivos: SistemaDeArquivos,
): Promise<{ ok: true; chaves?: ChavesDeAprovadores } | { ok: false; erro: string }> {
  const texto = await lerSeExiste(arquivos, CAMINHO_DAS_CHAVES_DO_HUB);
  if (texto === undefined) return { ok: true };
  return lerChaves(texto, `${CAMINHO_DAS_CHAVES_DO_HUB} do hub`);
}

function lerChaves(
  texto: string,
  rotulo: string,
): { ok: true; chaves: ChavesDeAprovadores } | { ok: false; erro: string } {
  const r = validarChaves(texto);
  return r.ok
    ? { ok: true, chaves: r.valor }
    : { ok: false, erro: `${rotulo} é inválido: ${r.erros[0]?.mensagem ?? ''}` };
}

export async function conferirHub(h: ContextoDoHub, hub: Hub): Promise<Conferencia> {
  const linhas: string[] = [`Hub "${t(hub.name)}": ${hub.repositories.length} repositório(s) cadastrado(s)`];
  const problemas: string[] = [];
  const avisos: string[] = [];
  const correntes: Conferencia['correntes'] = [];
  const gatesAssinados = new Map<string, boolean>();
  const chaves =
    h.chavesConfiaveis !== undefined ? lerChaves(h.chavesConfiaveis, '--keys') : await carregarChavesDoHub(h.arquivos);
  if (!chaves.ok) problemas.push(chaves.erro);
  if (h.chavesConfiaveis === undefined && chaves.ok && chaves.chaves !== undefined)
    avisos.push(
      'chaves de aprovador lidas da raiz do hub: proteja approver-keys.json (CODEOWNERS ou política do bucket) ou use --keys com o arquivo aprovado no repositório de código',
    );
  let semChaves = 0;
  let pacotes = 0;
  for (const nome of await repositoriosNaoCadastrados(h.arquivos, hub)) {
    problemas.push(`repos/${t(nome)}: repositório não cadastrado em ${CAMINHO_DO_HUB}`);
  }
  for (const repo of hub.repositories) {
    const lista = await correntesDoRepositorio(h.arquivos, repo.name);
    problemas.push(...lista.problemas.map(t));
    if (lista.correntes.length === 0) {
      linhas.push(`  ${t(repo.name)}: nenhum pacote ainda`);
      continue;
    }
    for (const chain of lista.correntes) {
      const c = await lerCorrente(h.arquivos, repo.name, chain);
      correntes.push(c);
      problemas.push(...c.problemas.map(t));
      const eventos = c.pacotes.flatMap((p) => [...p.eventos]);
      if (chaves.ok && chaves.chaves) {
        for (const g of conferirGatesAssinados(eventos, chaves.chaves)) {
          gatesAssinados.set(`${repo.name}/${chain}/${g.seq}`, g.ok);
          if (!g.ok)
            problemas.push(
              `${t(repo.name)}/${chain} seq ${g.seq}: ${t(g.item)} ${g.step} assinado com chave que não confere com ${CAMINHO_DAS_CHAVES_DO_HUB} do hub (${t(g.motivo ?? '')})`,
            );
        }
      } else semChaves += eventos.filter((e) => (e.data as { channel?: string }).channel === 'webauthn').length;
      pacotes += c.pacotes.length;
      if (pacotes > MAXIMO_DE_PACOTES_POR_CONFERENCIA) {
        problemas.push(`o hub passa de ${MAXIMO_DE_PACOTES_POR_CONFERENCIA} pacotes; conferência interrompida`);
        return { linhas, problemas, avisos, correntes, gatesAssinados };
      }
      // Uma corrente é de uma máquina: remetente que muda no meio pode ser âncora forjada para continuar a corrente
      // de outra pessoa (M1). Aviso, não erro: o e-mail do Git também muda por motivo legítimo.
      const remetentes = [...new Set(c.pacotes.map((p) => p.manifesto.shippedBy.id))];
      if (remetentes.length > 1) {
        avisos.push(
          `aviso: ${t(repo.name)}/${chain} tem mais de um remetente (${remetentes.map(t).join(', ')}); confira no histórico do Git do hub quem enviou cada pacote`,
        );
      }
      const ultimo = c.pacotes.at(-1)?.manifesto;
      const situacao = c.problemas.length === 0 ? 'íntegra' : 'COM PROBLEMA';
      linhas.push(
        `  ${t(repo.name)}/${chain}: ${c.pacotes.length} pacote(s), seq 1-${ultimo?.seqEnd ?? 0}, último envio ${ultimo ? t(ultimo.shippedAt) : '-'} por ${ultimo ? t(ultimo.shippedBy.id) : '-'}; ${situacao}`,
      );
    }
  }
  // Falha fechada: gate que diz ter chave externa sem chave confiável para conferir não passa como conferido.
  if (semChaves > 0)
    problemas.push(
      `${semChaves} gate(s) assinado(s) com chave externa sem chaves confiáveis para conferir: ponha no hub o ${CAMINHO_DAS_CHAVES_DO_HUB} aprovado (protegido por review) ou passe --keys`,
    );
  return { linhas, problemas, avisos, correntes, gatesAssinados };
}

export async function statusDoHub(h: ContextoDoHub): Promise<ResultadoDoComando> {
  const hub = await carregarHub(h.arquivos);
  if (!hub.ok) return erro(...hub.erros);
  const c = await conferirHub(h, hub.hub);
  return { code: c.problemas.length === 0 ? 0 : 1, output: c.linhas, erros: [...c.problemas, ...c.avisos] };
}

export async function verificarHub(h: ContextoDoHub): Promise<ResultadoDoComando> {
  const hub = await carregarHub(h.arquivos);
  if (!hub.ok) return erro(...hub.erros);
  const c = await conferirHub(h, hub.hub);
  if (c.problemas.length > 0)
    return {
      code: 1,
      output: c.linhas,
      erros: ['Hub NÃO confere:', ...c.problemas.map((p) => `  - ${p}`), ...c.avisos],
    };
  const eventos = c.correntes.reduce((s, x) => s + x.pacotes.reduce((n, p) => n + p.eventos.length, 0), 0);
  return {
    code: 0,
    output: [
      ...c.linhas,
      `Hub confere: ${c.correntes.length} corrente(s), ${eventos} evento(s), hashes e continuidade corretos.`,
    ],
    erros: c.avisos,
  };
}

export interface OpcoesDaEvidenciaDoHub {
  readonly from?: string;
  readonly to?: string;
  readonly output?: string;
  readonly dryRun: boolean;
}

export async function evidenciaDoHub(h: ContextoDoHub, o: OpcoesDaEvidenciaDoHub): Promise<ResultadoDoComando> {
  for (const [nome, v] of [
    ['--from', o.from],
    ['--to', o.to],
  ] as const) {
    if (v !== undefined && !PADRAO_DE_DATA.test(v)) return erro(`${nome} usa o formato AAAA-MM-DD (ex.: 2026-12-01)`);
  }
  if (o.from !== undefined && o.to !== undefined && o.from > o.to) return erro('--from é depois de --to');
  const hub = await carregarHub(h.arquivos);
  if (!hub.ok) return erro(...hub.erros);
  const c = await conferirHub(h, hub.hub);
  // Falha fechada: evidência de um hub com pacote adulterado ou buraco não sai.
  if (c.problemas.length > 0) {
    return erro('o hub não confere; a evidência não foi gerada:', ...c.problemas.map((p) => `  - ${p}`));
  }
  const agora = h.relogio.agora().toISOString();
  const { relatorio, arquivos } = montarEvidenciaDaEmpresa({
    hub: hub.hub,
    correntes: c.correntes,
    ...(o.from ? { from: o.from } : {}),
    ...(o.to ? { to: o.to } : {}),
    geradoEm: agora,
    harness: h.harness,
  });
  const pasta = o.output ?? `evidence/${agora.replace(/[:.]/g, '-')}`;
  const resumo = `${relatorio.totals.repositories} repositório(s), ${relatorio.totals.chains} corrente(s), ${relatorio.totals.events} evento(s) no período`;
  if (o.dryRun)
    return { code: 0, output: [`dry-run: nada foi gravado. Geraria em ${t(pasta)}/ (${resumo}).`], erros: [] };
  for (const [nome, conteudo] of arquivos) {
    if (!(await h.arquivos.criarExclusivo(`${pasta}/${nome}`, conteudo))) {
      return erro(`${t(pasta)}/${nome} já existe; escolha outra pasta com --output (nada é sobrescrito).`);
    }
  }
  return {
    code: 0,
    output: [
      `Evidência da empresa gravada em ${t(pasta)}/ (${resumo}).`,
      `Hash do manifesto da empresa (guarde ou assine à parte): sha256:${sha256(arquivos.get(ARQUIVO_DO_MANIFESTO_DA_EMPRESA) ?? '')}`,
      'Para conferir, em qualquer máquina: ez-ai evidence verify <pasta> (offline).',
    ],
    erros: [],
  };
}

/** Situação da corrente local diante do hub: onde o hub parou e se os dois concordam até ali. */
async function compararComOHub(
  ctx: Contexto,
  hubArquivos: SistemaDeArquivos,
  repo: string,
): Promise<
  | { ok: false; erros: string[] }
  | {
      ok: true;
      hub: Hub;
      chain: string;
      eventos: readonly EventoDeAuditoria[];
      ancora?: AncoraDoLog;
      ultimo?: PacoteLido;
      noHub: number;
    }
> {
  const falha = (...erros: string[]) => ({ ok: false as const, erros });
  if (!PADRAO_DO_NOME.test(repo)) return falha('--repo: a-z, 0-9, ".", "_" e "-", até 64');
  const hub = await carregarHub(hubArquivos);
  if (!hub.ok) return falha(...hub.erros);
  if (!hub.hub.repositories.some((r) => r.name === repo)) {
    return falha(
      `o repositório "${t(repo)}" não está cadastrado no hub "${t(hub.hub.name)}".\n${passoAPasso(hubArquivos.raiz, [`ez-ai hub add ${repo}`, 'git add -A && git commit -m "chore(audit): cadastra repositório" && git push'], 'o repositório passa a poder enviar pacotes')}`,
    );
  }
  const log = await lerAuditoria(ctx.arquivos);
  if (!log.ok) {
    return falha(
      `${log.mensagem}\n${passoAPasso(ctx.arquivos.raiz, ['ez-ai audit repair --dry-run', 'ez-ai audit repair'], 'a corrente volta a fechar; depois repita o comando')}`,
    );
  }
  const primeiro = log.eventos[0];
  const chain = log.ancora?.chain ?? (primeiro?.seq === 1 ? idDaCorrente(primeiro.hash) : undefined);
  if (chain === undefined) return falha('o log de auditoria local está vazio: nada para enviar.');
  const u = await ultimoPacote(hubArquivos, repo, chain);
  if (!u.ok) return falha(`o hub tem pacote com problema; rode "ez-ai hub verify" no hub: ${t(u.problema)}`);
  const noHub = u.pacote?.manifesto.seqEnd ?? 0;
  if (u.pacote === undefined) {
    if (log.ancora) return falha('há âncora local, mas o hub não tem nenhum pacote desta corrente (hub errado?).');
  } else {
    const cabeca = log.eventos.at(-1)?.seq ?? log.ancora?.seq ?? 0;
    if (noHub > cabeca) {
      return falha(
        `o hub já tem até o seq ${noHub}, mas o log local só vai até ${cabeca}: o log local foi truncado ou trocado. Nada foi feito; investigue antes de continuar.`,
      );
    }
    const local = log.eventos.find((e) => e.seq === noHub);
    const hashLocal = local?.hash ?? (log.ancora?.seq === noHub ? log.ancora.hash : undefined);
    if (hashLocal === undefined) {
      return falha(
        `a âncora local (seq ${log.ancora?.seq}) passa do que o hub tem (seq ${noHub}): hub errado ou incompleto.`,
      );
    }
    if (hashLocal !== u.pacote.manifesto.lastHash) {
      return falha(
        `o log local diverge do hub no seq ${noHub} (o hash não bate): a corrente local foi reescrita depois do último envio. Nada foi feito; investigue antes de continuar.`,
      );
    }
  }
  return {
    ok: true,
    hub: hub.hub,
    chain,
    eventos: log.eventos,
    ...(log.ancora ? { ancora: log.ancora } : {}),
    ...(u.pacote ? { ultimo: u.pacote } : {}),
    noHub,
  };
}

export interface OpcoesDoHubNoRepositorio {
  readonly repo: string;
  readonly dryRun: boolean;
  /**
   * Arquivamento automático (`"archive": "after-ship"`, ADR-0052): só depois de um envio que o destino confirmou. Quem
   * liga é o `.harness/audit-hub.json`, revisado em PR; por isso vale também quando quem roda é um agente.
   */
  readonly automatico?: boolean;
}

/** O que um `audit ship` gravou: a pasta da corrente no hub (a única que o push automático commita) e a faixa. */
export interface EnvioFeito {
  readonly pastaDaCorrente: string;
  readonly faixa: string;
  readonly resumo: string;
  readonly pacotes: readonly string[];
}

/** `audit ship`: envia ao hub os eventos locais ainda não enviados, com o retrato do lockfile e da policy. */
export async function enviarAoHub(
  ctx: Contexto,
  hubArquivos: SistemaDeArquivos,
  o: OpcoesDoHubNoRepositorio,
): Promise<ResultadoDoComando> {
  return (await enviarAoHubComDetalhes(ctx, hubArquivos, o)).resultado;
}

/** Como `enviarAoHub`, mas diz também o que foi gravado (`enviado` ausente = nada novo, dry-run ou falha). */
export async function enviarAoHubComDetalhes(
  ctx: Contexto,
  hubArquivos: SistemaDeArquivos,
  o: OpcoesDoHubNoRepositorio,
): Promise<{ resultado: ResultadoDoComando; enviado?: EnvioFeito; nadaNovo?: { readonly pastaDaCorrente: string } }> {
  const so = (resultado: ResultadoDoComando) => ({ resultado });
  const r = await compararComOHub(ctx, hubArquivos, o.repo);
  if (!r.ok) return so(erro(...r.erros));
  const novos = r.eventos.filter((e) => e.seq > r.noHub);
  if (novos.length === 0) {
    return {
      resultado: {
        code: 0,
        output: [`Nada novo: o hub já tem a corrente ${r.chain} até o seq ${r.noHub}.`],
        erros: [],
      },
      nadaNovo: { pastaDaCorrente: pastaDaCorrente(o.repo, r.chain) },
    };
  }
  const config = await carregarConfiguracao(ctx.arquivos);
  if (!config.ok) return so(erro(...config.erros));
  // Uma leitura só: o texto enviado é o mesmo que foi validado.
  const lockfile =
    (await lerSeExiste(ctx.arquivos, CAMINHO_DO_LOCKFILE)) ?? serializarLockfile({ lockfileVersion: 0, packages: [] });
  const lock = validarLockfile(lockfile);
  if (!lock.ok) return so(erro(...formatarErros(CAMINHO_DO_LOCKFILE, lock.erros)));
  const { regras, avisos } = await regrasAtivas(ctx.arquivos, lock.valor, config.valor.organizationPolicy);
  const pacotes = lotesDeEventos(novos).map((eventos) =>
    montarPacote({
      repository: o.repo,
      chain: r.chain,
      eventos,
      lockfile,
      regras,
      shippedAt: ctx.relogio.agora().toISOString(),
      shippedBy: { type: ctx.tipoDeAtor, id: novos.at(-1)?.actor.id ?? '' },
      harness: ctx.harness,
    }),
  );
  const faixa = `seq ${novos[0]?.seq}-${novos.at(-1)?.seq}`;
  if (o.dryRun) {
    return so({
      code: 0,
      output: [
        `dry-run: nada foi gravado. Enviaria ${novos.length} evento(s) (${faixa}) em ${pacotes.length} pacote(s): ${pacotes.map((p) => t(p.pasta)).join(', ')}`,
      ],
      erros: avisos,
    });
  }
  for (const p of pacotes) {
    // O manifesto vai por último: pacote sem manifesto (queda no meio) é visto como incompleto pelo verify.
    const ordem = [...p.arquivos.entries()].sort(([a], [b]) =>
      a === ARQUIVO_DO_MANIFESTO_DO_PACOTE ? 1 : b === ARQUIVO_DO_MANIFESTO_DO_PACOTE ? -1 : 0,
    );
    for (const [nome, conteudo] of ordem) {
      if (!(await hubArquivos.criarExclusivo(`${p.pasta}/${nome}`, conteudo))) {
        return so(
          erro(
            `${t(p.pasta)}/${nome} já existe no hub; atualize o clone (git pull) e rode de novo. Nada foi sobrescrito.`,
          ),
        );
      }
    }
  }
  const resumo = `Enviado ao hub: ${novos.length} evento(s) (${faixa}) da corrente ${r.chain} em ${pacotes.length} pacote(s).`;
  const enviado: EnvioFeito = {
    pastaDaCorrente: pastaDaCorrente(o.repo, r.chain),
    faixa,
    resumo,
    pacotes: pacotes.map((p) => p.pasta),
  };
  const resultado: ResultadoDoComando = {
    code: 0,
    output: [
      resumo,
      passoAPasso(
        hubArquivos.raiz,
        [
          'git pull --rebase',
          `git add ${pastaDaCorrente(o.repo, r.chain)}`,
          `git commit -m "chore(audit): ${o.repo} ${faixa}"`,
          'git push',
        ],
        'o pacote fica no hub da empresa; "ez-ai hub verify" confere a corrente inteira',
      ),
    ],
    erros: avisos,
  };
  return { resultado, enviado };
}

const mesDe = (d: Date): string => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;

/** Primeiro e último `seq` de cada mês local (lidos da primeira e da última linha dos arquivos, já conferidos). */
async function faixasPorMes(
  arquivos: SistemaDeArquivos,
  seqsConferidos: ReadonlySet<number>,
): Promise<{ mes: string; primeiro: number; ultimo: number }[]> {
  const faixas: { mes: string; primeiro: number; ultimo: number }[] = [];
  const seqDe = (linha: string): number => {
    let seq = Number.NaN;
    try {
      seq = Number((JSON.parse(linha) as { seq?: unknown }).seq);
    } catch {
      /* conferido abaixo */
    }
    // O arquivo mudou depois da leitura conferida: para, sem arquivar nada.
    if (!seqsConferidos.has(seq)) throw new Error('o log local mudou durante o arquivamento; rode de novo');
    return seq;
  };
  for (const [mes, caminhos] of await mesesDoLog(arquivos)) {
    const seqs: number[] = [];
    for (const c of caminhos) {
      const linhas = (await arquivos.read(c)).split('\n').filter((l) => l !== '');
      for (const l of [linhas[0], linhas.at(-1)]) {
        if (l !== undefined) seqs.push(seqDe(l));
      }
    }
    if (seqs.length > 0) faixas.push({ mes, primeiro: Math.min(...seqs), ultimo: Math.max(...seqs) });
  }
  return faixas;
}

/**
 * `audit archive`: tira da máquina os meses fechados que o hub já guarda com o mesmo hash, deixando a âncora. Para no
 * primeiro mês que ainda não foi enviado ou que tem evento de item de workflow aberto (o estado do item vem do log).
 */
export async function arquivarNoHub(
  ctx: Contexto,
  hubArquivos: SistemaDeArquivos,
  o: OpcoesDoHubNoRepositorio,
): Promise<ResultadoDoComando> {
  // Tira dados da máquina: decisão da pessoa, como o reparo.
  if (ctx.tipoDeAtor === 'agent' && o.automatico !== true) return erro(RECUSA_DE_AGENTE);
  const r = await compararComOHub(ctx, hubArquivos, o.repo);
  if (!r.ok) return erro(...r.erros);
  if (r.ultimo === undefined) {
    return erro(
      `o hub ainda não tem nada desta corrente; rode antes "ez-ai audit ship --hub ${hubArquivos.raiz} --repo ${o.repo}".`,
    );
  }
  // O hub precisa ter a corrente inteira, contínua desde o seq 1, e o mesmo hash em cada evento que vai sair (A1):
  // conferir só o último pacote deixaria apagar eventos de um pacote que sumiu ou foi plantado.
  const noHub = await lerCorrente(hubArquivos, o.repo, r.chain);
  if (noHub.problemas.length > 0) {
    return erro('o hub não confere; nada foi arquivado:', ...noHub.problemas.map((p) => `  - ${t(p)}`));
  }
  const hashNoHub = new Map<number, string>();
  for (const p of noHub.pacotes) for (const e of p.eventos) hashNoHub.set(e.seq, e.hash);
  const wf = await carregarConfiguracaoDoWorkflow(ctx);
  if (!wf.ok) return erro(...wf.erros);
  const abertos = new Set<string>();
  const primeiroSeqDoItem = new Map<string, number>();
  for (const e of r.eventos) {
    const item = e.type === 'step' ? (e.data as { item?: unknown }).item : undefined;
    if (typeof item === 'string' && !primeiroSeqDoItem.has(item)) primeiroSeqDoItem.set(item, e.seq);
  }
  for (const item of primeiroSeqDoItem.keys()) {
    if (estadoDoItem(r.eventos, item, wf.cfg).situacao !== 'concluido') abertos.add(item);
  }
  const travaEmSeq = Math.min(...[...abertos].map((i) => primeiroSeqDoItem.get(i) ?? Number.POSITIVE_INFINITY));
  const atual = mesDe(ctx.relogio.agora());
  let ate: { mes: string; ultimo: number } | undefined;
  let motivo = 'não há mês fechado na máquina';
  const seqsLocais = new Set(r.eventos.map((e) => e.seq));
  for (const f of await faixasPorMes(ctx.arquivos, seqsLocais)) {
    if (f.mes >= atual) {
      motivo = ate ? motivo : `só há o mês corrente (${atual}), que ainda não fechou`;
      break;
    }
    if (f.ultimo > r.noHub) {
      motivo = `o mês ${f.mes} ainda não foi todo enviado ao hub (rode "ez-ai audit ship" e faça push do hub)`;
      break;
    }
    if (f.ultimo >= travaEmSeq) {
      motivo = `o mês ${f.mes} tem etapa de item de workflow ainda aberto (${[...abertos].map(t).join(', ')}); conclua o item antes`;
      break;
    }
    ate = { mes: f.mes, ultimo: f.ultimo };
  }
  if (ate === undefined) return { code: 0, output: [`Nada a arquivar: ${motivo}.`], erros: [] };
  const limite = ate.ultimo;
  const diferente = r.eventos.find((e) => e.seq <= limite && hashNoHub.get(e.seq) !== e.hash);
  if (diferente) {
    return erro(`o hub não tem o seq ${diferente.seq} com o mesmo hash do log local; nada foi arquivado.`);
  }
  const evento = r.eventos.find((e) => e.seq === ate.ultimo);
  if (evento === undefined) return erro('evento do fim do mês não encontrado na corrente local');
  const ancora: AncoraDoLog = {
    anchorVersion: 0,
    chain: r.chain,
    through: ate.mes,
    seq: evento.seq,
    hash: evento.hash,
    hub: { repository: o.repo, package: r.ultimo.pasta },
    at: ctx.relogio.agora().toISOString(),
  };
  const resumo = `meses até ${ate.mes} (até o seq ${evento.seq})`;
  if (o.dryRun)
    return { code: 0, output: [`dry-run: nada foi apagado. Arquivaria ${resumo}; o hub já os guarda.`], erros: [] };
  await arquivarMeses(ctx, { through: ate.mes, ancora });
  return {
    code: 0,
    output: [
      `Arquivado: ${resumo} saíram da máquina; ficou a âncora .harness/audit/anchor.json (seq ${evento.seq}).`,
      `Os eventos continuam no hub em ${t(pastaDaCorrente(o.repo, r.chain))}/.`,
      'Atenção: se o push do hub ainda não foi feito, faça agora (git push na pasta do hub); até lá, o clone local do hub é a única cópia desses meses.',
    ],
    erros: [],
  };
}

/** `hub dashboard`: grava o painel da empresa (HTML único, sem JavaScript) a partir do hub, mesmo que ele não confira. */
export async function painelDoHub(
  h: ContextoDoHub,
  o: { readonly output?: string; readonly dryRun: boolean },
): Promise<ResultadoDoComando> {
  const hub = await carregarHub(h.arquivos);
  if (!hub.ok) return erro(...hub.erros);
  const c = await conferirHub(h, hub.hub);
  const agora = h.relogio.agora().toISOString();
  const { html, resumo } = montarPainel({
    hub: hub.hub,
    correntes: c.correntes,
    problemas: c.problemas,
    avisos: c.avisos,
    geradoEm: agora,
    harness: h.harness,
    gatesAssinados: c.gatesAssinados,
  });
  const destino = o.output ?? `dashboard/painel-${agora.slice(0, 10)}.html`;
  const linha = `${resumo.eventos} evento(s), ${resumo.pessoas} pessoa(s), ${resumo.gates.total} decisão(ões) G1/G3, custo medido ${resumo.custoMicroUsd} micro-US$`;
  if (o.dryRun) return { code: 0, output: [`dry-run: gravaria ${t(destino)} (${linha}).`], erros: [] };
  if (!(await h.arquivos.criarExclusivo(destino, html)))
    return erro(`${t(destino)} já existe; escolha outro nome com --output (nada é sobrescrito).`);
  return {
    code: c.problemas.length === 0 ? 0 : 1,
    output: [`Painel gravado em ${t(destino)} (${linha}). Abra no navegador; não precisa de internet.`],
    erros:
      c.problemas.length === 0
        ? c.avisos
        : ['o hub NÃO confere; o painel mostra os problemas no topo:', ...c.problemas.map((p) => `  - ${p}`)],
  };
}

/** Lê `.harness/audit-hub.json` do repositório de código; `valor` ausente = arquivo não existe (use --hub). */
export async function carregarDestinoDoHub(
  arquivos: SistemaDeArquivos,
): Promise<{ ok: true; valor?: ConfiguracaoDoDestino } | { ok: false; erros: string[] }> {
  const texto = await lerSeExiste(arquivos, CAMINHO_DO_DESTINO_DO_HUB);
  if (texto === undefined) return { ok: true };
  const r = validarDestino(texto);
  return r.ok ? { ok: true, valor: r.valor } : { ok: false, erros: formatarErros(CAMINHO_DO_DESTINO_DO_HUB, r.erros) };
}
