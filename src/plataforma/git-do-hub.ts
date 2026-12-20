// Push automático do hub de auditoria em Git (ADR-0052): depois do `audit ship`, o ez-ai faz commit só da pasta da
// própria corrente e `git push` do clone, usando a credencial Git que a pessoa já tem. Sem shell, sem hook do clone,
// argumentos em array e caminhos depois de `--`. Também tira um pacote incompleto que nunca foi commitado (queda no
// meio do envio), o mesmo passo que o guia mandava fazer à mão com `git clean`.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { realpath, rm, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export interface SaidaDoGit {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Executa `git` no clone do hub; injetável para teste. Nunca lança por código de saída diferente de zero. */
export type ExecutorDoHub = (argumentos: readonly string[], cwd: string) => Promise<SaidaDoGit>;

// Hooks do clone nunca rodam (um hook plantado no clone do hub rodaria com a credencial da pessoa); só https e ssh.
const TRAVAS = [
  '-c',
  'core.hooksPath=/dev/null',
  // fsmonitor no .git/config do clone rodaria um programa a cada status/add/commit (achado da revisão).
  '-c',
  'core.fsmonitor=false',
  '-c',
  'protocol.allow=never',
  '-c',
  'protocol.https.allow=always',
  '-c',
  'protocol.ssh.allow=always',
];

/** Ambiente sem `GIT_*` herdado (mudariam o repositório ou desfariam as travas), sem prompt de senha no terminal. */
export function ambienteDoHub(herdado: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const limpo = Object.fromEntries(Object.entries(herdado).filter(([k]) => !/^GIT_/i.test(k)));
  return { ...limpo, GIT_ALLOW_PROTOCOL: 'https:ssh', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
}

export const executorDoHub: ExecutorDoHub = (argumentos, cwd) =>
  new Promise((resolver) => {
    execFile(
      'git',
      [...TRAVAS, ...argumentos],
      { cwd, timeout: 120_000, maxBuffer: 8 * 1024 * 1024, env: ambienteDoHub(process.env), windowsHide: true },
      (erro, stdout, stderr) => {
        const semGit = erro !== null && (erro as NodeJS.ErrnoException).code === 'ENOENT';
        const codigo = erro === null ? 0 : typeof erro.code === 'number' ? erro.code : 1;
        resolver({
          code: codigo,
          stdout: String(stdout),
          // ENOENT também vem de pasta de trabalho que não existe (o processo nem sobe).
          stderr: semGit
            ? existsSync(cwd)
              ? 'git não encontrado no PATH; instale o Git.'
              : `a pasta ${cwd} não existe`
            : String(stderr),
        });
      },
    );
  });

const SEGMENTO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** `repos/<repo>/<corrente>` (ou um pacote dentro dela): só segmentos simples, nunca `..`, opção ou caminho absoluto. */
function caminhoSeguro(caminho: string, partes: number): boolean {
  const s = caminho.split('/');
  return s.length === partes && s[0] === 'repos' && s.every((x) => SEGMENTO.test(x) && x !== '..' && !x.includes('..'));
}

const curto = (t: string): string => t.trim().split('\n').slice(-3).join(' | ').slice(0, 400);

/** Confere que a pasta é a raiz de um clone Git (e não uma subpasta de outro repositório, como o do código). */
async function exigirRaizDoClone(pasta: string, git: ExecutorDoHub): Promise<string | undefined> {
  const r = await git(['rev-parse', '--show-toplevel'], pasta);
  if (r.code !== 0) return `${pasta} não é um clone Git do hub (${curto(r.stderr)})`;
  const [topo, aqui] = await Promise.all([
    realpath(r.stdout.trim()).catch(() => r.stdout.trim()),
    realpath(pasta).catch(() => pasta),
  ]);
  if (resolve(topo) !== resolve(aqui)) {
    return `${pasta} está dentro de outro repositório Git (${topo}); o hub precisa ser um clone próprio`;
  }
  return undefined;
}

export interface Publicacao {
  /** Push feito e conferido: o commit local é o mesmo do remoto (`HEAD` = `@{u}`). */
  readonly confirmado: boolean;
  readonly linhas: readonly string[];
  readonly erro?: string;
}

/**
 * Commit só de `caminho` (a pasta da corrente) e push. Se o remoto andou (outro dev enviou antes), `pull --rebase` e
 * tenta de novo: cada máquina tem a própria pasta no hub, então o rebase não conflita.
 */
export async function publicarNoHub(
  pasta: string,
  caminho: string,
  mensagem: string,
  git: ExecutorDoHub = executorDoHub,
): Promise<Publicacao> {
  const falha = (erro: string, linhas: string[] = []): Publicacao => ({ confirmado: false, linhas, erro });
  if (!caminhoSeguro(caminho, 3)) return falha(`caminho da corrente inesperado: ${caminho}`);
  if (!/^[\x20-\x7e]{1,200}$/.test(mensagem)) return falha('mensagem de commit inválida');
  const raiz = await exigirRaizDoClone(pasta, git);
  if (raiz) return falha(raiz);
  const linhas: string[] = [];
  const add = await git(['add', '--', caminho], pasta);
  if (add.code !== 0) return falha(`git add falhou: ${curto(add.stderr)}`);
  const diff = await git(['diff', '--cached', '--quiet', '--', caminho], pasta);
  if (diff.code !== 0) {
    // `--` com o caminho: o commit leva só a pasta da corrente, mesmo que haja outras mudanças no clone.
    const commit = await git(['commit', '--no-verify', '-m', mensagem, '--', caminho], pasta);
    if (commit.code !== 0) return falha(`git commit falhou: ${curto(commit.stderr || commit.stdout)}`);
    linhas.push(`commit no hub: ${mensagem}`);
  }
  // Arquivo ignorado (.gitignore, info/exclude, excludesFile global) fica fora do commit sem erro: o push sairia
  // "conferido" sem os eventos. Tudo da pasta da corrente tem de estar rastreado e limpo.
  const sobra = await git(['status', '--porcelain', '--ignored', '--untracked-files=all', '--', caminho], pasta);
  if (sobra.code !== 0 || sobra.stdout.trim() !== '') {
    return falha(
      `há arquivo da corrente fora do commit (ignorado pelo Git ou alterado): ${curto(sobra.stdout || sobra.stderr)}; confira o .gitignore do hub`,
      linhas,
    );
  }
  let ultimoErro = '';
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    const push = await git(['push', '--no-verify'], pasta);
    if (push.code === 0) {
      const [cabeca, remoto] = await Promise.all([
        git(['rev-parse', 'HEAD'], pasta),
        git(['rev-parse', '@{u}'], pasta),
      ]);
      const confirmado = cabeca.code === 0 && remoto.code === 0 && cabeca.stdout.trim() === remoto.stdout.trim();
      linhas.push(confirmado ? 'push do hub feito e conferido no remoto.' : 'push feito, mas não deu para conferir.');
      return { confirmado, linhas };
    }
    ultimoErro = curto(push.stderr);
    if (/no upstream|has no upstream|não tem upstream/i.test(push.stderr)) break;
    const pull = await git(['pull', '--rebase', '--autostash'], pasta);
    if (pull.code !== 0) {
      await git(['rebase', '--abort'], pasta);
      return falha(
        `git pull --rebase falhou: ${curto(pull.stderr)}; o commit ficou no clone, faça o push à mão`,
        linhas,
      );
    }
  }
  return falha(`git push falhou: ${ultimoErro}; o commit ficou no clone e vai de novo no próximo envio`, linhas);
}

/**
 * Pacotes incompletos (sem `manifest.json`) que nunca foram commitados: o `ship` que caiu no meio os deixou, e o
 * próximo recusaria. Só sai o que o Git mostra como não rastreado; pacote commitado nunca é tocado.
 */
export async function limparPacotesIncompletos(
  pasta: string,
  repo: string,
  git: ExecutorDoHub = executorDoHub,
  apagar: (caminho: string) => Promise<void> = (c) => rm(c, { recursive: true, force: true }),
  /** Só sai pacote parado há mais que isso (outro envio pode estar gravando agora). */
  idadeMinimaMs = 5 * 60 * 1000,
): Promise<readonly string[]> {
  if (!SEGMENTO.test(repo)) return [];
  if (await exigirRaizDoClone(pasta, git)) return [];
  const st = await git(['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', `repos/${repo}`], pasta);
  if (st.code !== 0) return [];
  const porPacote = new Map<string, { naoRastreados: number; outros: number; manifesto: boolean }>();
  for (const entrada of st.stdout.split('\0')) {
    if (entrada.length < 4) continue;
    const estado = entrada.slice(0, 2);
    const caminho = entrada.slice(3);
    const partes = caminho.split('/');
    if (partes.length < 5) continue;
    const pacote = partes.slice(0, 4).join('/');
    const p = porPacote.get(pacote) ?? { naoRastreados: 0, outros: 0, manifesto: false };
    if (estado === '??') p.naoRastreados++;
    else p.outros++;
    if (partes.length === 5 && partes[4] === 'manifest.json') p.manifesto = true;
    porPacote.set(pacote, p);
  }
  const tirados: string[] = [];
  for (const [pacote, p] of porPacote) {
    if (p.manifesto || p.outros > 0 || p.naoRastreados === 0 || !caminhoSeguro(pacote, 4)) continue;
    const rastreados = await git(['ls-files', '--', pacote], pasta);
    if (rastreados.code !== 0 || rastreados.stdout.trim() !== '') continue;
    const alvo = resolve(pasta, ...pacote.split('/'));
    if (!alvo.startsWith(`${resolve(pasta, 'repos')}${sep}`)) continue;
    const info = await stat(alvo).catch(() => undefined);
    if (!info?.isDirectory() || Date.now() - info.mtimeMs < idadeMinimaMs) continue;
    await apagar(join(alvo));
    tirados.push(pacote);
  }
  return tirados;
}

const semCaixa = (p: string): string =>
  process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p;

/** Caminho real, comparável: sem symlink e, no Windows e no macOS (sistemas que não diferenciam caixa), em minúsculas. */
async function caminhoReal(p: string): Promise<string> {
  // Caminho que ainda não existe: resolve o ancestral mais próximo que existe e junta o resto (no macOS o tmp é
  // /var -> /private/var e no Windows pode vir com nome curto; sem isso a comparação com a raiz falharia).
  let atual = resolve(p);
  const resto: string[] = [];
  for (;;) {
    try {
      return semCaixa(join(await realpath(atual), ...resto.reverse()));
    } catch {
      const pai = dirname(atual);
      if (pai === atual) return semCaixa(resolve(p));
      resto.push(basename(atual));
      atual = pai;
    }
  }
}

/** `rel` (de `path.relative`) fica dentro da base? Uma pasta chamada `..hub` está dentro; `..` e `../x`, não. */
export function relativoDentro(rel: string): boolean {
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !rel.startsWith('../') && !isAbsolute(rel));
}

async function dentroDe(alvo: string, raiz: string): Promise<boolean> {
  return relativoDentro(relative(await caminhoReal(raiz), await caminhoReal(alvo)));
}

/**
 * Onde o git do hub vai rodar: o caminho real do clone, resolvido uma vez (as chamadas seguintes usam este caminho, sem
 * link no meio que o agente possa trocar). Recusa (`undefined`) se o clone, pelo texto ou pelo caminho real, ou o
 * `.git` dele (gitdir e commondir) ficam dentro do projeto: lá o agente escreveria o `.git/config` e os
 * `.gitattributes` (programas que o git executa no add, commit e push).
 */
export async function cloneForaDoProjeto(
  clone: string,
  raizDoProjeto: string,
  git: ExecutorDoHub = executorDoHub,
): Promise<string | undefined> {
  if (relativoDentro(relative(semCaixa(resolve(raizDoProjeto)), semCaixa(resolve(clone))))) return undefined;
  if (await dentroDe(clone, raizDoProjeto)) return undefined;
  // O projeto dentro do clone (ex.: clone ".." num monorepo): o push levaria o branch de código da pessoa.
  if (await dentroDe(raizDoProjeto, clone)) return undefined;
  const real = await realpath(clone).catch(() => resolve(clone));
  for (const pedido of ['--absolute-git-dir', '--git-common-dir']) {
    const r = await git(['rev-parse', pedido], real);
    if (r.code !== 0) continue;
    const dir = resolve(real, r.stdout.trim());
    if (await dentroDe(dir, raizDoProjeto)) return undefined;
  }
  return real;
}

/** `true` se o clone do hub fica dentro do projeto (veja `cloneForaDoProjeto`). */
export async function cloneDentroDoProjeto(
  clone: string,
  raizDoProjeto: string,
  git: ExecutorDoHub = executorDoHub,
): Promise<boolean> {
  return (await cloneForaDoProjeto(clone, raizDoProjeto, git)) === undefined;
}
