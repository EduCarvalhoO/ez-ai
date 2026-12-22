import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gravarConsumoDoTranscript } from '../../src/cli/consumo.js';
import type { Contexto } from '../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';

const ctx = (): Contexto => ({
  arquivos: arquivosEmMemoria({}),
  git: gitEmMemoria({}),
  relogio: relogioFixo(),
  identity: identidadeFixa(),
  harness: '0.0.0',
  tipoDeAtor: 'human',
});
// Pasta própria dentro de .tmp/ (ignorado pelo Git): sem caminho previsível no diretório temporário do sistema.
const pastaDeTeste = (): string => {
  const pasta = join('.tmp', `ez-usage-${randomUUID()}`);
  mkdirSync(pasta, { recursive: true });
  return pasta;
};
const transcript = (conteudo: string): string => {
  const pasta = pastaDeTeste();
  const arquivo = join(pasta, 'sessao.jsonl');
  writeFileSync(arquivo, conteudo);
  return arquivo;
};
const LINHA = JSON.stringify({
  message: { id: 'm1', model: 'claude-sonnet-5-5', usage: { input_tokens: 5, output_tokens: 7 } },
});

describe('ezproof usage', () => {
  it('grava o consumo medido em .harness/usage/<nome>.json', async () => {
    const c = ctx();
    const r = await gravarConsumoDoTranscript(c, transcript(LINHA), undefined, false);
    expect(r.code).toBe(0);
    const json = JSON.parse(await c.arquivos.read('.harness/usage/sessao.json'));
    expect(json).toMatchObject({ source: 'measured-by-environment', inputTokens: 5, outputTokens: 7 });
  });

  it('--dry-run não grava; --output fora do projeto, arquivo ausente e transcript sem consumo são recusados', async () => {
    const c = ctx();
    expect((await gravarConsumoDoTranscript(c, transcript(LINHA), undefined, true)).output[0]).toContain('dry-run');
    expect(await c.arquivos.existe('.harness/usage/sessao.json')).toBe(false);
    expect((await gravarConsumoDoTranscript(c, transcript(LINHA), '../fora.json', false)).code).toBe(1);
    expect((await gravarConsumoDoTranscript(c, join(pastaDeTeste(), 'nao-existe.jsonl'), undefined, false)).code).toBe(
      1,
    );
    const vazio = await gravarConsumoDoTranscript(c, transcript('{"message":{"id":"x"}}'), undefined, false);
    expect(vazio.erros[0]).toContain('nenhum consumo');
    expect((await gravarConsumoDoTranscript(c, undefined, undefined, false)).erros[0]).toContain('uso:');
  });
});

describe('ezproof usage: destino fixo', () => {
  it('recusa --output fora de .harness/usage/*.json (hooks, settings, log, pacotes)', async () => {
    const c = ctx();
    const t = transcript(LINHA);
    for (const destino of [
      '.githooks/commit-msg',
      '.claude/settings.json',
      '.harness/audit/2026-12.jsonl',
      '.harness/packages/x/a.json',
      'package.json',
    ]) {
      const r = await gravarConsumoDoTranscript(c, t, destino, false);
      expect(r.code, destino).toBe(1);
    }
  });
});
