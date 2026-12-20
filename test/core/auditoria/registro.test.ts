import { describe, expect, it, vi } from 'vitest';
import { BYTES_POR_ARQUIVO_DO_LOG, lerAuditoria, registrarEvento } from '../../../src/core/index.js';
import { arquivosEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

function contexto(iso?: string, arquivos = arquivosEmMemoria()) {
  return {
    arquivos,
    relogio: relogioFixo(iso),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human' as const,
  };
}

const operacao = {
  type: 'operation' as const,
  result: 'executed' as const,
  data: { command: 'list', dryRun: false, packages: [] },
};

describe('registrarEvento', () => {
  it('grava a primeira linha com seq 1 e o .gitignore do log', async () => {
    const c = contexto();
    const e = await registrarEvento(c, operacao);
    expect(e.seq).toBe(1);
    expect(e.previous).toBeNull();
    expect(c.arquivos.mapa.get('.harness/audit/.gitignore')).toBe('*\n');
    expect(c.arquivos.mapa.get('.harness/audit/2026-11.jsonl')?.split('\n')).toHaveLength(2);
  });

  it('encadeia entre arquivos mensais', async () => {
    const arquivos = arquivosEmMemoria();
    const a = await registrarEvento(contexto('2026-10-31T23:00:00.000Z', arquivos), operacao);
    const b = await registrarEvento(contexto('2026-11-01T00:00:00.000Z', arquivos), operacao);
    expect(b.seq).toBe(2);
    expect(b.previous).toBe(a.hash);
    expect([...arquivos.mapa.keys()]).toContain('.harness/audit/2026-10.jsonl');
    const lido = await lerAuditoria(arquivos);
    expect(lido.ok && lido.eventos).toHaveLength(2);
  });

  it('recusa gravar sobre um log adulterado e diz a linha', async () => {
    const arquivos = arquivosEmMemoria();
    const c = contexto(undefined, arquivos);
    await registrarEvento(c, operacao);
    await registrarEvento(c, operacao);
    const caminho = '.harness/audit/2026-11.jsonl';
    arquivos.mapa.set(caminho, (arquivos.mapa.get(caminho) ?? '').replace('"list"', '"plan"'));
    await expect(registrarEvento(c, operacao)).rejects.toThrow(/linha 1.*não grava sobre ele/);
    const lido = await lerAuditoria(arquivos);
    expect(lido.ok).toBe(false);
  });

  it('recusa evento com segredo no detalhe', async () => {
    await expect(
      registrarEvento(contexto(), {
        type: 'operation',
        result: 'failed',
        reasonCode: 'internal-error',
        detail: 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789',
        data: operacao.data,
      }),
    ).rejects.toThrow(/recusado/);
  });

  it('inclui motivo e detalhe quando informados', async () => {
    const e = await registrarEvento(contexto(), {
      type: 'operation',
      result: 'failed',
      reasonCode: 'validation-rejected',
      detail: 'config inválida',
      data: operacao.data,
    });
    expect(e.reasonCode).toBe('validation-rejected');
    expect(e.detail).toBe('config inválida');
  });
});

describe('log que só acrescenta e gira por tamanho (M2, ADR-0048)', () => {
  it('passa para YYYY-MM.1.jsonl quando o mês chega ao limite e a corrente segue em ordem', async () => {
    expect(BYTES_POR_ARQUIVO_DO_LOG).toBe(4 * 1024 * 1024);
    const arquivos = arquivosEmMemoria();
    const c = { ...contexto(undefined, arquivos), bytesPorArquivoDoLog: 1000 };
    for (let i = 0; i < 6; i++) await registrarEvento(c, operacao);
    const partes = [...arquivos.mapa.keys()].filter((k) => k.endsWith('.jsonl'));
    expect(partes.length).toBeGreaterThan(1);
    expect(partes).toContain('.harness/audit/2026-11.1.jsonl');
    for (const p of partes) expect(new TextEncoder().encode(arquivos.mapa.get(p)).length).toBeLessThanOrEqual(1000);
    const lido = await lerAuditoria(arquivos);
    expect(lido.ok && lido.eventos.map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('ordena as partes do mês pelo número, não pelo texto', async () => {
    const arquivos = arquivosEmMemoria();
    const c = contexto(undefined, arquivos);
    for (let i = 0; i < 3; i++) await registrarEvento(c, operacao);
    const linhas = (arquivos.mapa.get('.harness/audit/2026-11.jsonl') ?? '').split('\n').filter(Boolean);
    arquivos.mapa.set('.harness/audit/2026-11.jsonl', `${linhas[0]}\n`);
    arquivos.mapa.set('.harness/audit/2026-11.2.jsonl', `${linhas[2]}\n`);
    arquivos.mapa.set('.harness/audit/2026-11.1.jsonl', `${linhas[1]}\n`);
    const lido = await lerAuditoria(arquivos);
    expect(lido.ok && lido.eventos.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect((await registrarEvento(c, operacao)).seq).toBe(4);
    expect(arquivos.mapa.get('.harness/audit/2026-11.2.jsonl')).toContain('"seq":4');
  });

  it('grava só pela cauda, sem regravar o que já existe, e recusa cauda quebrada', async () => {
    const arquivos = arquivosEmMemoria();
    const c = contexto(undefined, arquivos);
    await registrarEvento(c, operacao);
    const gravacoes: string[] = [];
    const gravar = arquivos.gravar.bind(arquivos);
    arquivos.gravar = async (p, t) => {
      gravacoes.push(p);
      return gravar(p, t);
    };
    await registrarEvento(c, operacao);
    expect(gravacoes.filter((p) => p.endsWith('.jsonl'))).toEqual([]);
    const caminho = '.harness/audit/2026-11.jsonl';
    arquivos.mapa.set(caminho, (arquivos.mapa.get(caminho) ?? '').replace('"seq":2', '"seq":7'));
    await expect(registrarEvento(c, operacao)).rejects.toThrow(/audit repair/);
  });

  it('recusa parte plantada que recomeça a corrente, cauda de mês futuro e restaura o .gitignore', async () => {
    const arquivos = arquivosEmMemoria();
    const c = contexto(undefined, arquivos);
    await registrarEvento(c, operacao);
    const primeira = arquivos.mapa.get('.harness/audit/2026-11.jsonl') ?? '';
    arquivos.mapa.set('.harness/audit/2026-11.1.jsonl', primeira);
    await expect(registrarEvento(c, operacao)).rejects.toThrow(/recomeça a corrente/);
    arquivos.mapa.delete('.harness/audit/2026-11.1.jsonl');
    arquivos.mapa.set('.harness/audit/2099-12.jsonl', primeira);
    await expect(registrarEvento(c, operacao)).rejects.toThrow(/mês futuro/);
    arquivos.mapa.delete('.harness/audit/2099-12.jsonl');
    arquivos.mapa.set('.harness/audit/.gitignore', '# nada\n');
    await registrarEvento(c, operacao);
    expect(arquivos.mapa.get('.harness/audit/.gitignore')).toBe('*\n');
  });

  it('relógio atrasado não põe o evento num mês anterior ao da cauda', async () => {
    const arquivos = arquivosEmMemoria();
    await registrarEvento(contexto('2026-12-01T00:00:00.000Z', arquivos), operacao);
    await registrarEvento(contexto('2026-11-30T23:00:00.000Z', arquivos), operacao);
    expect(arquivos.mapa.has('.harness/audit/2026-11.jsonl')).toBe(false);
    const lido = await lerAuditoria(arquivos);
    expect(lido.ok && lido.eventos.map((e) => e.seq)).toEqual([1, 2]);
  });
});

describe('trava renovada durante trabalho longo (B6)', () => {
  it('quem segura a trava regrava a marca a cada 15 s e solta no fim', async () => {
    vi.useFakeTimers();
    try {
      const arquivos = arquivosEmMemoria();
      const c = contexto(undefined, arquivos);
      let soltar: () => void = () => undefined;
      const pronto = new Promise<void>((r) => {
        soltar = r;
      });
      const acrescentar = arquivos.acrescentar.bind(arquivos);
      arquivos.acrescentar = async (p, t) => {
        await pronto;
        return acrescentar(p, t);
      };
      const renovacoes: string[] = [];
      const gravar = arquivos.gravar.bind(arquivos);
      arquivos.gravar = async (p, t) => {
        if (p === '.harness/audit/.lock') renovacoes.push(t);
        return gravar(p, t);
      };
      const gravando = registrarEvento(c, operacao);
      await vi.advanceTimersByTimeAsync(31_000);
      expect(renovacoes.length).toBeGreaterThanOrEqual(2);
      soltar();
      await gravando;
      expect(arquivos.mapa.has('.harness/audit/.lock')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
