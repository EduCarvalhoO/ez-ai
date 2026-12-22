// Arranque do projeto sem pacotes no Git (ADR-0058): o bloco do `.gitignore` com o que é baixado/gerado e o hook que
// confere os pacotes antes de a IA trabalhar. Só vale no layout novo (`.harness/ezproof.yaml`); projeto com o JSON
// antigo fica como está até o `ezproof migrate`.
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

export const INICIO_DO_BLOCO = '# >>> ezproof (gerenciado pelo ezproof; não edite à mão) >>>';
export const FIM_DO_BLOCO = '# <<< ezproof <<<';
const SETTINGS_DO_CLAUDE = '.claude/settings.json';

/** Escapa o que o `.gitignore` trata como padrão; caminho com caractere de controle fica de fora. */
function linhaDoGitignore(caminho: string): string | undefined {
  if ([...caminho].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return undefined;
  return `/${caminho.replace(/[\\*?[\]!# ]/gu, (c) => `\\${c}`)}`;
}

/** Caminhos que o ezproof baixa ou gera e que não devem ir para o Git do cliente. */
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

/** Texto novo do `.gitignore`: troca o bloco gerenciado ou o acrescenta ao fim. Marcas fora de par: lança, nada é apagado. */
export function comBlocoDoGitignore(atual: string | undefined, caminhos: readonly string[]): string {
  const linhas = [...new Set(caminhos.map((c) => (c.endsWith('/') ? `/${c}` : (linhaDoGitignore(c) ?? ''))))]
    .filter((l) => l !== '')
    .sort();
  const bloco = [INICIO_DO_BLOCO, ...linhas, FIM_DO_BLOCO].join('\n');
  const texto = atual ?? '';
  const i = texto.indexOf(INICIO_DO_BLOCO);
  const f = texto.indexOf(FIM_DO_BLOCO);
  const marcas = texto.split(INICIO_DO_BLOCO).length - 1 + (texto.split(FIM_DO_BLOCO).length - 1);
  if ((i >= 0 || f >= 0) && !(i >= 0 && f > i && marcas === 2)) {
    throw new Error(
      '.gitignore: as marcas do bloco do ezproof estão fora de par; arrume à mão (ou apague o bloco) e rode de novo',
    );
  }
  if (i >= 0) return `${texto.slice(0, i)}${bloco}${texto.slice(f + FIM_DO_BLOCO.length)}`;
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

const MARCA_DO_LAUNCHER = 'ezproof-arranque';

/**
 * Lançador do hook, em JavaScript puro (sem shell e sem depender do PATH do ambiente): acha o ezproof no projeto
 * (devDependency) ou numa entrada ABSOLUTA do PATH (global), como o hook de sessão do workflow-feature, e roda
 * `ezproof hook ensure --project <pasta do projeto>`. Sem ezproof: no pedido sai com 2 (barra); na sessão sai com 0.
 */
function lancador(sessao: boolean): string {
  return [
    `/*${MARCA_DO_LAUNCHER}*/`,
    "const{spawnSync}=require('node:child_process'),{existsSync}=require('node:fs'),{delimiter,isAbsolute,join}=require('node:path');",
    `const s=${sessao},r=process.env.CLAUDE_PROJECT_DIR||process.cwd(),rel=join('node_modules','ezproof','dist','cli','index.js'),c=[join(r,rel)];`,
    "for(const p of(process.env.PATH||'').split(delimiter).filter(p=>p&&isAbsolute(p)))c.push(join(p,rel),join(p,'..','lib',rel));",
    'const f=c.find(x=>existsSync(x));',
    "if(!f){console.error('ezproof: nao encontrado. Instale com npm install --save-dev ezproof (ou npm install -g ezproof) e rode ezproof install.');process.exit(s?0:2)}",
    "const x=spawnSync(process.execPath,[f,'hook','ensure',...(s?['--session']:[]),'--project',r],{stdio:'inherit',timeout:110000,windowsHide:true});",
    'process.exit(x.status===0?0:(s?0:2))',
  ].join('');
}

const HOOKS_DO_ARRANQUE: readonly { evento: string; sessao: boolean }[] = [
  // O pedido só segue se os pacotes estão baixados; sem rede ou sem acesso, bloqueia com o passo a passo.
  { evento: 'UserPromptSubmit', sessao: false },
  // Ao abrir a sessão tenta baixar; nunca impede a sessão de abrir.
  { evento: 'SessionStart', sessao: true },
];

function manipuladorDoArranque(sessao: boolean): Manipulador {
  return {
    type: 'command',
    command: 'node',
    args: ['-e', lancador(sessao)],
    timeout: 120,
    ...(sessao ? {} : { onFailure: 'block' }),
  };
}

function ehNosso(h: Manipulador): boolean {
  return (
    h.command === 'node' &&
    Array.isArray(h.args) &&
    h.args.some((a) => typeof a === 'string' && a.includes(MARCA_DO_LAUNCHER))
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
  for (const { evento, sessao } of HOOKS_DO_ARRANQUE) {
    const bruto = hooks[evento];
    if (bruto !== undefined && !Array.isArray(bruto))
      return { erro: `${SETTINGS_DO_CLAUDE}: "hooks.${evento}" precisa ser uma lista` };
    const grupos: GrupoDeHooks[] = bruto ?? [];
    if (grupos.some((g) => typeof g !== 'object' || g === null)) {
      return { erro: `${SETTINGS_DO_CLAUDE}: "hooks.${evento}" tem item que não é objeto` };
    }
    const desejado = manipuladorDoArranque(sessao);
    let achou = false;
    for (const g of grupos) {
      if (!Array.isArray(g.hooks)) continue;
      for (const [i, h] of g.hooks.entries()) {
        if (!ehNosso(h)) continue;
        achou = true;
        // Hook nosso enfraquecido (sem o bloqueio, outro comando) é refeito.
        if (JSON.stringify(h) !== JSON.stringify(desejado)) {
          g.hooks[i] = desejado;
          mudou = true;
        }
      }
    }
    hooks[evento] = grupos;
    if (!achou) {
      mudou = true;
      // O do arranque vem primeiro: os hooks dos pacotes (que falham fechado sem a pasta) ficam depois dele.
      hooks[evento] = [{ hooks: [desejado] }, ...grupos];
    }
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
  try {
    const novoGitignore = comBlocoDoGitignore(gitignore, await caminhosForaDoGit(ctx));
    if (novoGitignore !== gitignore) {
      if (opcoes.dryRun !== true) await ctx.arquivos.gravar('.gitignore', novoGitignore);
      saida.push(
        '.gitignore: bloco do ezproof com o que é baixado e não vai para o Git (pacotes e arquivos projetados)',
      );
    }
  } catch (erro: unknown) {
    saida.push(`aviso: ${erro instanceof Error ? erro.message : String(erro)}`);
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
      saida.push(
        `${SETTINGS_DO_CLAUDE}: hook que confere os pacotes antes de cada pedido (lançador que roda ezproof hook ensure)`,
      );
    }
  }
  return saida;
}
