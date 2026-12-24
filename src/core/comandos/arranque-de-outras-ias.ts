// Guarda de ferramentas nas outras IAs (ADR-0073): instala o lançador `.harness/guard.cjs` e o arquivo de hook de cada
// IA ligada na configuração (Copilot, Cursor, Gemini CLI), todos chamando `ezproof hook guard <ia>`. O Claude Code
// segue em arranque-do-projeto.ts (ADR-0062). Falha fechada: o lançador sai com 2 em qualquer erro, e o Cursor ganha
// `failClosed`. O Gemini CLI falha aberto em erro do processo (limite da própria ferramenta, dito na matriz).
import { type Contexto, carregarConfiguracao, lerSeExiste } from './base.js';

export const LANCADOR_DA_GUARDA = '.harness/guard.cjs';
const MARCA = 'ezproof-guarda';
const ARQUIVO_DO_COPILOT = '.github/hooks/ezproof.json';
const ARQUIVO_DO_CURSOR = '.cursor/hooks.json';
const ARQUIVO_DO_GEMINI = '.gemini/settings.json';

/** Arquivos de hook que o ezproof grava ou mescla nas outras IAs (o uninstall guarda cópia deles). */
export const ARQUIVOS_DA_GUARDA_DE_OUTRAS_IAS = [ARQUIVO_DO_COPILOT, ARQUIVO_DO_CURSOR, ARQUIVO_DO_GEMINI] as const;

const comandoDe = (ia: string): string => `node ${LANCADOR_DA_GUARDA} ${ia}`;

/**
 * Lançador em JavaScript puro (sem shell e sem depender do PATH do ambiente): acha o ezproof no projeto
 * (devDependency) ou numa entrada ABSOLUTA do PATH (global) e roda `ezproof hook guard <ia> --project <pasta>`. A pasta do
 * projeto vem do lugar do próprio arquivo, não do diretório de trabalho. Qualquer falha ou demora sai com 2 (barra).
 */
export function textoDoLancador(): string {
  return [
    `/*${MARCA}: gerado pelo ezproof (ADR-0073); não edite à mão*/`,
    "'use strict';",
    "const{spawnSync}=require('node:child_process'),{existsSync}=require('node:fs'),{delimiter,isAbsolute,join,resolve}=require('node:path');",
    "const ia=process.argv[2]||'',r=resolve(__dirname,'..'),rel=join('node_modules','ezproof','dist','cli','index.js'),c=[join(r,rel)];",
    "for(const p of(process.env.PATH||'').split(delimiter).filter(p=>p&&isAbsolute(p)))c.push(join(p,rel),join(p,'..','lib',rel));",
    'const f=c.find(x=>existsSync(x));',
    "if(!f){console.error('ezproof: nao encontrado. Instale com npm install --save-dev ezproof (ou npm install -g ezproof) e rode ezproof install.');process.exit(2)}",
    "const x=spawnSync(process.execPath,[f,'hook','guard',ia,'--project',r],{stdio:'inherit',timeout:25000,windowsHide:true});",
    'process.exit(x.status===0?0:2)',
    '',
  ].join('\n');
}

type Json = Record<string, unknown>;
const ehObjeto = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const ehNosso = (h: unknown): boolean =>
  ehObjeto(h) && typeof h.command === 'string' && h.command.includes(LANCADOR_DA_GUARDA);

function lerObjeto(atual: string | undefined, arquivo: string): { obj: Json } | { erro: string } {
  if (atual === undefined || atual.trim() === '') return { obj: {} };
  try {
    const v: unknown = JSON.parse(atual);
    if (!ehObjeto(v)) return { erro: `${arquivo} não é um objeto JSON` };
    return { obj: v };
  } catch {
    return { erro: `${arquivo} não é JSON válido; corrija à mão e rode de novo` };
  }
}

const gravar = (obj: Json): string => `${JSON.stringify(obj, null, 2)}\n`;

/** `.github/hooks/ezproof.json`: arquivo inteiro nosso (Copilot CLI e cloud agent leem `.github/hooks/*.json`). */
export function hookDoCopilot(): string {
  const c = comandoDe('copilot');
  return gravar({
    version: 1,
    hooks: { preToolUse: [{ type: 'command', bash: c, powershell: c, timeoutSec: 30, comment: MARCA }] },
  });
}

const EVENTOS_DO_CURSOR: readonly { evento: string; matcher?: string }[] = [
  { evento: 'beforeShellExecution' },
  { evento: 'beforeReadFile' },
  // O shell e a leitura já têm evento próprio; aqui ficam as escritas.
  { evento: 'preToolUse', matcher: 'Write|Delete|Grep' },
];

function itemDoCursor(matcher: string | undefined): Json {
  return { command: comandoDe('cursor'), timeout: 30, failClosed: true, ...(matcher === undefined ? {} : { matcher }) };
}

/** Mescla os hooks do Cursor num `.cursor/hooks.json` (hooks de outros donos ficam). */
export function comGuardaDoCursor(atual: string | undefined): { texto: string; mudou: boolean } | { erro: string } {
  const l = lerObjeto(atual, ARQUIVO_DO_CURSOR);
  if ('erro' in l) return l;
  if (l.obj.hooks !== undefined && !ehObjeto(l.obj.hooks))
    return { erro: `${ARQUIVO_DO_CURSOR}: "hooks" precisa ser um objeto` };
  const hooks: Json = ehObjeto(l.obj.hooks) ? { ...l.obj.hooks } : {};
  let mudou = false;
  for (const { evento, matcher } of EVENTOS_DO_CURSOR) {
    const bruto = hooks[evento];
    if (bruto !== undefined && !Array.isArray(bruto))
      return { erro: `${ARQUIVO_DO_CURSOR}: "hooks.${evento}" precisa ser uma lista` };
    const lista = (bruto ?? []) as unknown[];
    const desejado = itemDoCursor(matcher);
    const outros = lista.filter((h) => !ehNosso(h));
    const nossos = lista.filter(ehNosso);
    if (nossos.length !== 1 || JSON.stringify(nossos[0]) !== JSON.stringify(desejado)) {
      mudou = true;
      hooks[evento] = [desejado, ...outros];
    }
  }
  if (!mudou) return { texto: atual ?? '', mudou: false };
  return { texto: gravar({ version: 1, ...l.obj, hooks }), mudou: true };
}

const GRUPO_DO_GEMINI = {
  matcher: '.*',
  hooks: [{ name: MARCA, type: 'command', command: comandoDe('gemini'), timeout: 30000 }],
};

const temNosso = (g: unknown): boolean => ehObjeto(g) && Array.isArray(g.hooks) && g.hooks.some(ehNosso);
/** Tira as entradas nossas de cada grupo; o grupo que ficar vazio some, o que tem hook de outro dono continua. */
function semNosso(grupos: readonly unknown[]): unknown[] {
  return grupos.flatMap((g) => {
    if (!temNosso(g)) return [g];
    const restantes = ((g as Json).hooks as unknown[]).filter((h) => !ehNosso(h));
    return restantes.length > 0 ? [{ ...(g as Json), hooks: restantes }] : [];
  });
}

/** Mescla o hook BeforeTool no `.gemini/settings.json` (o resto da configuração do Gemini fica). */
export function comGuardaDoGemini(atual: string | undefined): { texto: string; mudou: boolean } | { erro: string } {
  const l = lerObjeto(atual, ARQUIVO_DO_GEMINI);
  if ('erro' in l) return l;
  if (l.obj.hooks !== undefined && !ehObjeto(l.obj.hooks))
    return { erro: `${ARQUIVO_DO_GEMINI}: "hooks" precisa ser um objeto` };
  const hooks: Json = ehObjeto(l.obj.hooks) ? { ...l.obj.hooks } : {};
  const bruto = hooks.BeforeTool;
  if (bruto !== undefined && !Array.isArray(bruto))
    return { erro: `${ARQUIVO_DO_GEMINI}: "hooks.BeforeTool" precisa ser uma lista` };
  const grupos = (bruto ?? []) as unknown[];
  const nossos = grupos.filter(temNosso);
  if (nossos.length === 1 && JSON.stringify(nossos[0]) === JSON.stringify(GRUPO_DO_GEMINI))
    return { texto: atual ?? '', mudou: false };
  // Hook de outro dono no mesmo grupo do nosso fica: só as nossas entradas saem do grupo.
  hooks.BeforeTool = [GRUPO_DO_GEMINI, ...semNosso(grupos)];
  return { texto: gravar({ ...l.obj, hooks }), mudou: true };
}

/** Tira só a guarda do `.cursor/hooks.json`. */
export function semGuardaDoCursor(atual: string): { texto: string; mudou: boolean } | { erro: string } {
  const l = lerObjeto(atual, ARQUIVO_DO_CURSOR);
  if ('erro' in l) return l;
  if (l.obj.hooks === undefined) return { texto: atual, mudou: false };
  if (!ehObjeto(l.obj.hooks)) return { erro: `${ARQUIVO_DO_CURSOR}: "hooks" precisa ser um objeto` };
  const hooks: Json = { ...l.obj.hooks };
  let mudou = false;
  for (const [evento, lista] of Object.entries(hooks)) {
    if (!Array.isArray(lista)) continue;
    const resto = lista.filter((h) => !ehNosso(h));
    if (resto.length === lista.length) continue;
    mudou = true;
    if (resto.length > 0) hooks[evento] = resto;
    else delete hooks[evento];
  }
  if (!mudou) return { texto: atual, mudou: false };
  return { texto: gravar({ ...l.obj, hooks }), mudou: true };
}

/** Tira só a guarda do `.gemini/settings.json`. */
export function semGuardaDoGemini(atual: string): { texto: string; mudou: boolean } | { erro: string } {
  const l = lerObjeto(atual, ARQUIVO_DO_GEMINI);
  if ('erro' in l) return l;
  if (l.obj.hooks === undefined) return { texto: atual, mudou: false };
  if (!ehObjeto(l.obj.hooks)) return { erro: `${ARQUIVO_DO_GEMINI}: "hooks" precisa ser um objeto` };
  if (!Array.isArray(l.obj.hooks.BeforeTool)) return { texto: atual, mudou: false };
  const grupos = l.obj.hooks.BeforeTool as unknown[];
  if (!grupos.some(temNosso)) return { texto: atual, mudou: false };
  const resto = semNosso(grupos);
  const hooks: Json = { ...l.obj.hooks };
  if (resto.length > 0) hooks.BeforeTool = resto;
  else delete hooks.BeforeTool;
  const { hooks: _h, ...fora } = l.obj;
  return { texto: gravar(Object.keys(hooks).length > 0 ? { ...fora, hooks } : fora), mudou: true };
}

const IAS: readonly {
  ambiente: string;
  arquivo: string;
  mescla: (a: string | undefined) => { texto: string; mudou: boolean } | { erro: string };
  /** Tira a guarda; texto vazio = o arquivo era só nosso e pode ser apagado. */
  tira: (a: string) => { texto: string; mudou: boolean } | { erro: string };
}[] = [
  {
    ambiente: 'copilot',
    arquivo: ARQUIVO_DO_COPILOT,
    mescla: (a) => {
      const texto = hookDoCopilot();
      return { texto, mudou: a !== texto };
    },
    tira: (a) => (a.includes(LANCADOR_DA_GUARDA) ? { texto: '', mudou: true } : { texto: a, mudou: false }),
  },
  { ambiente: 'cursor', arquivo: ARQUIVO_DO_CURSOR, mescla: comGuardaDoCursor, tira: semGuardaDoCursor },
  { ambiente: 'gemini-cli', arquivo: ARQUIVO_DO_GEMINI, mescla: comGuardaDoGemini, tira: semGuardaDoGemini },
];

/**
 * Mantém a guarda das IAs ligadas (Copilot, Cursor, Gemini CLI) em dia. Só age nas IAs que estão em `environments` e
 * têm adapter. Devolve as linhas de saída (o que mudou ou o aviso).
 */
export async function manterGuardaDeOutrasIAs(
  ctx: Contexto,
  opcoes: { readonly dryRun?: boolean } = {},
): Promise<string[]> {
  const config = await carregarConfiguracao(ctx.arquivos);
  if (!config.ok) return [];
  const saida: string[] = [];
  const estaLigada = (i: (typeof IAS)[number]): boolean =>
    config.valor.environments.includes(i.ambiente as never) &&
    (ctx.adapters ?? []).some((a) => a.environment === i.ambiente);
  const ligadas = IAS.filter(estaLigada);
  // IA tirada de `environments`: o hook dela sai (senão ficaria apontando para um lançador que pode sumir).
  for (const i of IAS.filter((x) => !estaLigada(x))) {
    const antes = await lerSeExiste(ctx.arquivos, i.arquivo);
    if (antes === undefined) continue;
    const r = i.tira(antes);
    if ('erro' in r) {
      saida.push(`aviso: ${r.erro}`);
      continue;
    }
    if (!r.mudou) continue;
    if (opcoes.dryRun !== true) {
      if (r.texto === '') await ctx.arquivos.remover(i.arquivo);
      else await ctx.arquivos.gravar(i.arquivo, r.texto);
    }
    saida.push(`${i.arquivo}: guarda do ezproof tirada (o ambiente ${i.ambiente} não está mais ligado)`);
  }
  if (ligadas.length === 0) {
    if ((await lerSeExiste(ctx.arquivos, LANCADOR_DA_GUARDA)) !== undefined && opcoes.dryRun !== true) {
      await ctx.arquivos.remover(LANCADOR_DA_GUARDA);
      saida.push(`${LANCADOR_DA_GUARDA} apagado (nenhuma IA com guarda está ligada)`);
    }
    return saida;
  }
  const lancador = textoDoLancador();
  if ((await lerSeExiste(ctx.arquivos, LANCADOR_DA_GUARDA)) !== lancador) {
    if (opcoes.dryRun !== true) await ctx.arquivos.gravar(LANCADOR_DA_GUARDA, lancador);
    saida.push(`${LANCADOR_DA_GUARDA}: lançador da guarda de ferramentas (ezproof hook guard)`);
  }
  for (const i of ligadas) {
    const r = i.mescla(await lerSeExiste(ctx.arquivos, i.arquivo));
    if ('erro' in r) {
      saida.push(`aviso: ${r.erro}`);
      continue;
    }
    if (!r.mudou) continue;
    if (opcoes.dryRun !== true) await ctx.arquivos.gravar(i.arquivo, r.texto);
    saida.push(`${i.arquivo}: hook que confere a policy antes das ferramentas (ezproof hook guard ${i.ambiente})`);
  }
  return saida;
}

/** Uninstall: tira a guarda das outras IAs (arquivo nosso é apagado; os compartilhados perdem só as entradas nossas). */
export async function tirarGuardaDeOutrasIAs(ctx: Contexto, dryRun: boolean): Promise<string[]> {
  const saida: string[] = [];
  const tira = async (
    arquivo: string,
    fn: (a: string) => { texto: string; mudou: boolean } | { erro: string },
  ): Promise<void> => {
    const atual = await lerSeExiste(ctx.arquivos, arquivo);
    if (atual === undefined) return;
    const r = fn(atual);
    if ('erro' in r) {
      saida.push(`aviso: ${r.erro}`);
      return;
    }
    if (!r.mudou) return;
    if (!dryRun) await ctx.arquivos.gravar(arquivo, r.texto);
    saida.push(`Guarda do ezproof tirada de ${arquivo}.`);
  };
  const copilot = await lerSeExiste(ctx.arquivos, ARQUIVO_DO_COPILOT);
  if (copilot !== undefined && copilot.includes(LANCADOR_DA_GUARDA)) {
    if (!dryRun) await ctx.arquivos.remover(ARQUIVO_DO_COPILOT);
    saida.push(`${ARQUIVO_DO_COPILOT} apagado.`);
  }
  await tira(ARQUIVO_DO_CURSOR, semGuardaDoCursor);
  await tira(ARQUIVO_DO_GEMINI, semGuardaDoGemini);
  return saida;
}
