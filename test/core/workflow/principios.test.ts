// Princípios do projeto (ADR-0055, AC-1): leitor, validação, recusa no G1 e o arquivo do próprio repositório.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { registrarEtapa, verificarPrincipios } from '../../../src/core/index.js';
import { lerPrincipios, principiosCitados } from '../../../src/core/workflow/principios.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const BOM = `# Princípios
- P-1: Todo acesso a arquivo abre o handle uma vez, sem checar o caminho antes.
- **P-2** Nenhuma chave de IA é gravada no repositório nem no log de auditoria.
  Quem encontrar uma deve rotacionar a chave no mesmo dia.
`;

const ctx = (inicial: Record<string, string> = {}) => ({
  arquivos: arquivosEmMemoria(inicial),
  git: gitEmMemoria({}),
  relogio: relogioFixo(),
  identity: identidadeFixa('pessoa@exemplo.com'),
  harness: '0.0.0',
  tipoDeAtor: 'human' as const,
});

describe('AC-1 princípios do projeto', () => {
  it('AC-1 lê itens com ID, inclusive em negrito e com continuação indentada', () => {
    const l = lerPrincipios(BOM);
    expect(l.problemas).toEqual([]);
    expect(l.principios.map((p) => p.id)).toEqual(['P-1', 'P-2']);
    expect(l.principios[1]?.texto).toMatch(/rotacionar a chave/);
  });

  it('AC-1 recusa ID repetido, item sem ID, texto curto, pendência e termo vago', () => {
    const l = lerPrincipios(
      [
        '- P-1: regra clara de ao menos vinte caracteres.',
        '- P-1: repetido com texto longo o suficiente.',
        '- sem identificador nenhum nesta linha',
        '- P-2: curto',
        '- P-3: TODO escrever a regra depois, mas com tamanho.',
        '- P-4: o código deve ser rápido e intuitivo sempre.',
      ].join('\n'),
    );
    const t = l.problemas.join('\n');
    expect(t).toMatch(/P-1 repetido/);
    expect(t).toMatch(/item sem ID/);
    expect(t).toMatch(/P-2 é curto demais/);
    expect(t).toMatch(/P-3 tem marcador de pendência/);
    expect(t).toMatch(/P-4 usa termo vago/);
  });

  it('AC-1 arquivo sem nenhum princípio é inválido; exemplos em bloco de código não contam', () => {
    expect(lerPrincipios('# Nada aqui\n').problemas.join()).toMatch(/nenhum princípio/);
    expect(lerPrincipios('```\n- P-1: exemplo dentro de um bloco de código qualquer\n```\n').principios).toEqual([]);
  });

  it('AC-1 principiosCitados acha P-n sem confundir com AC-n', () => {
    expect(principiosCitados('Cumpre P-2 e P-10, também AC-3 e P-2 de novo; XP-9 não conta')).toEqual(['P-2', 'P-10']);
  });

  it('AC-1 o comando principles lista os princípios e recusa arquivo ausente ou inválido', async () => {
    const ok = await verificarPrincipios(ctx({ 'specs/principios.md': BOM }));
    expect(ok.code).toBe(0);
    expect(ok.output.join('\n')).toMatch(/2 princípio\(s\)/);
    const ausente = await verificarPrincipios(ctx());
    expect(ausente.code).toBe(1);
    expect(ausente.erros.join('\n')).toMatch(/Passo a passo/);
    const ruim = await verificarPrincipios(ctx({ 'specs/principios.md': '- P-1: curto\n' }));
    expect(ruim.code).toBe(1);
  });

  it('AC-1 o G1 é recusado com princípios inválidos e aceito com eles válidos', async () => {
    const opcoes = { item: 'f', step: 'G1', result: 'verified', agent: 'human' } as const;
    const preparar = async (principios: string) => {
      const c = ctx({ 'specs/principios.md': principios });
      for (const [step, result] of [
        ['E1', 'requested'],
        ['E1', 'executed'],
        ['E2', 'executed'],
        ['G0', 'verified'],
        ['G1', 'requested'],
      ] as const)
        await registrarEtapa(c, { item: 'f', step, result, agent: 'a' });
      return c;
    };
    const ruim = await preparar('- P-1: curto\n');
    const recusado = await registrarEtapa(ruim, opcoes);
    expect(recusado.code).toBe(1);
    expect(recusado.erros.join('\n')).toMatch(/G1 recusado: specs\/principios\.md está inválido/);
    const bom = await preparar(BOM);
    expect((await registrarEtapa(bom, opcoes)).code).toBe(0);
  });

  it('AC-1 o arquivo specs/principios.md do próprio repositório é válido (o CI roda este teste)', () => {
    const texto = readFileSync(new URL('../../../specs/principios.md', import.meta.url), 'utf8');
    const l = lerPrincipios(texto);
    expect(l.problemas).toEqual([]);
    expect(l.principios.length).toBeGreaterThanOrEqual(5);
  });
});
