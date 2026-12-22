// Portas do job de servidor (ADR-0028): arquivos da branch base via `git` local e fatos do PR/CI via API do GitHub.
// Só leitura. O token vem do ambiente (nunca de argumento) e só vai para api.github.com ou para a API de um GHES que a
// configuração da BASE declara (ADR-0050); nada é logado.

import { PADRAO_HOST } from '../core/configuracao/hosts.js';
import { textoCanonico } from '../core/configuracao/yaml-virtual.js';
import type { LeitorDaBase, ProvedorDoPr } from '../core/portas/index.js';
import type { CheckRun, DadosDoPr, ProtecaoDaBase, ReviewDoPr } from '../core/servidor/conferir.js';
import { type ExecutorDeGit, executorDoSistema } from './git.js';

const REF = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;
const CAMINHO = /^[A-Za-z0-9._/-]{1,200}$/;
const REPOSITORIO = /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const SHA = /^[0-9a-f]{40}$/;
const TIME = /^@[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}$/;
const API_PUBLICA = 'https://api.github.com';
const PAGINAS = 5;
const PRAZO_EM_MS = 30_000;

/** Lê arquivos da ref base (ex.: `origin/develop`). Ref que não resolve lança: o job falha fechado. */
export function criarLeitorDaBase(ref: string, cwd: string, executar: ExecutorDeGit = executorDoSistema): LeitorDaBase {
  if (!REF.test(ref) || ref.includes('..')) throw new Error(`ref base "${ref}" recusada.`);
  let resolvido: Promise<string> | undefined;
  const commit = (): Promise<string> => {
    resolvido ??= executar(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], cwd).then((s) => {
      const sha = s.trim();
      if (!SHA.test(sha)) throw new Error(`a base "${ref}" não resolveu para um commit.`);
      return sha;
    });
    return resolvido;
  };
  const cru: LeitorDaBase = {
    async read(caminho) {
      if (!CAMINHO.test(caminho) || caminho.includes('..')) throw new Error(`caminho "${caminho}" recusado.`);
      const sha = await commit();
      const lista = await executar(['ls-tree', '--name-only', sha, '--', caminho], cwd);
      if (lista.trim() === '') return undefined;
      return executar(['show', `${sha}:${caminho}`], cwd);
    },
  };
  // ADR-0058: a base também pode guardar a configuração em YAML; o núcleo continua pedindo os nomes canônicos.
  return { read: (caminho) => textoCanonico(caminho, (c) => cru.read(c)) };
}

export type Buscar = (
  url: string,
  init: { headers: Record<string, string>; signal?: AbortSignal; redirect?: 'error' },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface OpcoesDoProvedor {
  readonly repository: string;
  /** Número do PR; sem ele, procura o PR do commit `sha`. */
  readonly pr?: number;
  readonly sha?: string;
  readonly token: string;
  readonly buscar?: Buscar;
  /** API de um GitHub Enterprise Server (`https://<host>/api/v3`); ausente = api.github.com. */
  readonly api?: string;
}

/** `https://<host>/api/v3` de um GHES; o host já foi conferido contra a configuração da base. */
export const API_DO_GHES = new RegExp(`^https://(${PADRAO_HOST})/api/v3$`);

const obj = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
const texto = (v: unknown): string => (typeof v === 'string' ? v : '');

export function criarProvedorDoPr(o: OpcoesDoProvedor): ProvedorDoPr {
  if (!REPOSITORIO.test(o.repository)) throw new Error(`repositório "${o.repository}" recusado.`);
  if (o.token === '') throw new Error('falta o token do GitHub (GITHUB_TOKEN) para o job de servidor.');
  if (o.api !== undefined && !API_DO_GHES.test(o.api)) throw new Error(`API "${o.api}" recusada.`);
  const API = o.api ?? API_PUBLICA;
  const buscar: Buscar = o.buscar ?? ((url, init) => fetch(url, init));
  const cabecalhos = {
    Authorization: `Bearer ${o.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const pegar = async (caminho: string): Promise<unknown> => {
    // Prazo e sem redirecionamento (B1): o job não fica pendurado nem segue a API para outro host com o token.
    const r = await buscar(`${API}${caminho}`, {
      headers: cabecalhos,
      signal: AbortSignal.timeout(PRAZO_EM_MS),
      redirect: 'error',
    });
    if (!r.ok) throw new Error(`a API do GitHub respondeu ${r.status} em ${caminho.split('?')[0]}.`);
    return r.json();
  };
  const paginas = async (caminho: string, chave?: string): Promise<unknown[]> => {
    const todos: unknown[] = [];
    for (let p = 1; p <= PAGINAS; p++) {
      const corpo = await pegar(`${caminho}${caminho.includes('?') ? '&' : '?'}per_page=100&page=${p}`);
      const lista = chave ? obj(corpo)[chave] : corpo;
      if (!Array.isArray(lista)) throw new Error(`resposta inesperada da API em ${caminho.split('?')[0]}.`);
      todos.push(...lista);
      if (lista.length < 100) return todos;
    }
    throw new Error(`mais de ${PAGINAS * 100} itens em ${caminho.split('?')[0]}; o job recusa (falha fechada).`);
  };
  /** Regras ativas da branch base (rulesets). Falha de leitura vira `undefined`: o núcleo falha fechado. */
  const lerProtecao = async (ref: string): Promise<ProtecaoDaBase | undefined> => {
    if (!REF.test(ref) || ref.includes('..')) return undefined;
    let regras: unknown[];
    try {
      regras = await paginas(`/repos/${o.repository}/rules/branches/${encodeURIComponent(ref)}`);
    } catch {
      return undefined;
    }
    const pedidos = regras
      .map(obj)
      .filter((r) => r.type === 'pull_request')
      .map((r) => obj(r.parameters));
    const comUltimoPush = pedidos.filter(
      (p) =>
        p.require_last_push_approval === true &&
        typeof p.required_approving_review_count === 'number' &&
        p.required_approving_review_count >= 1,
    );
    return {
      ultimoPushPrecisaDeAprovacao: comUltimoPush.length > 0,
      aprovacoesExigidas: Math.max(0, ...comUltimoPush.map((p) => p.required_approving_review_count as number)),
      descartaAprovacoesAntigas: pedidos.some((p) => p.dismiss_stale_reviews_on_push === true),
      exigeCodeOwners: comUltimoPush.some((p) => p.require_code_owner_review === true),
    };
  };
  return {
    async data(times = []): Promise<DadosDoPr | undefined> {
      let numero = o.pr;
      if (numero === undefined) {
        if (!o.sha || !SHA.test(o.sha)) return undefined;
        const lista = await pegar(`/repos/${o.repository}/commits/${o.sha}/pulls`);
        // Só o PR cujo commit de merge é este push; PR aberto que apenas contém o commit não vale.
        const achado = (Array.isArray(lista) ? lista : [])
          .map(obj)
          .find((p) => p.merge_commit_sha === o.sha && p.merged_at);
        if (!achado || typeof achado.number !== 'number') return undefined;
        numero = achado.number;
      }
      const base = `/repos/${o.repository}/pulls/${numero}`;
      const pr = obj(await pegar(base));
      const head = obj(pr.head);
      const shaDaHead = texto(head.sha);
      if (!SHA.test(shaDaHead)) throw new Error('a API não devolveu o SHA da head do PR.');
      // Os arquivos conferidos são os do commit do job; se a head andou depois, o resultado não vale.
      if (o.pr !== undefined && o.sha !== undefined && o.sha !== shaDaHead) {
        throw new Error('a head do PR mudou depois do checkout; rode o job de novo.');
      }
      const reviews: ReviewDoPr[] = (await paginas(`${base}/reviews`)).map((r) => {
        const x = obj(r);
        return {
          login: texto(obj(x.user).login),
          estado: texto(x.state),
          commit: texto(x.commit_id),
          tipoDeConta: texto(obj(x.user).type),
        };
      });
      // A API lista no máximo 250 commits do PR; com 250 ou mais o último é incerto, então falha fechada.
      const commits = await paginas(`${base}/commits`);
      if (commits.length >= 250) throw new Error('PR com 250 commits ou mais; o job não sabe quem fez o último push.');
      // Autor e committer de TODOS os commits ficam fora dos aprovadores (ADR-0048). Isso não basta, porque o login sai
      // do e-mail do Git, que se forja: a garantia real é a regra do ruleset lida em `protecaoDaBase`.
      const ultimosPushes = [
        ...new Set(
          commits.flatMap((c) => [texto(obj(obj(c).author).login), texto(obj(obj(c).committer).login)]).filter(Boolean),
        ),
      ];
      const commitsNaoVerificados = commits.filter(
        (c) => obj(obj(obj(c).commit).verification).verified !== true,
      ).length;
      const protecaoDaBase = await lerProtecao(texto(obj(pr.base).ref));
      const equipes: Record<string, string[]> = {};
      for (const t of times) {
        if (!TIME.test(t)) continue;
        const [org, slug] = t.slice(1).split('/');
        try {
          const membros = await paginas(`/orgs/${org}/teams/${slug}/members`);
          equipes[t] = membros.map((m) => texto(obj(m).login));
        } catch {
          // Token sem escopo de time: o time fica não resolvido e o job avisa.
        }
      }
      return {
        shaDaHead,
        autor: texto(obj(pr.user).login),
        ultimosPushes,
        commitsNaoVerificados,
        ...(protecaoDaBase ? { protecaoDaBase } : {}),
        reviews,
        equipes,
      };
    },
    async checkRuns(sha): Promise<readonly CheckRun[]> {
      if (!SHA.test(sha)) throw new Error('SHA da head inválido.');
      const lista = await paginas(`/repos/${o.repository}/commits/${sha}/check-runs`, 'check_runs');
      return lista.flatMap((c) => {
        const x = obj(c);
        // Só o GitHub Actions vale: outro app poderia publicar um check com o mesmo nome.
        if (texto(obj(x.app).slug) !== 'github-actions' || texto(x.head_sha) !== sha) return [];
        return [
          {
            name: texto(x.name),
            conclusao: typeof x.conclusion === 'string' ? x.conclusion : null,
            sha: texto(x.head_sha),
          },
        ];
      });
    },
  };
}
