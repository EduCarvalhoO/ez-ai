// Camada de compatibilidade YAML (ADR-0058): o nÃºcleo continua pedindo os nomes canÃ´nicos de sempre
// (`.harness/config.json`, `policy.json`, `lock.json`...) e recebe o JSON equivalente; em disco o cliente tem sÃ³
// `ezproof.yaml`, `ezproof.policy.yaml` e `ezproof.lock.json`. Projeto que ainda tem os JSON antigos segue funcionando
// (o YAML, quando existe e traz a seÃ§Ã£o, vence; senÃ£o vale o arquivo antigo).
import { Document, parseDocument } from 'yaml';
import type { SistemaDeArquivos } from '../portas/index.js';
import { ErroDeYaml, lerYaml } from './yaml.js';

export const ARQUIVO_PRINCIPAL = '.harness/ezproof.yaml';
export const ARQUIVO_DE_POLICY = '.harness/ezproof.policy.yaml';
export const ARQUIVO_DO_LOCK = '.harness/ezproof.lock.json';
export const LOCK_ANTIGO = '.harness/lock.json';

interface Mapa {
  readonly arquivo: string;
  /** `undefined` = o arquivo canÃ´nico Ã© o prÃ³prio documento (menos as seÃ§Ãµes). */
  readonly secao?: string;
}

export const MAPA_DOS_ARQUIVOS: Readonly<Record<string, Mapa>> = {
  '.harness/config.json': { arquivo: ARQUIVO_PRINCIPAL },
  '.harness/workflow.json': { arquivo: ARQUIVO_PRINCIPAL, secao: 'workflow' },
  '.harness/knowledge.json': { arquivo: ARQUIVO_PRINCIPAL, secao: 'knowledge' },
  '.harness/project-profile.json': { arquivo: ARQUIVO_PRINCIPAL, secao: 'profile' },
  '.harness/audit-hub.json': { arquivo: ARQUIVO_PRINCIPAL, secao: 'hub' },
  '.harness/policy.json': { arquivo: ARQUIVO_DE_POLICY, secao: 'policy' },
  '.harness/mcp-policy.json': { arquivo: ARQUIVO_DE_POLICY, secao: 'mcp' },
  '.harness/roles.json': { arquivo: ARQUIVO_DE_POLICY, secao: 'roles' },
  '.harness/approver-keys.json': { arquivo: ARQUIVO_DE_POLICY, secao: 'approvers' },
};

const SECOES_DO_PRINCIPAL = new Set(
  Object.values(MAPA_DOS_ARQUIVOS)
    .filter((m) => m.arquivo === ARQUIVO_PRINCIPAL && m.secao !== undefined)
    .map((m) => m.secao as string),
);

const SECOES_DA_POLICY = new Set(
  Object.values(MAPA_DOS_ARQUIVOS)
    .filter((m) => m.arquivo === ARQUIVO_DE_POLICY)
    .map((m) => m.secao as string),
);

const CABECALHO: Readonly<Record<string, string>> = {
  [ARQUIVO_PRINCIPAL]:
    '# ezproof: configuraÃ§Ã£o do projeto (pacotes, origens permitidas, ambientes). Guia: docs/guias/configuracao-em-yaml-e-pacotes-fora-do-git.md\n',
  [ARQUIVO_DE_POLICY]:
    '# ezproof: governanÃ§a do projeto (policy, MCP, papÃ©is, aprovadores). MudanÃ§as aqui pedem review do dono da governanÃ§a.\n',
};

function codigoDe(erro: unknown): string | undefined {
  return typeof erro === 'object' && erro !== null && 'code' in erro ? String(erro.code) : undefined;
}

async function lerOuNada(base: SistemaDeArquivos, caminho: string): Promise<string | undefined> {
  try {
    return await base.read(caminho);
  } catch (erro: unknown) {
    if (codigoDe(erro) === 'ENOENT' || codigoDe(erro) === 'ENOTDIR') return undefined;
    throw erro;
  }
}

/** Valor que o nome canÃ´nico teria, a partir do texto YAML; `undefined` = a seÃ§Ã£o nÃ£o estÃ¡ lÃ¡. */
export function valorDoYaml(canonico: string, textoYaml: string): unknown {
  const m = MAPA_DOS_ARQUIVOS[canonico];
  if (!m) return undefined;
  const obj = lerYaml(textoYaml, m.arquivo);
  if (m.arquivo === ARQUIVO_DE_POLICY) {
    // Chave de topo desconhecida (`polices:`) deixaria a governanÃ§a desligada sem ninguÃ©m ver.
    const desconhecida = Object.keys(obj).find((k) => !SECOES_DA_POLICY.has(k));
    if (desconhecida !== undefined) {
      throw new ErroDeYaml(
        `${m.arquivo}: chave "${desconhecida}" desconhecida; use ${[...SECOES_DA_POLICY].join(', ')}`,
      );
    }
  }
  if (m.secao !== undefined) return obj[m.secao];
  const principal = Object.fromEntries(Object.entries(obj).filter(([k]) => !SECOES_DO_PRINCIPAL.has(k)));
  // YAML sÃ³ com seÃ§Ãµes (ex.: criado por `profile` num projeto antigo) nÃ£o esconde o config.json antigo.
  return Object.keys(principal).length === 0 ? undefined : principal;
}

/**
 * Texto canÃ´nico (JSON) de um arquivo, dado o que existe em disco. Serve a quem lÃª de outro lugar que a porta (a base
 * do PR no job de servidor). `lerCru` devolve o texto de um caminho ou `undefined`.
 */
export async function textoCanonico(
  canonico: string,
  lerCru: (caminho: string) => Promise<string | undefined>,
): Promise<string | undefined> {
  const m = MAPA_DOS_ARQUIVOS[canonico];
  if (m) {
    const y = await lerCru(m.arquivo);
    if (y !== undefined) {
      const v = valorDoYaml(canonico, y);
      if (v !== undefined) return `${JSON.stringify(v, null, 2)}\n`;
    }
  }
  if (canonico === LOCK_ANTIGO) return (await lerCru(ARQUIVO_DO_LOCK)) ?? (await lerCru(LOCK_ANTIGO));
  return lerCru(canonico);
}

function gravarNoDocumento(texto: string | undefined, arquivo: string, canonico: string, valor: unknown): string {
  const doc = texto === undefined ? new Document({}) : parseDocument(texto, { schema: 'core', version: '1.2' });
  if (doc.errors.length > 0) throw new ErroDeYaml(`${arquivo}: YAML invÃ¡lido; corrija Ã  mÃ£o antes de continuar`);
  const m = MAPA_DOS_ARQUIVOS[canonico] as Mapa;
  const trocar = (chave: string, v: unknown): void => {
    const velho = doc.has(chave) ? (doc.toJS() as Record<string, unknown>)[chave] : undefined;
    if (JSON.stringify(velho) !== JSON.stringify(v)) doc.set(chave, doc.createNode(v));
  };
  if (m.secao !== undefined) {
    trocar(m.secao, valor);
  } else if (m.arquivo === ARQUIVO_PRINCIPAL) {
    const novo = valor as Record<string, unknown>;
    const velho = (doc.toJS() ?? {}) as Record<string, unknown>;
    for (const k of Object.keys(velho)) if (!SECOES_DO_PRINCIPAL.has(k) && !(k in novo)) doc.delete(k);
    for (const [k, v] of Object.entries(novo)) trocar(k, v);
  }
  const corpo = doc.toString({ lineWidth: 0 });
  return texto === undefined ? `${CABECALHO[arquivo] ?? ''}${corpo}` : corpo;
}

/** Envolve a porta de arquivos: os nomes canÃ´nicos passam a ser servidos do YAML quando ele existe. */
export function comArquivosYaml(base: SistemaDeArquivos): SistemaDeArquivos {
  async function ler(caminho: string): Promise<string> {
    if (caminho === LOCK_ANTIGO) {
      const novo = await lerOuNada(base, ARQUIVO_DO_LOCK);
      return novo ?? base.read(LOCK_ANTIGO);
    }
    const m = MAPA_DOS_ARQUIVOS[caminho];
    if (m) {
      const y = await lerOuNada(base, m.arquivo);
      if (y !== undefined) {
        const v = valorDoYaml(caminho, y);
        if (v !== undefined) return `${JSON.stringify(v, null, 2)}\n`;
      }
    }
    return base.read(caminho);
  }
  return {
    get raiz() {
      return base.raiz;
    },
    read: ler,
    async existe(caminho) {
      if (caminho !== LOCK_ANTIGO && !MAPA_DOS_ARQUIVOS[caminho]) return base.existe(caminho);
      try {
        await ler(caminho);
        return true;
      } catch (erro: unknown) {
        if (codigoDe(erro) === 'ENOENT' || codigoDe(erro) === 'ENOTDIR') return false;
        throw erro;
      }
    },
    async gravar(caminho, conteudo) {
      if (caminho === LOCK_ANTIGO) {
        const antigo = await lerOuNada(base, LOCK_ANTIGO);
        const novo = await lerOuNada(base, ARQUIVO_DO_LOCK);
        return base.gravar(antigo !== undefined && novo === undefined ? LOCK_ANTIGO : ARQUIVO_DO_LOCK, conteudo);
      }
      const m = MAPA_DOS_ARQUIVOS[caminho];
      if (!m) return base.gravar(caminho, conteudo);
      const y = await lerOuNada(base, m.arquivo);
      const antigo = await lerOuNada(base, caminho);
      if (y === undefined && antigo !== undefined) return base.gravar(caminho, conteudo);
      // Projeto no layout antigo (tem config.json em JSON, sem YAML): seÃ§Ã£o nova tambÃ©m vai para o JSON antigo.
      if (y === undefined && (await lerOuNada(base, '.harness/config.json')) !== undefined) {
        return base.gravar(caminho, conteudo);
      }
      let valor: unknown;
      try {
        valor = JSON.parse(conteudo);
      } catch {
        throw new Error(`${caminho}: conteÃºdo nÃ£o Ã© JSON vÃ¡lido`);
      }
      return base.gravar(m.arquivo, gravarNoDocumento(y, m.arquivo, caminho, valor));
    },
    async remover(caminho) {
      const m = MAPA_DOS_ARQUIVOS[caminho];
      if (caminho === LOCK_ANTIGO) {
        await base.remover(ARQUIVO_DO_LOCK);
      } else if (m?.secao !== undefined) {
        const y = await lerOuNada(base, m.arquivo);
        if (y !== undefined) {
          const doc = parseDocument(y, { schema: 'core', version: '1.2' });
          if (doc.errors.length === 0 && doc.has(m.secao)) {
            doc.delete(m.secao);
            await base.gravar(m.arquivo, doc.toString({ lineWidth: 0 }));
          }
        }
      }
      await base.remover(caminho);
    },
    async migrarParaYaml(caminho, dryRun) {
      const m = MAPA_DOS_ARQUIVOS[caminho];
      if (caminho === LOCK_ANTIGO) {
        const antigo = await lerOuNada(base, LOCK_ANTIGO);
        if (antigo === undefined) return 'ausente';
        const novo = await lerOuNada(base, ARQUIVO_DO_LOCK);
        if (novo !== undefined && novo !== antigo) return 'conflito';
        if (!dryRun) {
          if (novo === undefined) await base.gravar(ARQUIVO_DO_LOCK, antigo);
          await base.remover(LOCK_ANTIGO);
        }
        return 'migrado';
      }
      if (!m) return 'ausente';
      const antigo = await lerOuNada(base, caminho);
      if (antigo === undefined) return 'ausente';
      const valor: unknown = JSON.parse(antigo);
      const y = await lerOuNada(base, m.arquivo);
      const jaTem = y === undefined ? undefined : valorDoYaml(caminho, y);
      if (jaTem !== undefined && JSON.stringify(jaTem) !== JSON.stringify(valor)) return 'conflito';
      if (!dryRun) {
        if (jaTem === undefined) await base.gravar(m.arquivo, gravarNoDocumento(y, m.arquivo, caminho, valor));
        await base.remover(caminho);
      }
      return 'migrado';
    },
    acrescentar: (c, t) => base.acrescentar(c, t),
    criarExclusivo: (c, t) => base.criarExclusivo(c, t),
    copiar: (de, para) => base.copiar(de, para),
    trocarPasta: (a, b) => base.trocarPasta(a, b),
    removerPasta: (c) => base.removerPasta(c),
    listar: (p, o) => base.listar(p, o),
  };
}
