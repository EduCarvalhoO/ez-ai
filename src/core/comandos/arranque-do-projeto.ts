// Arranque do projeto sem pacotes no Git (ADR-0058): o bloco do `.gitignore` com o que é baixado/gerado e o hook que
// confere os pacotes antes de a IA trabalhar. Só vale no layout novo (`.harness/ezproof.yaml`); projeto com o JSON
// antigo fica como está até o `ezproof migrate`.
import { ARQUIVO_PRINCIPAL } from '../configuracao/yaml-virtual.js';
import {
  FERRAMENTA_DE_VINCULO_DO_AZURE_DEVOPS,
  FERRAMENTAS_DA_GUARDA,
  permissoesParaNegar,
  regrasSoDoHook,
} from '../policy/guarda-de-ferramentas.js';
import { manterGuardaDeOutrasIAs } from './arranque-de-outras-ias.js';
import { lerPolicyDeFerramentas } from './guarda.js';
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

/**
 * Pastas e arquivos que o ezproof gera na máquina de cada pessoa (cache, relatórios, consumo, datasets, propostas do
 * `learn`, estado derivado do log e o último catálogo visto) e que não vão para o Git. O que fica no Git é a
 * configuração (`ezproof.yaml`, política, lockfile, papéis, chaves de aprovação etc.) e `.harness/local/`.
 */
export const GERADOS_FORA_DO_GIT = [
  '.harness/cache/',
  '.harness/evidence/',
  '.harness/usage/',
  '.harness/evals/',
  '.harness/learn/',
  '.harness/state/',
  '.harness/catalog-seen.json',
] as const;

/** Escapa o que o `.gitignore` trata como padrão; caminho com caractere de controle fica de fora. */
function linhaDoGitignore(caminho: string): string | undefined {
  if ([...caminho].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return undefined;
  return `/${caminho.replace(/[\\*?[\]!# ]/gu, (c) => `\\${c}`)}`;
}

/** Caminhos que o ezproof baixa ou gera e que não devem ir para o Git do cliente. */
export async function caminhosForaDoGit(ctx: Contexto): Promise<string[]> {
  const config = await carregarConfiguracao(ctx.arquivos);
  const lock = await carregarLockfile(ctx.arquivos);
  const saida = new Set<string>([`${PASTA_DOS_PACOTES}/`, ...GERADOS_FORA_DO_GIT]);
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
  readonly matcher?: unknown;
  readonly hooks?: Manipulador[];
}

const MARCA_DO_LAUNCHER = 'ezproof-arranque';
const MARCA_DA_GUARDA = 'ezproof-guarda';
type Modo = 'pedido' | 'sessao' | 'guarda';
const MARCA_DO_MODO: Readonly<Record<Modo, string>> = {
  pedido: MARCA_DO_LAUNCHER,
  sessao: MARCA_DO_LAUNCHER,
  guarda: MARCA_DA_GUARDA,
};

/**
 * Lançador do hook, em JavaScript puro (sem shell e sem depender do PATH do ambiente): acha o ezproof no projeto
 * (devDependency) ou numa entrada ABSOLUTA do PATH (global), como o hook de sessão do workflow-feature, e roda
 * `ezproof hook ensure --project <pasta do projeto>`. Sem ezproof: no pedido sai com 2 (barra); na sessão sai com 0.
 */
function lancador(modo: Modo): string {
  const sessao = modo === 'sessao';
  const guarda = modo === 'guarda';
  // A guarda (ADR-0062) repassa o stdin (a chamada da ferramenta) e, em qualquer falha ou demora, barra (saída 2).
  const comando = guarda ? "'hook','guard'" : "'hook','ensure',...(s?['--session']:[])";
  return [
    `/*${MARCA_DO_MODO[modo]}*/`,
    "const{spawnSync}=require('node:child_process'),{existsSync}=require('node:fs'),{delimiter,isAbsolute,join}=require('node:path');",
    `const s=${sessao},r=process.env.CLAUDE_PROJECT_DIR||process.cwd(),rel=join('node_modules','ezproof','dist','cli','index.js'),c=[join(r,rel)];`,
    "for(const p of(process.env.PATH||'').split(delimiter).filter(p=>p&&isAbsolute(p)))c.push(join(p,rel),join(p,'..','lib',rel));",
    'const f=c.find(x=>existsSync(x));',
    "if(!f){console.error('ezproof: nao encontrado. Instale com npm install --save-dev ezproof (ou npm install -g ezproof) e rode ezproof install.');process.exit(s?0:2)}",
    `const x=spawnSync(process.execPath,[f,${comando},'--project',r],{stdio:'inherit',timeout:${guarda ? 25000 : 110000},windowsHide:true});`,
    'process.exit(x.status===0?0:(s?0:2))',
  ].join('');
}

const MATCHER_DA_GUARDA = [...FERRAMENTAS_DA_GUARDA, FERRAMENTA_DE_VINCULO_DO_AZURE_DEVOPS].join('|');

const HOOKS_DO_ARRANQUE: readonly { evento: string; modo: Modo; matcher?: string }[] = [
  // O pedido só segue se os pacotes estão baixados; sem rede ou sem acesso, bloqueia com o passo a passo.
  { evento: 'UserPromptSubmit', modo: 'pedido' },
  // Ao abrir a sessão tenta baixar; nunca impede a sessão de abrir.
  { evento: 'SessionStart', modo: 'sessao' },
  // Antes de cada Bash, Edit, Write...: confere a policy e barra o que ela proíbe (ADR-0062).
  { evento: 'PreToolUse', modo: 'guarda', matcher: MATCHER_DA_GUARDA },
];

function manipuladorDoArranque(modo: Modo): Manipulador {
  return {
    type: 'command',
    command: 'node',
    args: ['-e', lancador(modo)],
    timeout: modo === 'guarda' ? 30 : 120,
    ...(modo === 'sessao' ? {} : { onFailure: 'block' }),
  };
}

function ehNosso(h: Manipulador, modo: Modo): boolean {
  return (
    h.command === 'node' &&
    Array.isArray(h.args) &&
    h.args.some((a) => typeof a === 'string' && a.includes(MARCA_DO_MODO[modo]))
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
  for (const { evento, modo, matcher } of HOOKS_DO_ARRANQUE) {
    const bruto = hooks[evento];
    if (bruto !== undefined && !Array.isArray(bruto))
      return { erro: `${SETTINGS_DO_CLAUDE}: "hooks.${evento}" precisa ser uma lista` };
    const grupos: GrupoDeHooks[] = bruto ?? [];
    if (grupos.some((g) => typeof g !== 'object' || g === null)) {
      return { erro: `${SETTINGS_DO_CLAUDE}: "hooks.${evento}" tem item que não é objeto` };
    }
    const desejado = manipuladorDoArranque(modo);
    let achou = false;
    for (const g of grupos) {
      if (!Array.isArray(g.hooks)) continue;
      for (const [i, h] of g.hooks.entries()) {
        if (!ehNosso(h, modo)) continue;
        // Hook nosso num grupo com outro `matcher` (a guarda ficaria sem cobrir alguma ferramenta) sai de lá.
        if (matcher !== undefined && g.matcher !== matcher) {
          g.hooks.splice(i, 1);
          mudou = true;
          break;
        }
        achou = true;
        // Hook nosso enfraquecido (sem o bloqueio, outro comando) é refeito.
        if (JSON.stringify(h) !== JSON.stringify(desejado)) {
          g.hooks[i] = desejado;
          mudou = true;
        }
      }
    }
    hooks[evento] = grupos.filter((g) => !Array.isArray(g.hooks) || g.hooks.length > 0);
    if (!achou) {
      mudou = true;
      // O do arranque vem primeiro: os hooks dos pacotes (que falham fechado sem a pasta) ficam depois dele.
      hooks[evento] = [{ ...(matcher === undefined ? {} : { matcher }), hooks: [desejado] }, ...(hooks[evento] ?? [])];
    }
  }
  if (!mudou) return { texto: atual ?? '', mudou: false };
  return { texto: `${JSON.stringify({ ...obj, hooks }, null, 2)}\n`, mudou: true };
}

/**
 * Acrescenta ao `permissions.deny` do `.claude/settings.json` o que falta (ADR-0062). Só acrescenta: entrada que a
 * pessoa já tem fica, e entrada antiga nossa não é apagada (negar a mais é inofensivo; apagar pode abrir brecha).
 */
export function comPermissoesDeNegar(
  atual: string | undefined,
  entradas: readonly string[],
): { texto: string; mudou: boolean } | { erro: string } {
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
  const permissoes =
    typeof obj.permissions === 'object' && obj.permissions !== null && !Array.isArray(obj.permissions)
      ? (obj.permissions as Record<string, unknown>)
      : {};
  if (obj.permissions !== undefined && permissoes !== obj.permissions) {
    return { erro: `${SETTINGS_DO_CLAUDE}: "permissions" precisa ser um objeto` };
  }
  const deny = permissoes.deny;
  if (deny !== undefined && (!Array.isArray(deny) || deny.some((d) => typeof d !== 'string'))) {
    return { erro: `${SETTINGS_DO_CLAUDE}: "permissions.deny" precisa ser uma lista de textos` };
  }
  const lista = (deny ?? []) as string[];
  const faltam = entradas.filter((e) => !lista.includes(e));
  if (faltam.length === 0) return { texto: atual ?? '', mudou: false };
  const novo = { ...obj, permissions: { ...permissoes, deny: [...lista, ...faltam] } };
  return { texto: `${JSON.stringify(novo, null, 2)}\n`, mudou: true };
}

/** Só o bloco do `.gitignore` (criado já no início do setup, mesmo com aprovação de pacote pendente). */
export async function manterGitignore(ctx: Contexto, opcoes: { readonly dryRun?: boolean } = {}): Promise<string[]> {
  if (!(await ctx.arquivos.existe(ARQUIVO_PRINCIPAL))) return [];
  const saida: string[] = [];
  const gitignore = await lerSeExiste(ctx.arquivos, '.gitignore');
  try {
    const novoGitignore = comBlocoDoGitignore(gitignore, await caminhosForaDoGit(ctx));
    if (novoGitignore !== gitignore) {
      if (opcoes.dryRun !== true) await ctx.arquivos.gravar('.gitignore', novoGitignore);
      saida.push('.gitignore: bloco do ezproof com o que é baixado ou gerado e não vai para o Git');
    }
  } catch (erro: unknown) {
    saida.push(`aviso: ${erro instanceof Error ? erro.message : String(erro)}`);
  }
  return saida;
}

/**
 * Mantém o bloco do `.gitignore` e o hook de arranque em dia. Não faz nada fora do layout novo. Devolve as linhas de
 * saída (o que mudou ou o aviso).
 */
export async function manterArranque(ctx: Contexto, opcoes: { readonly dryRun?: boolean } = {}): Promise<string[]> {
  if (!(await ctx.arquivos.existe(ARQUIVO_PRINCIPAL))) return [];
  const saida: string[] = await manterGitignore(ctx, opcoes);
  const config = await carregarConfiguracao(ctx.arquivos);
  if (
    config.ok &&
    config.valor.environments.includes('claude-code') &&
    (ctx.adapters ?? []).some((a) => a.environment === 'claude-code')
  ) {
    const original = await lerSeExiste(ctx.arquivos, SETTINGS_DO_CLAUDE);
    const r = comHookDeArranque(original);
    if ('erro' in r) saida.push(`aviso: ${r.erro}`);
    else {
      // Segunda trava do próprio ambiente (ADR-0062): permissions.deny a partir da policy; policy inválida = só os fixos.
      const lida = await lerPolicyDeFerramentas(ctx);
      const policy = 'policy' in lida ? lida.policy : [];
      const p = comPermissoesDeNegar(r.texto, permissoesParaNegar(policy));
      // O hook entra mesmo se o permissions.deny estiver malformado (aviso à parte).
      const texto = 'erro' in p ? r.texto : p.texto;
      if ('erro' in p) saida.push(`aviso: ${p.erro}`);
      if (r.mudou || ('mudou' in p && p.mudou)) {
        if (opcoes.dryRun !== true) await ctx.arquivos.gravar(SETTINGS_DO_CLAUDE, texto);
        saida.push(
          `${SETTINGS_DO_CLAUDE}: hooks que conferem os pacotes e as ferramentas (ezproof hook ensure e guard) e permissions.deny da policy`,
        );
      }
      const soHook = regrasSoDoHook(policy);
      if (soHook.length > 0) {
        saida.push(
          `aviso: regras ${soHook.join(', ')} não cabem no permissions.deny do Claude Code (exceção ou padrão que ele não diz); só o hook as aplica`,
        );
      }
    }
  }
  saida.push(...(await manterGuardaDeOutrasIAs(ctx, opcoes)));
  return saida;
}

/** Tira do `.claude/settings.json` só os hooks de arranque do ezproof (os de outros donos ficam). */
export function semHookDeArranque(atual: string | undefined): { texto: string; mudou: boolean } | { erro: string } {
  if (atual === undefined || atual.trim() === '') return { texto: atual ?? '', mudou: false };
  let obj: Record<string, unknown>;
  try {
    const v: unknown = JSON.parse(atual);
    if (typeof v !== 'object' || v === null || Array.isArray(v))
      return { erro: `${SETTINGS_DO_CLAUDE} não é um objeto JSON` };
    obj = v as Record<string, unknown>;
  } catch {
    return { erro: `${SETTINGS_DO_CLAUDE} não é JSON válido; corrija à mão e rode de novo` };
  }
  if (typeof obj.hooks !== 'object' || obj.hooks === null || Array.isArray(obj.hooks))
    return { texto: atual, mudou: false };
  const hooks = { ...(obj.hooks as Record<string, unknown>) };
  let mudou = false;
  for (const { evento, modo } of HOOKS_DO_ARRANQUE) {
    const grupos = hooks[evento];
    if (!Array.isArray(grupos)) continue;
    const novos: GrupoDeHooks[] = [];
    for (const g of grupos as GrupoDeHooks[]) {
      if (typeof g !== 'object' || g === null || !Array.isArray(g.hooks)) {
        novos.push(g);
        continue;
      }
      const restantes = g.hooks.filter((h) => !ehNosso(h, modo));
      if (restantes.length !== g.hooks.length) mudou = true;
      if (restantes.length > 0) novos.push({ ...g, hooks: restantes });
    }
    if (novos.length > 0) hooks[evento] = novos;
    else delete hooks[evento];
  }
  if (!mudou) return { texto: atual, mudou: false };
  const { hooks: _antigos, ...resto } = obj;
  const novo = Object.keys(hooks).length > 0 ? { ...resto, hooks } : resto;
  return { texto: `${JSON.stringify(novo, null, 2)}\n`, mudou: true };
}

/** Tira o bloco gerenciado do `.gitignore`. Marcas fora de par: devolve o erro e nada é apagado. */
export function semBlocoDoGitignore(atual: string): { texto: string; mudou: boolean } | { erro: string } {
  const i = atual.indexOf(INICIO_DO_BLOCO);
  const f = atual.indexOf(FIM_DO_BLOCO);
  const marcas = atual.split(INICIO_DO_BLOCO).length - 1 + (atual.split(FIM_DO_BLOCO).length - 1);
  if (i < 0 && f < 0) return { texto: atual, mudou: false };
  if (!(i >= 0 && f > i && marcas === 2)) {
    return { erro: '.gitignore: as marcas do bloco do ezproof estão fora de par; apague o bloco à mão' };
  }
  const antes = atual.slice(0, i).replace(/\n+$/u, '\n');
  const depois = atual.slice(f + FIM_DO_BLOCO.length).replace(/^\n+/u, '');
  const texto = antes === '\n' ? depois : `${antes}${depois === '' ? '' : `\n${depois}`}`;
  return { texto, mudou: true };
}
