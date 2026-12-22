// Policy por parâmetro de ferramenta MCP (ADR-0044): arquivo próprio `.harness/mcp-policy.json`, só restritivo, que o
// servidor MCP do ezproof confere antes de cada `tools/call`. Núcleo puro: texto → regras → decisão. Casamento por glob
// sem regex, em duas formas do valor (cru e normalizado), para `..` e `\` não furarem uma regra de caminho.
import { lerJsonSeguro } from '../contratos/json-seguro.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';

export const CAMINHO_DA_POLICY_DE_MCP = '.harness/mcp-policy.json';
const EFEITOS_DE_MCP = ['warn', 'require-approval', 'deny'] as const;
export type EfeitoDeMcp = (typeof EFEITOS_DE_MCP)[number];
const CAMPOS_DO_ARQUIVO = ['mcpPolicyVersion', 'rules'];
const CAMPOS_DA_REGRA = ['id', 'effect', 'tool', 'param', 'patterns', 'except', 'matchMissing', 'reason'];
/** Valor maior que isto não é comparado: a regra que o alcança é aplicada (falha fechada, contra DoS). */
const LIMITE_DO_VALOR = 4096;
const LIMITE_DE_REGRAS = 100;
const LIMITE_DE_PADROES = 50;

export interface RegraDeMcp {
  readonly id: string;
  readonly effect: EfeitoDeMcp;
  /** Nome da ferramenta ou `*`. */
  readonly tool: string;
  readonly param: string;
  readonly patterns: readonly string[];
  readonly except: readonly string[];
  /** Parâmetro ausente conta como valor vazio (para ferramentas que, sem ele, agem sobre tudo). */
  readonly matchMissing: boolean;
  readonly reason: string;
}

export type PolicyDeMcp = readonly RegraDeMcp[];
export type Validacao =
  | { readonly ok: true; readonly policy: PolicyDeMcp }
  | { readonly ok: false; readonly erros: string[] };

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const NOME = /^[A-Za-z0-9_.-]{1,64}$/;

/** Glob com `*` (qualquer trecho) e `?` (um caractere), sem regex: tempo no pior caso proporcional ao produto dos tamanhos, sem retrocesso exponencial. */
export function globCasa(padrao: string, valor: string): boolean {
  let p = 0;
  let v = 0;
  let estrela = -1;
  let marca = 0;
  while (v < valor.length) {
    if (p < padrao.length && (padrao[p] === '?' || padrao[p] === valor[v])) {
      p++;
      v++;
    } else if (p < padrao.length && padrao[p] === '*') {
      estrela = p++;
      marca = v;
    } else if (estrela >= 0) {
      p = estrela + 1;
      v = ++marca;
    } else return false;
  }
  while (p < padrao.length && padrao[p] === '*') p++;
  return p === padrao.length;
}

function lerLista(v: unknown, caminho: string, erros: string[], obrigatoria: boolean): string[] {
  if (v === undefined) {
    if (obrigatoria) erros.push(`${caminho}: obrigatório`);
    return [];
  }
  if (!Array.isArray(v) || v.length === 0 || v.length > LIMITE_DE_PADROES) {
    erros.push(`${caminho}: use uma lista de 1 a ${LIMITE_DE_PADROES} textos`);
    return [];
  }
  const saida: string[] = [];
  v.forEach((p, i) => {
    if (typeof p !== 'string' || p.length === 0 || p.length > 253 || escaparInvisiveis(p) !== p) {
      erros.push(`${caminho}/${i}: texto de 1 a 253 caracteres, sem caractere invisível`);
    } else saida.push(p);
  });
  return saida;
}

/** Valida o arquivo. Falha fechada: qualquer erro recusa o arquivo todo (o servidor então recusa as chamadas). */
export function validarPolicyDeMcp(texto: string): Validacao {
  const lido = lerJsonSeguro(texto, { bytes: 32 * 1024, profundidade: 5 });
  if (!lido.ok) return { ok: false, erros: lido.erros.map((e) => e.mensagem) };
  const raiz = lido.valor;
  if (!ehObjeto(raiz)) return { ok: false, erros: ['o arquivo deve ser um objeto JSON'] };
  const erros: string[] = [];
  for (const k of Object.keys(raiz)) if (!CAMPOS_DO_ARQUIVO.includes(k)) erros.push(`/${k}: campo desconhecido`);
  if (raiz.mcpPolicyVersion !== 0) erros.push('/mcpPolicyVersion: deve ser 0');
  if (!Array.isArray(raiz.rules) || raiz.rules.length > LIMITE_DE_REGRAS) {
    erros.push(`/rules: use uma lista de até ${LIMITE_DE_REGRAS} regras`);
    return { ok: false, erros };
  }
  const regras: RegraDeMcp[] = [];
  const ids = new Set<string>();
  raiz.rules.forEach((r: unknown, i: number) => {
    const c = `/rules/${i}`;
    if (!ehObjeto(r)) {
      erros.push(`${c}: deve ser um objeto`);
      return;
    }
    for (const k of Object.keys(r)) if (!CAMPOS_DA_REGRA.includes(k)) erros.push(`${c}/${k}: campo desconhecido`);
    const id = r.id;
    if (typeof id !== 'string' || !ID.test(id)) erros.push(`${c}/id: use a-z, 0-9 e hífen`);
    else if (ids.has(id)) erros.push(`${c}/id: repetido`);
    else ids.add(id);
    if (!(EFEITOS_DE_MCP as readonly unknown[]).includes(r.effect)) {
      erros.push(`${c}/effect: use ${EFEITOS_DE_MCP.join(', ')} (não existe "permitir": a policy só restringe)`);
    }
    if (typeof r.tool !== 'string' || !(r.tool === '*' || NOME.test(r.tool)))
      erros.push(`${c}/tool: nome da ferramenta ou *`);
    if (typeof r.param !== 'string' || !NOME.test(r.param)) erros.push(`${c}/param: nome do parâmetro`);
    if (typeof r.reason !== 'string' || r.reason.length === 0 || r.reason.length > 200) {
      erros.push(`${c}/reason: de 1 a 200 caracteres`);
    }
    if (r.matchMissing !== undefined && typeof r.matchMissing !== 'boolean')
      erros.push(`${c}/matchMissing: true ou false`);
    const patterns = lerLista(r.patterns, `${c}/patterns`, erros, true);
    const except = lerLista(r.except, `${c}/except`, erros, false);
    if (erros.length === 0) {
      regras.push({
        id: id as string,
        effect: r.effect as EfeitoDeMcp,
        tool: r.tool as string,
        param: r.param as string,
        patterns,
        except,
        matchMissing: r.matchMissing === true,
        reason: r.reason as string,
      });
    }
  });
  return erros.length > 0 ? { ok: false, erros } : { ok: true, policy: regras };
}

/**
 * Forma normalizada de um valor de caminho: Unicode NFC, minúsculas, `\` vira `/`, some `./` e `//`, `a/../b` resolve
 * (`..` que sobra fica) e ponto ou espaço no fim de cada trecho cai (o Windows trata `segredo./` como `segredo/`).
 */
export function normalizarValor(v: string): string {
  const partes: string[] = [];
  for (const bruta of v.normalize('NFC').toLowerCase().replaceAll('\\', '/').split('/')) {
    const parte = bruta === '..' ? bruta : bruta.replace(/[. ]+$/u, '');
    if (parte === '' || parte === '.') continue;
    if (parte === '..' && partes.length > 0 && partes[partes.length - 1] !== '..') partes.pop();
    else partes.push(parte);
  }
  return partes.join('/');
}

export interface DecisaoDeMcp {
  readonly efeito: EfeitoDeMcp | 'allow';
  readonly regras: readonly RegraDeMcp[];
}

const ORDEM: Readonly<Record<EfeitoDeMcp, number>> = { warn: 1, 'require-approval': 2, deny: 3 };

/** Decide uma chamada. O efeito mais forte entre as regras que casam vence; nenhuma regra afrouxa outra. */
export function decidirChamadaDeMcp(
  policy: PolicyDeMcp,
  ferramenta: string,
  args: Record<string, unknown>,
  opcoes: { readonly limiteDoValor?: number } = {},
): DecisaoDeMcp {
  const limite = opcoes.limiteDoValor ?? LIMITE_DO_VALOR;
  const casadas: RegraDeMcp[] = [];
  for (const regra of policy) {
    if (regra.tool !== '*' && regra.tool !== ferramenta) continue;
    const bruto = args[regra.param];
    const ausente = bruto === undefined || bruto === null;
    if (ausente && !regra.matchMissing) continue;
    if (!ausente && typeof bruto !== 'string' && typeof bruto !== 'number' && typeof bruto !== 'boolean') continue;
    const texto = ausente ? '' : String(bruto);
    // Valor enorme não é comparado (DoS): a regra que o alcança vale, mesmo que o valor não a casasse.
    if (texto.length > limite) {
      casadas.push(regra);
      continue;
    }
    const normal = normalizarValor(texto);
    // Casa se a forma crua ou a normalizada (sem caixa) casar; a exceção só salva se AS DUAS estiverem nela.
    const em = (padroes: readonly string[], valor: string, minusculo: boolean) =>
      padroes.some((p) => globCasa(minusculo ? p.toLowerCase() : p, valor));
    const casa = em(regra.patterns, texto, false) || em(regra.patterns, normal, true);
    const salvo = regra.except.length > 0 && em(regra.except, texto, false) && em(regra.except, normal, true);
    if (casa && !salvo) casadas.push(regra);
  }
  if (casadas.length === 0) return { efeito: 'allow', regras: [] };
  const efeito = casadas.reduce<EfeitoDeMcp>((m, r) => (ORDEM[r.effect] > ORDEM[m] ? r.effect : m), 'warn');
  return { efeito, regras: casadas };
}

export function explicarDecisaoDeMcp(ferramenta: string, d: DecisaoDeMcp): string {
  const quais = d.regras.map((r) => `${r.id} (${escaparInvisiveis(r.reason)})`).join('; ');
  return `${escaparInvisiveis(ferramenta)}: ${d.efeito} pela policy de MCP em ${CAMINHO_DA_POLICY_DE_MCP}: ${quais}`;
}
