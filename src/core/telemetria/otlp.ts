// Conversão dos eventos de auditoria em spans OTLP/HTTP JSON (ADR-0029). Pura: sem I/O e sem rede.
// Privacidade por lista branca: só campos escolhidos viram atributo (nunca o ator, que é e-mail ou nome do Git, nem
// `dados` inteiro). Todo texto passa por `redigirSegredos`, e o payload final ainda é varrido por `procurarSegredos`.
import { createHash } from 'node:crypto';
import type { EventoDeAuditoria } from '../auditoria/evento.js';
import { redigirSegredos } from '../auditoria/segredos.js';

type Valor = { stringValue: string } | { intValue: string } | { boolValue: boolean };
export interface Atributo {
  readonly key: string;
  readonly value: Valor;
}
export interface SpanOtlp {
  readonly traceId: string;
  readonly spanId: string;
  readonly name: string;
  readonly kind: 1;
  readonly startTimeUnixNano: string;
  readonly endTimeUnixNano: string;
  readonly attributes: readonly Atributo[];
  readonly status: { readonly code: 0 | 1 | 2 };
}
export interface PayloadOtlp {
  readonly resourceSpans: readonly {
    readonly resource: { readonly attributes: readonly Atributo[] };
    readonly scopeSpans: readonly { readonly scope: { readonly name: string }; readonly spans: readonly SpanOtlp[] }[];
  }[];
}

type Json = Record<string, unknown>;

const txt = (key: string, v: unknown): Atributo[] =>
  typeof v === 'string' ? [{ key, value: { stringValue: redigirSegredos(v) } }] : [];
const num = (key: string, v: unknown): Atributo[] =>
  typeof v === 'number' && Number.isFinite(v) ? [{ key, value: { intValue: String(Math.trunc(v)) } }] : [];
const bool = (key: string, v: unknown): Atributo[] =>
  typeof v === 'boolean' ? [{ key, value: { boolValue: v } }] : [];

const hex = (texto: string, tamanho: number): string =>
  createHash('sha256').update(texto, 'utf8').digest('hex').slice(0, tamanho);

const nano = (iso: string): string => {
  const ms = Date.parse(iso);
  return String(BigInt(Number.isFinite(ms) ? ms : 0) * 1_000_000n);
};

function atributosDe(e: EventoDeAuditoria): Atributo[] {
  const d = e.data as Json;
  const comuns = [
    ...txt('harness.evento.tipo', e.type),
    ...txt('harness.resultado', e.result),
    ...txt('harness.motivo', e.reasonCode),
    ...txt('harness.ator.tipo', e.actor.type),
    ...num('harness.evento.seq', e.seq),
  ];
  if (e.type === 'operation') {
    return [
      ...comuns,
      ...txt('harness.comando', d.command),
      ...bool('harness.dry_run', d.dryRun),
      ...num('harness.pacotes', Array.isArray(d.packages) ? d.packages.length : undefined),
    ];
  }
  if (e.type === 'verification') {
    return [
      ...comuns,
      ...txt('harness.verificacao.nome', d.name),
      ...txt('harness.verificacao.nivel', d.level),
      ...num('harness.verificacao.codigo_de_saida', d.exitCode),
      ...num('harness.verificacao.duracao_ms', d.durationMs),
    ];
  }
  if (e.type === 'step') {
    const c = (d.usage ?? {}) as Json;
    return [
      ...comuns,
      ...txt('harness.item', d.item),
      ...txt('harness.etapa', d.step),
      ...txt('harness.agente', d.agent),
      ...num('harness.ciclo', d.cycle),
      ...num('harness.rodada', d.round),
      ...txt('harness.consumo.fonte', c.source),
      ...txt('harness.consumo.agente', c.agent),
      ...txt('gen_ai.request.model', c.model),
      ...num('gen_ai.usage.input_tokens', c.inputTokens),
      ...num('gen_ai.usage.output_tokens', c.outputTokens),
      ...num('harness.tokens.cache_leitura', c.cacheReadTokens),
      ...num('harness.tokens.cache_escrita', c.cacheWriteTokens),
      ...num('harness.custo_micro_usd', c.costMicroUsd),
      ...txt('harness.custo.fonte', c.costSource),
    ];
  }
  return comuns;
}

/** Um evento vira um span; eventos de etapa do mesmo item dividem o trace (a visão por workflow/etapa). */
export function eventoParaSpan(e: EventoDeAuditoria): SpanOtlp {
  const d = e.data as Json;
  const etapa = e.type === 'step';
  const inicio = etapa && typeof d.start === 'string' ? d.start : e.at;
  const fim = etapa && typeof d.end === 'string' ? d.end : e.at;
  const nome = etapa ? `etapa ${String(d.step)}` : e.type;
  return {
    traceId: hex(etapa ? `etapa:${String(d.item)}` : `evento:${e.hash}`, 32),
    spanId: hex(`span:${e.hash}`, 16),
    name: redigirSegredos(nome),
    kind: 1,
    startTimeUnixNano: nano(inicio),
    endTimeUnixNano: nano(fim),
    attributes: atributosDe(e),
    status: {
      code: e.result === 'failed' ? 2 : e.result === 'executed' || e.result === 'verified' ? 1 : 0,
    },
  };
}

/** Monta o corpo de uma requisição OTLP `/v1/traces` com os eventos dados. */
export function montarPayloadOtlp(eventos: readonly EventoDeAuditoria[], versaoDoHarness: string): PayloadOtlp {
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: 'ezproof' } },
            { key: 'service.version', value: { stringValue: redigirSegredos(versaoDoHarness) } },
          ],
        },
        scopeSpans: [{ scope: { name: 'ezproof/auditoria' }, spans: eventos.map(eventoParaSpan) }],
      },
    ],
  };
}
