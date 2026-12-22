import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { criarArquivos, criarGit } from '../../src/plataforma/index.js';

let pasta: string;
beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'ezproof-atomico-'));
});
afterEach(() => rmSync(pasta, { recursive: true, force: true }));

describe('gravação atômica (A2)', () => {
  it('troca o conteúdo sem deixar temporário', async () => {
    const arquivos = await criarArquivos(pasta);
    await arquivos.gravar('a/b.txt', 'um');
    await arquivos.gravar('a/b.txt', 'dois');
    expect(readFileSync(join(pasta, 'a', 'b.txt'), 'utf8')).toBe('dois');
    expect(readdirSync(join(pasta, 'a'))).toEqual(['b.txt']);
  });

  it('falha ao gravar mantém o arquivo antigo e não deixa sobra', async () => {
    const arquivos = await criarArquivos(pasta);
    await arquivos.gravar('a.txt', 'antigo');
    await expect(arquivos.gravar('a.txt', 'x'.repeat(8 * 1024 * 1024 + 1))).rejects.toThrow(/passa de/);
    expect(readFileSync(join(pasta, 'a.txt'), 'utf8')).toBe('antigo');
    expect(readdirSync(pasta)).toEqual(['a.txt']);
  });

  it('listar ignora sobra de gravação interrompida', async () => {
    const arquivos = await criarArquivos(pasta);
    await arquivos.gravar('p/a.md', 'a');
    writeFileSync(join(pasta, 'p', 'a.md.ez-tmp-abc123abc123'), 'meio');
    writeFileSync(join(pasta, 'p', 'b.ez-tmp-nota.md'), 'legítimo');
    expect(await arquivos.listar('p')).toEqual(['p/a.md', 'p/b.ez-tmp-nota.md']);
  });

  it('criarExclusivo: só o primeiro vence', async () => {
    const arquivos = await criarArquivos(pasta);
    const tentativas = await Promise.all(
      Array.from({ length: 8 }, (_, i) => arquivos.criarExclusivo('t/trava', `${i}`)),
    );
    expect(tentativas.filter(Boolean)).toHaveLength(1);
    expect(await arquivos.criarExclusivo('t/trava', 'outro')).toBe(false);
  });
});

describe('texto UTF-8 estrito (A3)', () => {
  it('a porta de arquivos recusa bytes que não são UTF-8', async () => {
    mkdirSync(join(pasta, 'p'));
    writeFileSync(join(pasta, 'p', 'bin.md'), Buffer.from([0x61, 0xff, 0xfe, 0x62]));
    writeFileSync(join(pasta, 'p', 'ok.md'), 'ação');
    const arquivos = await criarArquivos(pasta);
    await expect(arquivos.read('p/bin.md')).rejects.toThrow(/UTF-8/);
    expect(await arquivos.read('p/ok.md')).toBe('ação');
  });

  it('o Git recusa blob que não é UTF-8, em vez de trocar bytes por U+FFFD', async () => {
    const nul = '\0';
    const sha = 'a'.repeat(40);
    const git = criarGit(async (args, _cwd, binario) => {
      if (args[0] === 'ls-tree') return `100644 blob ${'c'.repeat(40)} 5\tbin.md${nul}`;
      if (args[0] === 'cat-file') return binario ? `${'c'.repeat(40)} blob 5\n\xff\xfeabc\n` : 'texto';
      return '';
    });
    await expect(git.lerArquivos('https://github.com/dono/repo', sha)).rejects.toThrow(/UTF-8/);
  });

  it('o Git aceita texto UTF-8 com acentos lido em bytes', async () => {
    const sha = 'a'.repeat(40);
    const git = criarGit(async (args, _cwd, binario) => {
      if (args[0] === 'ls-tree') return `100644 blob ${'c'.repeat(40)} 6\ta.md\0`;
      if (args[0] === 'cat-file') {
        return binario ? `${'c'.repeat(40)} blob 6\n${Buffer.from('ação', 'utf8').toString('latin1')}\n` : 'x';
      }
      return '';
    });
    const lidos = await git.lerArquivos('https://github.com/dono/repo', sha);
    expect(lidos.get('a.md')).toBe('ação');
  });
});

describe('troca de pasta, cópia fiel e remoção de pasta (ADR-0042)', () => {
  it('trocarPasta põe a pasta nova no lugar da antiga sem deixar sobra', async () => {
    const arquivos = await criarArquivos(pasta);
    await arquivos.gravar('p/pac/velho.md', 'v');
    await arquivos.gravar('p/pac/comum.md', 'antes');
    await arquivos.gravar('p/pac.ez-new-0123456789ab/comum.md', 'depois');
    await arquivos.gravar('p/pac.ez-new-0123456789ab/novo.md', 'n');
    await arquivos.trocarPasta('p/pac.ez-new-0123456789ab', 'p/pac');
    expect(await arquivos.listar('p')).toEqual(['p/pac/comum.md', 'p/pac/novo.md']);
    expect(readFileSync(join(pasta, 'p', 'pac', 'comum.md'), 'utf8')).toBe('depois');
    expect(readdirSync(join(pasta, 'p'))).toEqual(['pac']);
  });

  it('trocarPasta sem destino só renomeia', async () => {
    const arquivos = await criarArquivos(pasta);
    await arquivos.gravar('p/pac.ez-new-0123456789ab/a.md', 'a');
    await arquivos.trocarPasta('p/pac.ez-new-0123456789ab', 'p/pac');
    expect(await arquivos.listar('p')).toEqual(['p/pac/a.md']);
  });

  it('listar ignora pasta preparada ou antiga', async () => {
    const arquivos = await criarArquivos(pasta);
    await arquivos.gravar('p/a.md', 'a');
    await arquivos.gravar('p/pac.ez-new-0123456789ab/x.md', 'x');
    await arquivos.gravar('p/pac.ez-old-0123456789ab/y.md', 'y');
    expect(await arquivos.listar('p')).toEqual(['p/a.md']);
  });

  it('removerPasta apaga a pasta inteira e ignora o que não existe', async () => {
    const arquivos = await criarArquivos(pasta);
    await arquivos.gravar('p/x/a.md', 'a');
    await arquivos.removerPasta('p/x');
    await arquivos.removerPasta('p/nao-existe');
    expect(await arquivos.listar('p')).toEqual([]);
  });

  it('copiar guarda os bytes exatos, mesmo os que não são UTF-8, e devolve o hash', async () => {
    mkdirSync(join(pasta, 'p'));
    const bytes = Buffer.from([0x61, 0xff, 0xfe, 0x62]);
    writeFileSync(join(pasta, 'p', 'bin.jsonl'), bytes);
    const arquivos = await criarArquivos(pasta);
    const r = await arquivos.copiar('p/bin.jsonl', 'selo/bin.jsonl');
    expect(r).toEqual({ bytes: 4, sha256: createHash('sha256').update(bytes).digest('hex') });
    expect(readFileSync(join(pasta, 'selo', 'bin.jsonl')).equals(bytes)).toBe(true);
  });
});
