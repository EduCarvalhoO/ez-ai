// `ezproof uninstall`: tira o EZProof do projeto antes do `npm rm`. Só pessoa em terminal real, com confirmação;
// remove só o que o ezproof criou, guarda cópia e preserva o log de auditoria e a customização local (ADR-0060, ADR-0058).
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { ARQUIVOS_DA_GUARDA_DE_OUTRAS_IAS, tirarGuardaDeOutrasIAs } from './arranque-de-outras-ias.js';
import { semBlocoDoGitignore, semHookDeArranque } from './arranque-do-projeto.js';
import { type Contexto, carregarConfigELock, lerSeExiste, type ResultadoDoComando } from './base.js';
import { remover } from './escrita.js';
import type { PerguntarNoTerminal } from './workflow.js';

const e = escaparInvisiveis;
const PASTA_HARNESS = '.harness';
/** O que nunca sai: o log (prova de auditoria) e a customização que a pessoa escreveu. */
const PRESERVADOS = [`${PASTA_HARNESS}/audit/`, `${PASTA_HARNESS}/local/`];
/** Baixado de novo a qualquer hora: não vale guardar cópia. */
const SEM_COPIA = [`${PASTA_HARNESS}/packages/`, `${PASTA_HARNESS}/cache/`];
const SETTINGS = '.claude/settings.json';
const GITIGNORE = '.gitignore';
export const FRASE_DE_DESINSTALAR = 'desinstalar';

export interface OpcoesDeDesinstalar {
  readonly dryRun: boolean;
}

function falha(...erros: string[]): ResultadoDoComando {
  return { code: 1, output: [], erros };
}

function carimbo(agora: Date): string {
  return agora.toISOString().replace(/[-:]/gu, '').replace(/\..*$/u, '').replace('T', '-');
}

const normalizar = (t: string): string =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim();

export async function desinstalar(
  ctx: Contexto,
  o: OpcoesDeDesinstalar,
  perguntar: PerguntarNoTerminal | undefined,
): Promise<ResultadoDoComando> {
  const carregado = await carregarConfigELock(ctx.arquivos).catch((erro: unknown) => ({
    ok: false as const,
    erros: [erro instanceof Error ? erro.message : String(erro)],
  }));
  if (!carregado.ok) {
    return falha(
      'Não há o que desinstalar, ou a configuração não pôde ser lida (.harness/ezproof.yaml e .harness/ezproof.lock.json):',
      ...carregado.erros.map(e),
      'Nada foi alterado. Se o arquivo está com erro, corrija-o e rode "ezproof uninstall" de novo.',
    );
  }
  const nomes = [
    ...new Set([...carregado.config.packages.map((p) => p.name), ...carregado.lock.packages.map((p) => p.name)]),
  ];
  if (carregado.config.organizationPolicy !== undefined) {
    return falha(
      `O projeto usa a policy da organização (${e(carregado.config.organizationPolicy)}) e o uninstall não a remove sozinho.`,
      'Tire "organizationPolicy" de .harness/ezproof.yaml (decisão de quem administra a policy) e rode "ezproof uninstall" de novo. Nada foi alterado.',
    );
  }
  const todos = await ctx.arquivos.listar(PASTA_HARNESS);
  if (carregado.lock.packages.length > 0 && !todos.some((c) => c.startsWith(`${PASTA_HARNESS}/packages/`))) {
    return falha(
      'Os pacotes do lockfile não estão baixados neste clone; sem eles o uninstall não sabe quais arquivos foram projetados e deixaria sobras.',
      'Rode "ezproof install" (baixa o que o lockfile trava) e depois "ezproof uninstall". Nada foi alterado.',
    );
  }
  const dela = (c: string, lista: readonly string[]): boolean => lista.some((p) => c.startsWith(p));
  const apagar = todos.filter((c) => !dela(c, PRESERVADOS));
  const copiar = apagar.filter((c) => !dela(c, SEM_COPIA));
  const settings = await lerSeExiste(ctx.arquivos, SETTINGS);
  const gitignore = await lerSeExiste(ctx.arquivos, GITIGNORE);
  const semHook = settings === undefined ? undefined : semHookDeArranque(settings);
  const semBloco = gitignore === undefined ? undefined : semBlocoDoGitignore(gitignore);
  const problemas = [semHook, semBloco].flatMap((r) => (r !== undefined && 'erro' in r ? [r.erro] : []));
  if (problemas.length > 0) return falha(...problemas, 'Nada foi alterado.');
  const mexeNoSettings = semHook !== undefined && 'mudou' in semHook && semHook.mudou;
  const mexeNoGitignore = semBloco !== undefined && 'mudou' in semBloco && semBloco.mudou;
  const pasta = `.ezproof-backup/desinstalar-${carimbo(ctx.relogio.agora())}`;

  const plano = [
    'O que o uninstall vai fazer:',
    `  - remover ${nomes.length} pacote(s) e os arquivos que eles projetaram (${nomes.map(e).join(', ') || 'nenhum'}); arquivo editado à mão é guardado em ${PASTA_HARNESS}/local/`,
    `  - tirar do ${SETTINGS} os hooks de arranque do ezproof${mexeNoSettings ? '' : ' (não há nenhum)'}`,
    `  - tirar o bloco do ezproof do ${GITIGNORE}${mexeNoGitignore ? '' : ' (não há nenhum)'}`,
    `  - apagar ${apagar.length} arquivo(s) de ${PASTA_HARNESS}/ (configuração, lockfile, estado, cache)`,
    `  - guardar antes uma cópia em ${pasta}/ (${copiar.length} arquivo(s) de ${PASTA_HARNESS}/, mais ${SETTINGS} e ${GITIGNORE})`,
    `  - tirar a guarda do ezproof dos arquivos de hook do Copilot, do Cursor e do Gemini CLI (${ARQUIVOS_DA_GUARDA_DE_OUTRAS_IAS.join(', ')}), com cópia`,
    `Continuam no projeto: as regras "deny" do ezproof em ${SETTINGS}, e entradas de MCP/conexão do board em .mcp.json (inofensivas sem o ezproof; remova à mão se quiser).`,
    `Fica intacto: o log de auditoria (${PASTA_HARNESS}/audit/) e a sua customização (${PASTA_HARNESS}/local/).`,
    'Depois, rode: npm rm ezproof (ou npm rm -g ezproof).',
  ];
  if (o.dryRun) return { code: 0, output: ['dry-run: nada foi alterado.', ...plano], erros: [] };

  if (ctx.tipoDeAtor !== 'human' || perguntar === undefined) {
    return falha(
      'ezproof: desinstalar é decisão de pessoa e precisa de um terminal real (agente, pipe e CI não desinstalam). Nada foi alterado.',
      'Abra o PowerShell ou o Windows Terminal, entre na pasta do projeto e rode "ezproof uninstall". Para só ver o que sairia: "ezproof uninstall --dry-run".',
    );
  }
  const resposta = await perguntar(`${plano.join('\n')}\nPara confirmar, digite "${FRASE_DE_DESINSTALAR}": `);
  if (resposta === undefined || normalizar(resposta) !== FRASE_DE_DESINSTALAR) {
    return falha('ezproof: desinstalação não confirmada. Nada foi alterado.');
  }

  try {
    // 1) cópia de tudo que vai sair
    // (a lista é refeita agora: o que surgiu enquanto a pergunta esperava também entra na cópia)
    const agoraTodos = await ctx.arquivos.listar(PASTA_HARNESS);
    const copiarAgora = agoraTodos.filter((c) => !dela(c, PRESERVADOS) && !dela(c, SEM_COPIA));
    await ctx.arquivos.gravar('.ezproof-backup/.gitignore', '*\n');
    for (const c of copiarAgora) await ctx.arquivos.copiar(c, `${pasta}/${c}`);
    if ((await lerSeExiste(ctx.arquivos, SETTINGS)) !== undefined)
      await ctx.arquivos.copiar(SETTINGS, `${pasta}/${SETTINGS}`);
    if ((await lerSeExiste(ctx.arquivos, GITIGNORE)) !== undefined)
      await ctx.arquivos.copiar(GITIGNORE, `${pasta}/${GITIGNORE}`);
    for (const f of ['.mcp.json', 'AGENTS.md', ...ARQUIVOS_DA_GUARDA_DE_OUTRAS_IAS]) {
      if ((await lerSeExiste(ctx.arquivos, f)) !== undefined) await ctx.arquivos.copiar(f, `${pasta}/${f}`);
    }

    // 2) pacotes e o que projetaram (mesma lógica do `remove`, com cópia do que foi editado à mão)
    const saida: string[] = [`Cópia guardada em ${pasta}/.`];
    for (const nome of nomes) {
      const r = await remover(ctx, { name: nome, force: true, dryRun: false });
      if (r.code !== 0) {
        return {
          code: 1,
          output: saida,
          erros: [
            ...r.erros,
            `ezproof: parei em ${e(nome)}; o que já saiu está na cópia ${pasta}/. Resolva e rode "ezproof uninstall" de novo.`,
          ],
        };
      }
      saida.push(...r.output);
    }

    // 3) hooks e .gitignore (relidos: o `remove` pode ter mexido no settings.json)
    const settingsAgora = await lerSeExiste(ctx.arquivos, SETTINGS);
    if (settingsAgora !== undefined) {
      const r = semHookDeArranque(settingsAgora);
      if ('erro' in r) return { code: 1, output: saida, erros: [r.erro] };
      if (r.mudou) {
        await ctx.arquivos.gravar(SETTINGS, r.texto);
        saida.push(`Hooks do ezproof tirados de ${SETTINGS}.`);
      }
    }
    saida.push(...(await tirarGuardaDeOutrasIAs(ctx, false)));
    const gitignoreAgora = await lerSeExiste(ctx.arquivos, GITIGNORE);
    if (gitignoreAgora !== undefined) {
      const r = semBlocoDoGitignore(gitignoreAgora);
      if ('erro' in r) return { code: 1, output: saida, erros: [r.erro] };
      if (r.mudou) {
        await ctx.arquivos.gravar(GITIGNORE, r.texto);
        saida.push(`Bloco do ezproof tirado do ${GITIGNORE}.`);
      }
    }

    // 4) a pasta .harness/, menos o log e a customização local
    // config e lockfile saem por último: se algo falhar antes, o uninstall ainda pode ser repetido
    const ULTIMOS = [
      `${PASTA_HARNESS}/ezproof.yaml`,
      `${PASTA_HARNESS}/ezproof.lock.json`,
      `${PASTA_HARNESS}/config.json`,
    ];
    const restantes = (await ctx.arquivos.listar(PASTA_HARNESS)).filter((c) => !dela(c, PRESERVADOS));
    const ordem = [...restantes.filter((c) => !ULTIMOS.includes(c)), ...restantes.filter((c) => ULTIMOS.includes(c))];
    for (const c of ordem) await ctx.arquivos.remover(c);
    await ctx.arquivos.removerPasta(`${PASTA_HARNESS}/packages`);
    await ctx.arquivos.removerPasta(`${PASTA_HARNESS}/cache`);
    saida.push(
      `${restantes.length} arquivo(s) de ${PASTA_HARNESS}/ apagado(s); o log de auditoria e ${PASTA_HARNESS}/local/ ficaram.`,
    );
    saida.push(
      'Pronto. Agora rode: npm rm ezproof (ou npm rm -g ezproof). Para desfazer: copie de volta o que está na pasta da cópia e rode "ezproof install".',
    );
    return { code: 0, output: saida, erros: [] };
  } catch (erro) {
    return {
      code: 1,
      output: [],
      erros: [
        `ezproof: o uninstall parou no meio (${e(erro instanceof Error ? erro.message : String(erro))}). A cópia está em ${pasta}/. Corrija e rode "ezproof uninstall" de novo.`,
      ],
    };
  }
}
