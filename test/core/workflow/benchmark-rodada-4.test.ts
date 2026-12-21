// Rodada 4 do benchmark (ADR-0055, AC-5). Item de spec: sprint-37-sdd. O teste garante que o protocolo está inteiro.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ler = (c: string): string => readFileSync(new URL(`../../../${c}`, import.meta.url), 'utf8');

describe('AC-5 rodada 4 do benchmark pronta para executar', () => {
  const tarefa = (
    JSON.parse(ler('benchmark/tasks.json')) as { id: string; request: string; criteria: string[] }[]
  ).find((t) => t.id === 'itens-parados-alerta');

  it('AC-5 a tarefa existe com o pedido vago e os 7 critérios', () => {
    expect(tarefa?.criteria).toHaveLength(7);
    expect(tarefa?.request.length).toBeLessThan(200);
  });

  it('AC-5 há uma resposta pronta para cada um dos 7 critérios', () => {
    const linhas = ler('benchmark/rodada-4-respostas.md')
      .split('\n')
      .filter((l) => /^\| [1-7] \|/.test(l));
    expect(linhas).toHaveLength(7);
  });

  it('AC-5 o guia traz o passo a passo com pasta, terminal, comandos e resultado esperado', () => {
    const guia = ler('docs/guias/benchmark-ab.md');
    expect(guia).toMatch(/### Passo a passo da rodada 4/);
    expect(guia).toMatch(/Pasta: `D:\\WorkSpace\\harness-ai`\. Terminal: PowerShell/);
    expect(guia).toMatch(/workflow clarify.*--domain/);
    expect(guia).toMatch(/Esperado:/);
  });
});
