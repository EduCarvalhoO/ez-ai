// Leitura segura de YAML da configuração (ADR-0058). O núcleo valida objetos com os mesmos JSON Schemas de sempre; o
// YAML é só a forma em disco. Nada de âncoras expandidas, chave duplicada, tags fora do esquema "core" nem `__proto__`.
import { isNode, parseDocument, visit } from 'yaml';

/** Tamanho máximo aceito de um YAML de configuração (o mesmo teto de leitura de texto das demais portas). */
export const LIMITE_DO_YAML = 128 * 1024;

const OPCOES = { schema: 'core', version: '1.2', maxAliasCount: 0, uniqueKeys: true, strict: true } as const;
const CHAVES_PERIGOSAS = new Set(['__proto__', 'constructor', 'prototype']);

export class ErroDeYaml extends Error {}

function conferirChaves(valor: unknown, caminho: string, profundidade: number): void {
  if (profundidade > 64) throw new ErroDeYaml(`${caminho}: aninhamento profundo demais`);
  if (Array.isArray(valor)) {
    for (const [i, v] of valor.entries()) conferirChaves(v, `${caminho}[${i}]`, profundidade + 1);
  } else if (typeof valor === 'object' && valor !== null) {
    for (const [k, v] of Object.entries(valor)) {
      if (CHAVES_PERIGOSAS.has(k)) throw new ErroDeYaml(`${caminho}: chave "${k}" não é aceita`);
      conferirChaves(v, `${caminho}.${k}`, profundidade + 1);
    }
  }
}

/** Lê um YAML e devolve o objeto; documento vazio vale `{}`. Lança `ErroDeYaml` com a linha do problema. */
export function lerYaml(texto: string, nome: string): Record<string, unknown> {
  if (texto.length > LIMITE_DO_YAML) throw new ErroDeYaml(`${nome}: arquivo grande demais`);
  let valor: unknown;
  try {
    const doc = parseDocument(texto, OPCOES);
    if (doc.errors.length > 0) {
      const e = doc.errors[0];
      throw new ErroDeYaml(`${nome}: ${e?.message.split('\n')[0] ?? 'YAML inválido'}`);
    }
    if (doc.warnings.length > 0)
      throw new ErroDeYaml(`${nome}: ${doc.warnings[0]?.message.split('\n')[0] ?? 'aviso do YAML'}`);
    // Tag explícita (`!!omap`, `!!set`, `!foo`) faz o YAML significar uma coisa para quem revisa e outra para o ezproof.
    visit(doc, {
      Node(_chave, no) {
        if (isNode(no) && no.tag !== undefined) throw new ErroDeYaml(`${nome}: tag explícita "${no.tag}" não é aceita`);
      },
    });
    valor = doc.toJS({ maxAliasCount: 0 });
  } catch (erro: unknown) {
    if (erro instanceof ErroDeYaml) throw erro;
    throw new ErroDeYaml(`${nome}: ${erro instanceof Error ? (erro.message.split('\n')[0] ?? '') : 'YAML inválido'}`);
  }
  if (valor === null || valor === undefined) return {};
  if (typeof valor !== 'object' || Array.isArray(valor)) throw new ErroDeYaml(`${nome}: a raiz precisa ser um mapa`);
  conferirChaves(valor, nome, 0);
  return valor as Record<string, unknown>;
}
