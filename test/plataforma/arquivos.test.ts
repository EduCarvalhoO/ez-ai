import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { criarArquivos } from '../../src/plataforma/index.js';

let base: string;
let projeto: string;
let fora: string;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'ezproof-arq-'));
  projeto = join(base, 'project');
  fora = join(base, 'fora');
  mkdirSync(projeto);
  mkdirSync(fora);
  writeFileSync(join(fora, 'segredo.txt'), 'x');
});

afterEach(() => rmSync(base, { recursive: true, force: true }));

// Junction de pasta não exige privilégio no Windows; nos outros SOs vira symlink. Sem permissão, o teste se dispensa.
function ligar(alvo: string, caminho: string): boolean {
  try {
    symlinkSync(alvo, caminho, 'junction');
    return true;
  } catch {
    return false;
  }
}

describe('criarArquivos', () => {
  it('grava, lê, lista e confere existência dentro da raiz', async () => {
    const f = await criarArquivos(projeto);
    await f.gravar('.harness/config.json', '{}');
    await f.gravar('a/b/c.md', 'oi');
    expect(await f.read('a/b/c.md')).toBe('oi');
    expect(await f.existe('a/b/c.md')).toBe(true);
    expect(await f.existe('nada.md')).toBe(false);
    expect(await f.listar('')).toEqual(['.harness/ezproof.yaml', 'a/b/c.md']);
    expect(await f.listar('a')).toEqual(['a/b/c.md']);
    expect(await f.listar('inexistente')).toEqual([]);
  });

  it.each(['../fora/x', '/etc/x', 'a/../../x', 'C:/x', 'a\\b'])('recusa o caminho %s', async (c) => {
    const f = await criarArquivos(projeto);
    await expect(f.gravar(c, 'x')).rejects.toThrow(/fora do escopo/);
    await expect(f.read(c)).rejects.toThrow(/fora do escopo/);
  });

  it('recusa raiz inexistente', async () => {
    await expect(criarArquivos(join(base, 'nao-existe'))).rejects.toThrow(/não existe/);
  });

  it('recusa escrever e ler através de junction que sai da raiz', async () => {
    if (!ligar(fora, join(projeto, 'atalho'))) return;
    const f = await criarArquivos(projeto);
    await expect(f.gravar('atalho/novo.txt', 'x')).rejects.toThrow(/link simbólico/);
    await expect(f.read('atalho/segredo.txt')).rejects.toThrow(/link simbólico/);
  });

  it('recusa listar pasta com link simbólico', async () => {
    if (!ligar(fora, join(projeto, 'atalho'))) return;
    const f = await criarArquivos(projeto);
    await expect(f.listar('')).rejects.toThrow(/link simbólico/);
  });

  it('recusa raiz que é link simbólico', async () => {
    if (!ligar(fora, join(base, 'raiz-link'))) return;
    await expect(criarArquivos(join(base, 'raiz-link'))).rejects.toThrow(/não existe ou não é uma pasta/);
  });

  it('recusa arquivo acima do limite de tamanho', async () => {
    const f = await criarArquivos(projeto);
    await expect(f.gravar('grande.txt', 'a'.repeat(8 * 1024 * 1024 + 1))).rejects.toThrow(/passa de/);
    writeFileSync(join(projeto, 'grande.bin'), Buffer.alloc(8 * 1024 * 1024 + 1));
    await expect(f.read('grande.bin')).rejects.toThrow(/passa de/);
  });
});

describe('endurecimento da porta de arquivos (Sprint 30)', () => {
  it('acrescentar só soma ao fim, cria a pasta e recusa link', async () => {
    const f = await criarArquivos(projeto);
    await f.acrescentar('.harness/audit/2026-12.jsonl', 'a\n');
    await f.acrescentar('.harness/audit/2026-12.jsonl', 'b\n');
    expect(await f.read('.harness/audit/2026-12.jsonl')).toBe('a\nb\n');
    if (ligar(fora, join(projeto, 'link'))) await expect(f.acrescentar('link/x.jsonl', 'x')).rejects.toThrow();
  });
  it('listar com aoPular pula link em vez de recusar a árvore; sem ele continua recusando', async () => {
    mkdirSync(join(projeto, 'docs'));
    writeFileSync(join(projeto, 'docs', 'a.md'), 'oi');
    if (!ligar(fora, join(projeto, 'docs', 'atalho'))) return;
    const f = await criarArquivos(projeto);
    await expect(f.listar('docs')).rejects.toThrow(/link/);
    const pulados: string[] = [];
    expect(await f.listar('docs', { aoPular: (c) => pulados.push(c) })).toEqual(['docs/a.md']);
    expect(pulados).toEqual(['docs/atalho']);
  });
  it.skipIf(process.platform === 'win32')('read recusa FIFO sem travar (B4)', async () => {
    const { execFileSync } = await import('node:child_process');
    execFileSync('mkfifo', [join(projeto, 'cano')]);
    const f = await criarArquivos(projeto);
    await expect(f.read('cano')).rejects.toThrow(/não é arquivo comum/);
  });
});
