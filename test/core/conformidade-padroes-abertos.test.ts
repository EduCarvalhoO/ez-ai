import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Contexto, responderMcp } from '../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';

// Conformidade com os formatos abertos (Sprint 23, passo 10): Agent Skills (SKILL.md com name e description) e MCP
// (JSON-RPC 2.0 com initialize, tools/list e erro para método desconhecido).

function skillsDosPacotes(): { pasta: string; texto: string }[] {
  const saida: { pasta: string; texto: string }[] = [];
  for (const pacote of readdirSync('packages')) {
    const base = join('packages', pacote, 'skills');
    let skills: string[] = [];
    try {
      skills = readdirSync(base);
    } catch {
      continue;
    }
    for (const s of skills) saida.push({ pasta: s, texto: readFileSync(join(base, s, 'SKILL.md'), 'utf8') });
  }
  return saida;
}

describe('Agent Skills: SKILL.md dos pacotes', () => {
  const skills = skillsDosPacotes();
  it('existem skills para conferir', () => expect(skills.length).toBeGreaterThan(0));
  for (const { pasta, texto } of skills) {
    it(`${pasta}: name igual à pasta, minúsculas com hífen, description até 1024 caracteres`, () => {
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(texto)?.[1] ?? '';
      const name = /^name:\s*(.+)$/m.exec(fm)?.[1]?.trim();
      const desc = /^description:\s*(.+)$/m.exec(fm)?.[1]?.trim() ?? '';
      expect(name).toBe(pasta);
      expect(name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect((name ?? '').length).toBeLessThanOrEqual(64);
      expect(desc.length).toBeGreaterThan(0);
      expect(desc.length).toBeLessThanOrEqual(1024);
    });
  }
});

describe('MCP: servidor do ezproof', () => {
  const ctx = (): Contexto => ({
    arquivos: arquivosEmMemoria({}),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  });
  it('cada ferramenta tem name, description e inputSchema de objeto', async () => {
    const r = (await responderMcp(ctx(), '{"jsonrpc":"2.0","id":1,"method":"tools/list"}', 'ezproof')) as {
      jsonrpc: string;
      result: { tools: { name: string; description: string; inputSchema: { type: string } }[] };
    };
    expect(r.jsonrpc).toBe('2.0');
    for (const t of r.result.tools) {
      expect(t.name).toMatch(/^[a-z_]+$/);
      expect(t.description.length).toBeGreaterThan(10);
      expect(t.inputSchema.type).toBe('object');
    }
    expect(new Set(r.result.tools.map((t) => t.name)).size).toBe(r.result.tools.length);
  });
  it('método desconhecido devolve o erro -32601 com o id', async () => {
    const r = (await responderMcp(ctx(), '{"jsonrpc":"2.0","id":7,"method":"nao/existe"}', 'ezproof')) as {
      id: number;
      error: { code: number };
    };
    expect(r).toMatchObject({ id: 7, error: { code: -32601 } });
  });
});
