// `ezproof hook guard` (ADR-0062): o hook `PreToolUse` do Claude Code. Lê a chamada da ferramenta (Bash, Edit, Write...)
// no stdin, confere a policy do projeto (`.harness/mcp-policy.json`, mesma do MCP) e as regras fixas, e barra com saída
// 2. Falha fechada: entrada ilegível, policy inválida ou erro interno também barram. Cada recusa vai para o log
// encadeado (sem o valor do parâmetro: pode ser segredo).
import { registrarEvento } from '../auditoria/registro.js';
import { type AmbienteDaGuarda, saidaDaDecisao, traduzirChamada } from '../policy/guarda-por-ambiente.js';
import { campoPrincipalDe, decidirFerramentaNativa, mensagemDeRecusa } from '../policy/guarda-de-ferramentas.js';
import {
  CAMINHO_DA_POLICY_DE_MCP,
  type EfeitoDeMcp,
  type PolicyDeMcp,
  validarPolicyDeMcp,
} from '../policy/mcp-parametros.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { CAMINHO_DA_CONFIGURACAO, type Contexto, type ResultadoDoComando } from './base.js';

/** Maior entrada que o hook lê (um `Write` grande cabe); acima disso a chamada é barrada. */
export const LIMITE_DA_ENTRADA_DA_GUARDA = 8 * 1024 * 1024;
const NOME_DE_FERRAMENTA = /^[A-Za-z0-9_.-]{1,64}$/;

const objeto = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Lê e valida a policy. Ausente = sem regras do projeto (as fixas valem); inválida ou ilegível = `erro` (falha fechada). */
export async function lerPolicyDeFerramentas(ctx: Contexto): Promise<{ policy: PolicyDeMcp } | { erro: string[] }> {
  let conteudo: string;
  try {
    if (!(await ctx.arquivos.existe(CAMINHO_DA_POLICY_DE_MCP))) return { policy: [] };
    conteudo = await ctx.arquivos.read(CAMINHO_DA_POLICY_DE_MCP);
  } catch {
    return { erro: ['não consegui ler a policy de ferramentas; por segurança nada roda (falha fechada).'] };
  }
  const v = validarPolicyDeMcp(conteudo);
  return v.ok
    ? { policy: v.policy }
    : {
        erro: [
          `${CAMINHO_DA_POLICY_DE_MCP} inválido; por segurança nada roda (falha fechada):`,
          ...v.erros.map((e) => escaparInvisiveis(e)),
        ],
      };
}

/**
 * Registra a recusa no log encadeado: ferramenta, efeito e ids das regras; nunca o valor dos parâmetros. Sem projeto do
 * EZProof não grava. Falha ao auditar vira aviso (devolvido), nunca desfaz a recusa.
 */
export async function registrarRecusa(
  ctx: Contexto,
  origem: 'hook' | 'mcp',
  ferramenta: string,
  efeito: Exclude<EfeitoDeMcp, 'warn'>,
  regras: readonly { readonly id: string }[],
  ambiente?: AmbienteDaGuarda,
): Promise<string | undefined> {
  try {
    if (!(await ctx.arquivos.existe(CAMINHO_DA_CONFIGURACAO))) return undefined;
    await registrarEvento(ctx, {
      type: 'tool-denied',
      result: 'skipped',
      reasonCode: 'policy-denied',
      data: {
        origin: origem,
        ...(ambiente === undefined ? {} : { environment: ambiente }),
        tool: NOME_DE_FERRAMENTA.test(ferramenta) ? ferramenta : 'invalid-name',
        effect: efeito,
        rules: [...new Set(regras.map((r) => r.id))].slice(0, 50),
      },
    });
    return undefined;
  } catch (e: unknown) {
    return `aviso: não consegui registrar a recusa na auditoria: ${escaparInvisiveis(e instanceof Error ? e.message : String(e))}`;
  }
}

const barra = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });

/**
 * O que o hook faz com uma chamada: 0 deixa passar, 1 barra (a CLI converte em saída 2, que o ambiente mostra à IA).
 * `ambiente` diz de qual IA vem a chamada (ADR-0073): a entrada é traduzida para o vocabulário da guarda e, na saída,
 * Copilot e Cursor recebem também a decisão em JSON. Ambiente ausente = Claude Code.
 */
export async function executarGuarda(
  ctx: Contexto,
  entrada: string,
  ambiente: AmbienteDaGuarda = 'claude-code',
): Promise<ResultadoDoComando> {
  const r = await decidirGuarda(ctx, entrada, ambiente);
  const motivo = r.erros.filter((e) => !e.startsWith('aviso:')).join('\n');
  const linhas = saidaDaDecisao(ambiente, r.code === 0 ? 'allow' : 'deny', motivo);
  return linhas.length === 0 ? r : { ...r, output: [...r.output, ...linhas] };
}

async function decidirGuarda(ctx: Contexto, entrada: string, ambiente: AmbienteDaGuarda): Promise<ResultadoDoComando> {
  if (entrada.length === 0) {
    return barra('ezproof guard: sem a chamada da ferramenta na entrada (o hook é chamado pelo ambiente); barrado.');
  }
  if (entrada.length > LIMITE_DA_ENTRADA_DA_GUARDA) {
    return barra('ezproof guard: chamada grande demais para conferir; barrado (falha fechada).');
  }
  let corpo: Record<string, unknown>;
  try {
    corpo = objeto(JSON.parse(entrada));
  } catch {
    return barra('ezproof guard: entrada que não é JSON; barrado (falha fechada).');
  }
  const chamadas = traduzirChamada(ambiente, corpo);
  // Falha fechada: cada chamada precisa trazer o campo que a policy confere; entrada torta não passa por "não casou".
  for (const t of chamadas) {
    const ferramenta = t.tool_name;
    if (typeof ferramenta !== 'string' || ferramenta.length === 0) {
      return barra('ezproof guard: a chamada não diz qual ferramenta é; barrado (falha fechada).');
    }
    const bruta = t.tool_input;
    const campo = campoPrincipalDe(ferramenta);
    const ti = objeto(bruta);
    const torta =
      (campo !== undefined && typeof ti[campo] !== 'string') ||
      (campo === undefined &&
        bruta !== undefined &&
        (typeof bruta !== 'object' || bruta === null || Array.isArray(bruta))) ||
      ((ferramenta === 'Grep' || ferramenta === 'Glob') && ti.path !== undefined && typeof ti.path !== 'string');
    if (torta) {
      const aviso = await registrarRecusa(ctx, 'hook', ferramenta, 'deny', [{ id: 'entrada-invalida' }], ambiente);
      return barra(
        `ezproof guard: a chamada de ${escaparInvisiveis(ferramenta)} não traz a entrada esperada; barrado (falha fechada).`,
        ...(aviso ? [aviso] : []),
      );
    }
  }
  const lida = await lerPolicyDeFerramentas(ctx);
  if ('erro' in lida) {
    const nome = typeof chamadas[0]?.tool_name === 'string' ? chamadas[0].tool_name : 'invalid-name';
    const aviso = await registrarRecusa(ctx, 'hook', nome, 'deny', [{ id: 'policy-invalida' }], ambiente);
    return barra(...lida.erro, ...(aviso ? [aviso] : []));
  }
  const avisos: string[] = [];
  for (const t of chamadas) {
    const ferramenta = t.tool_name as string;
    const cwd = typeof t.cwd === 'string' && t.cwd !== '' ? t.cwd : undefined;
    const d = decidirFerramentaNativa(lida.policy, ferramenta, objeto(t.tool_input), ctx.arquivos.raiz, cwd);
    if (d.efeito === 'allow') continue;
    const msg = mensagemDeRecusa(ferramenta, d);
    if (d.efeito === 'warn') {
      avisos.push(`aviso: ${msg}`);
      continue;
    }
    const aviso = await registrarRecusa(ctx, 'hook', ferramenta, d.efeito, d.regras, ambiente);
    return barra(msg, ...(aviso ? [aviso] : []));
  }
  return { code: 0, output: [], erros: avisos };
}
