// Arranque do projeto sem pacotes no Git (ADR-0058): o bloco do `.gitignore` com o que é baixado/gerado e o hook que
// confere os pacotes antes de a IA trabalhar. Só vale no layout novo (`.harness/ez-ai.yaml`); projeto com o JSON
// antigo fica como está até o `ez-ai migrate`.
import { ARQUIVO_PRINCIPAL } from '../configuracao/yaml-virtual.js';
import { caminhosProjetados, pacoteInstalado } from './projecao.js';
import {
  carregarConfiguracao,
  carregarLockfile,
  lerPastaLocal,
  lerSeExiste,
  PASTA_DOS_PACOTES,
  pastaDoPacote,
} from './base.js';
import type { Contexto } from './base.js';

export const INICIO_DO_BLOCO = '# >>> ez-ai (gerenciado pelo ez-ai; não edite à mão) >>>';
export const FIM_DO_BLOCO = '# <<< ez-ai <<<';
const SETTINGS_DO_CLAUDE = '.claude/settings.json';

/** Escapa o que o `.gitignore` trata como padrão; caminho com caractere de controle fica de fora. */
function linhaDoGitignore(caminho: string): string | undefined {
  if ([...caminho].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return undefined;
  return `/${caminho.replace(/[\\*?[\]!# ]/gu, (c) => `\\${c}`)}`;
}

/** Caminhos que o ez-ai baixa ou gera e que não devem ir para o Git do cliente. */
export async function caminhosForaDoGit(ctx: Contexto): Promise<string[]> {
  const config = await carregarConfiguracao(ctx.arquivos);
  const lock = await carregarLockfile(ctx.arquivos);
  const saida = new Set<string>([`${PASTA_DOS_PACOTES}/`, '.harness/cache/']);
  if (!config.ok || !lock.ok) return [...saida];
  const adapters = (ctx.adapters ?? []).filter((a) => config.valor.environments.includes(a.environment));
  for (const t of lock.valor.packages) {
    const arquivos = await lerPastaLocal(ctx.arquivos, pastaDoPacote(t.name));
    if (arquivos.size === 0) continue;
    try {
      const pacote = pacoteInstalado(t.name, arquivos);
      if (pacote) for (const c of caminhosProjetados(adapters, pacote)) saida.add(c);
    } catch {
      // pacote instalado ilegível: o `doctor` e o `validate` apontam; aqui só não ignora o que não sabe
    }
  }
  return [...saida];
}

/** Texto novo do `.gitignore`: troca o bloco gerenciado ou o acrescenta ao fim. */
export function comBlocoDoGitignore(atual: string | undefined, caminhos: readonly string[]): string {
  const linhas = [...new Set(caminhos.map((c) => (c.endsWith('/') ? `/${c}` : (linhaDoGitignore(c) ?? ''))))]
    .filter((l) => l !== '')
    .sort();
  const bloco = [INICIO_DO_BLOCO, ...linhas, FIM_DO_BLOCO].join('\n');
  const texto = atual ?? '';
  const i = texto.indexOf(INICIO_DO_BLOCO);
  const f = texto.indexOf(FIM_DO_BLOCO);
  if (i >= 0 && f > i) return `${texto.slice(0, i)}${bloco}${texto.slice(f + FIM_DO_BLOCO.length)}`;
  const separador = texto === '' || texto.endsWith('\n\n') ? '' : texto.endsWith('\n') ? '\n' : '\n\n';
  return `${texto}${separador}${bloco}\n`;
}

interface Manipulador {
  readonly type?: unknown;
  readonly command?: unknown;
  readonly args?: unknown;
  readonly timeout?: unknown;
  readonly onFailure?: unknown;
}
interface GrupoDeHooks {
  readonly hooks?: Manipulador[];
}

const HOOKS_DO_ARRANQUE: readonly { evento: string; args: readonly string[]; bloqueia: boolean }[] = [
  // O pedido só segue se os pacotes estão baixados; sem rede ou sem acesso, bloqueia com o passo a passo.
  { evento: 'UserPromptSubmit', args: ['hook', 'ensure'], bloqueia: true },
  // Ao abrir a sessão tenta baixar; nunca impede a sessão de abrir.
  { evento: 'SessionStart', args: ['hook', 'ensure', '--session'], bloqueia: false },
];

function ehNosso(h: Manipulador, args: readonly string[]): boolean {
  return (
    h.command === 'ez-ai' &&
    Array.isArray(h.args) &&
    h.args.length === args.length &&
    h.args.every((a, i) => a === args[i])
  );
}

/** Mescla o hook de arranque num `.claude/settings.json`; devolve o texto novo ou o motivo de não mexer. */
export function comHookDeArranque(atual: string | undefined): { texto: string; mudou: boolean } | { erro: string } {
  let obj: Record<string, unknown> = {};
  if (atual !== undefined && atual.trim() !== '') {
    try {
      const v: unknown = JSON.parse(atual);
      if (typeof v !== 'object' || v === null || Array.isArray(v))
        return { erro: `${SETTINGS_DO_CLAUDE} não é um objeto JSON` };
      obj = v as Record<string, unknown>;
    } catch {
      return { erro: `${SETTINGS_DO_CLAUDE} não é JSON válido; corrija à mão e rode de novo` };
    }
  }
  const hooks = (
    typeof obj.hooks === 'object' && obj.hooks !== null && !Array.isArray(obj.hooks) ? obj.hooks : {}
  ) as Record<string, GrupoDeHooks[]>;
  let mudou = false;
  for (const { evento, args, bloqueia } of HOOKS_DO_ARRANQUE) {
    const grupos = Array.isArray(hooks[evento]) ? hooks[evento] : [];
    if (grupos.some((g) => Array.isArray(g.hooks) && g.hooks.some((h) => ehNosso(h, args)))) {
      hooks[evento] = grupos;
      continue;
    }
    mudou = true;
    // O do arranque vem primeiro: os hooks dos pacotes (que falham fechado sem a pasta) ficam depois dele.
    hooks[evento] = [
      {
        hooks: [
          {
            type: 'command',
            command: 'ez-ai',
            args: [...args],
            timeout: 120,
            ...(bloqueia ? { onFailure: 'block' } : {}),
          },
        ],
      },
      ...grupos,
    ];
  }
  if (!mudou) return { texto: atual ?? '', mudou: false };
  return { texto: `${JSON.stringify({ ...obj, hooks }, null, 2)}\n`, mudou: true };
}

/**
 * Mantém o bloco do `.gitignore` e o hook de arranque em dia. Não faz nada fora do layout novo. Devolve as linhas de
 * saída (o que mudou ou o aviso).
 */
export async function manterArranque(ctx: Contexto, opcoes: { readonly dryRun?: boolean } = {}): Promise<string[]> {
  if (!(await ctx.arquivos.existe(ARQUIVO_PRINCIPAL))) return [];
  const saida: string[] = [];
  const gitignore = await lerSeExiste(ctx.arquivos, '.gitignore');
  const novoGitignore = comBlocoDoGitignore(gitignore, await caminhosForaDoGit(ctx));
  if (novoGitignore !== gitignore) {
    if (opcoes.dryRun !== true) await ctx.arquivos.gravar('.gitignore', novoGitignore);
    saida.push('.gitignore: bloco do ez-ai com o que é baixado e não vai para o Git (pacotes e arquivos projetados)');
  }
  const config = await carregarConfiguracao(ctx.arquivos);
  if (
    config.ok &&
    config.valor.environments.includes('claude-code') &&
    (ctx.adapters ?? []).some((a) => a.environment === 'claude-code')
  ) {
    const r = comHookDeArranque(await lerSeExiste(ctx.arquivos, SETTINGS_DO_CLAUDE));
    if ('erro' in r) saida.push(`aviso: ${r.erro}`);
    else if (r.mudou) {
      if (opcoes.dryRun !== true) await ctx.arquivos.gravar(SETTINGS_DO_CLAUDE, r.texto);
      saida.push(`${SETTINGS_DO_CLAUDE}: hook que confere os pacotes antes de cada pedido (ez-ai hook ensure)`);
    }
  }
  return saida;
}
