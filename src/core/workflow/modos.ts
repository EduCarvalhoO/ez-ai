// Modos do workflow (ADR-0043): leve, médio e complexo. O agente sugere o modo pela complexidade do pedido e explica
// o porquê; quem decide é a pessoa. Os gates G1, G2 e G3 valem nos três modos; o modo só liga ou desliga as etapas
// opcionais (E0, E2, E5) e orienta o uso de subagentes. Função pura: sem I/O, sem rede, sem modelo.
import type { MODOS_DE_WORKFLOW } from '../auditoria/schema.js';
import type { EtapaDesligavel } from './motor.js';

export type ModoDeWorkflow = (typeof MODOS_DE_WORKFLOW)[number];

export interface DefinicaoDoModo {
  /** Etapas opcionais que o modo desliga (G0 sai junto com a E2). */
  readonly disabledSteps: readonly EtapaDesligavel[];
  readonly resumo: string;
  /** Orientação de custo ao agente: quando usar subagente. */
  readonly subagentes: string;
}

export const DEFINICAO_DOS_MODOS: Readonly<Record<ModoDeWorkflow, DefinicaoDoModo>> = {
  light: {
    disabledSteps: ['E0', 'E2', 'E5'],
    resumo:
      'ficha curta (objetivo, critério e teste), G1, execução com testes, G2 e revisão rápida (E4), G3; sem base do projeto, sem revisão de documentação, sem entrega formal',
    subagentes: 'nenhum: o próprio agente executa e confere; o revisor só roda se a pessoa pedir',
  },
  medium: {
    disabledSteps: ['E0', 'E2'],
    resumo: 'ficha com critérios de aceite, G1, execução com testes, G2, E4, entrega com registro (E5) e G3',
    subagentes: 'um revisor independente na E4; outros subagentes só para leituras grandes',
  },
  complex: {
    disabledSteps: [],
    resumo:
      'todas as etapas: base do projeto, ficha e documentação, revisão da documentação, execução, revisão e entrega',
    subagentes: 'arquiteto, implementador e revisor; segurança quando a mudança for sensível',
  },
};

export const MODO_PADRAO: ModoDeWorkflow = 'complex';

export const ehModo = (v: unknown): v is ModoDeWorkflow => v === 'light' || v === 'medium' || v === 'complex';

export interface Sugestao {
  readonly mode: ModoDeWorkflow;
  readonly reasons: readonly string[];
}

// Termos que empurram para o complexo: mexem em segurança, contrato público, dados ou processo de entrega.
const SENSIVEL =
  /\b(seguran[cç]a|security|policy|pol[ií]tica|permiss[aã]o|permission|autentica|auth|token|segredo|secret|credencia|assinatura|sigstore|migra[cç][aã]o|migration|schema|contrato|adr|arquitetura|architecture|release|publica[cç][aã]o|ci\b|pipeline|depend[eê]ncia|dependency|criptograf|mcp|hook)\w*/i;
// Termos que indicam escopo pequeno e local.
const PEQUENO =
  /\b(typo|erro de digita[cç][aã]o|renomear|rename|texto|mensagem|readme|coment[aá]rio|cor|label|r[oó]tulo|link|ajuste (pequeno|simples)|pequen[oa]|simples|trivial|uma linha|1 linha|corrigir (o )?nome)\b/i;
// Termos que indicam alcance amplo.
const AMPLO =
  /\b(refator|refactor|v[aá]rios|v[aá]rias|todos os|todas as|m[uú]ltiplos|m[oó]dulos|sistema|redesenh|reescrev|novo (comando|m[oó]dulo|pacote|workflow)|integra[cç][aã]o|end-to-end|ponta a ponta)\w*/i;

/** Sugere o modo pelo texto do pedido. Determinístico; a pessoa pode discordar e escolher outro. */
export function sugerirModo(pedido: string): Sugestao {
  const texto = pedido.trim();
  const razoes: string[] = [];
  const palavras = texto.length === 0 ? 0 : texto.split(/\s+/).length;
  const itens = (texto.match(/^\s*(?:[-*]|\d+[.)])\s+/gm) ?? []).length;
  const sensivel = SENSIVEL.exec(texto);
  const amplo = AMPLO.exec(texto);
  const pequeno = PEQUENO.exec(texto);

  if (sensivel) {
    razoes.push(
      `o pedido toca em área sensível ("${sensivel[0].trim()}"): exige revisão de documentação e, se couber, de segurança`,
    );
    return { mode: 'complex', reasons: razoes };
  }
  let pontos = 0;
  if (amplo) {
    pontos += 2;
    razoes.push(`o alcance parece amplo ("${amplo[0].trim()}")`);
  }
  if (itens >= 4) {
    pontos += 2;
    razoes.push(`o pedido lista ${itens} itens`);
  } else if (itens >= 2) {
    pontos += 1;
    razoes.push(`o pedido lista ${itens} itens`);
  }
  if (palavras > 120) {
    pontos += 2;
    razoes.push(`o pedido é longo (${palavras} palavras)`);
  } else if (palavras > 40) {
    pontos += 1;
    razoes.push(`o pedido tem ${palavras} palavras`);
  }
  if (pequeno && pontos === 0) {
    razoes.push(`o pedido parece pequeno e local ("${pequeno[0].trim()}")`);
    return { mode: 'light', reasons: razoes };
  }
  if (pontos >= 4) return { mode: 'complex', reasons: razoes };
  if (pontos >= 1) return { mode: 'medium', reasons: razoes };
  if (palavras <= 25) {
    razoes.push(`o pedido é curto (${palavras} palavras) e sem sinal de risco`);
    return { mode: 'light', reasons: razoes };
  }
  razoes.push('sem sinal de risco, mas com contexto suficiente para uma ficha com critérios de aceite');
  return { mode: 'medium', reasons: razoes };
}

/** Configuração efetiva: o modo só acrescenta etapas desligadas, nunca religa o que o projeto desligou. */
export function aplicarModo<T extends { readonly disabledSteps: readonly EtapaDesligavel[] }>(
  cfg: T,
  modo: ModoDeWorkflow,
): T {
  const extras = DEFINICAO_DOS_MODOS[modo].disabledSteps;
  const juntas = [...cfg.disabledSteps];
  for (const e of extras) if (!juntas.includes(e)) juntas.push(e);
  return { ...cfg, disabledSteps: juntas };
}
