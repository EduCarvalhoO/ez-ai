// `ezproof package` (ADR-0050): criar, completar, conferir, assinar e explicar um pacote da empresa.
import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  adicionarAoPacote,
  assinarPacote,
  conferirPacote,
  mostrarGuia,
  novoPacote,
  TOPICOS_DO_GUIA,
  tipoPeloCaminho,
  workflowDeRelease,
} from '../../../src/core/comandos/pacote.js';
import type { Contexto } from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const SKILL =
  '---\nname: relatorio\ndescription: Gera o relatório mensal. Use quando pedirem o relatório do mês.\n---\n\n# Relatório\n\nPassos.\n\n## Gotchas\n- nada\n';
const CONFIG = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ configVersion: 0, environments: ['claude-code'], allowedSources: [], packages: {}, ...extra });

function ctx(inicial: Record<string, string>): Contexto & { arquivos: ReturnType<typeof arquivosEmMemoria> } {
  return {
    arquivos: arquivosEmMemoria(inicial),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  };
}

const novo = (c: Contexto, extra: Partial<Parameters<typeof novoPacote>[1]> = {}) =>
  novoPacote(c, {
    pasta: 'pacotes/p',
    name: 'acme/p',
    repository: 'https://github.com/acme/p',
    dryRun: false,
    ...extra,
  });

describe('package new/add/check', () => {
  it('cria, adiciona a skill da pasta .claude e o laudo fica PRONTO', async () => {
    const c = ctx({
      '.harness/config.json': CONFIG(),
      '.claude/skills/relatorio/SKILL.md': SKILL,
      '.claude/skills/relatorio/ref.md': 'apoio',
    });
    expect((await novo(c)).code).toBe(0);
    const add = await adicionarAoPacote(c, { pasta: 'pacotes/p', origem: '.claude/skills/relatorio', dryRun: false });
    expect(add.code, add.erros.join('\n')).toBe(0);
    expect(await c.arquivos.read('pacotes/p/skills/relatorio/ref.md')).toBe('apoio');
    const check = await conferirPacote(c, 'pacotes/p');
    expect(check.code, check.output.join('\n')).toBe(0);
    expect(check.output.at(-1)).toContain('PRONTO');
    expect(check.output.join('\n')).toContain('ainda não está em "allowedSources"');
  });

  it('não sobrescreve pasta com arquivos, nem componente repetido', async () => {
    const c = ctx({ 'pacotes/p/x.md': 'x', 'agents/revisor.md': '# r' });
    expect((await novo(c)).code).toBe(1);
    const d = ctx({ 'agents/revisor.md': '# r' });
    await novo(d);
    expect((await adicionarAoPacote(d, { pasta: 'pacotes/p', origem: 'agents/revisor.md', dryRun: false })).code).toBe(
      0,
    );
    expect((await adicionarAoPacote(d, { pasta: 'pacotes/p', origem: 'agents/revisor.md', dryRun: false })).code).toBe(
      1,
    );
  });

  it('recusa origem fora do projeto, pasta oculta para o pacote e hook sem manifesto à mão', async () => {
    const c = ctx({ 'a.md': 'x' });
    await novo(c);
    expect((await adicionarAoPacote(c, { pasta: 'pacotes/p', origem: '../fora.md', dryRun: false })).code).toBe(1);
    expect((await adicionarAoPacote(c, { pasta: 'pacotes/p', origem: 'a.md', type: 'hook', dryRun: false })).code).toBe(
      1,
    );
    expect((await novo(ctx({}), { pasta: '.harness/p' })).code).toBe(1);
    const s = ctx({ '.env': 'SEGREDO=1', '.harness/config.json': '{}', 'cfg/.env': 'x', '.claude/.ssh/k.md': 'x' });
    await novo(s);
    for (const origem of ['.env', '.harness/config.json', 'cfg/.env', '.claude/.ssh/k.md']) {
      expect((await adicionarAoPacote(s, { pasta: 'pacotes/p', origem, id: 'x', dryRun: false })).code).toBe(1);
    }
  });

  it('laudo NÃO PRONTO com o conserto: sem componente, identidade de outra versão, sem workflow', async () => {
    const c = ctx({});
    await novo(c);
    const r1 = await conferirPacote(c, 'pacotes/p');
    expect(r1.code).toBe(1);
    const m = JSON.parse(await c.arquivos.read('pacotes/p/harness-package.json'));
    m.version = '0.2.0';
    m.components = [{ id: 'a', type: 'instruction', file: 'a.md' }];
    await c.arquivos.gravar('pacotes/p/harness-package.json', JSON.stringify(m));
    await c.arquivos.gravar('pacotes/p/a.md', '# a');
    await c.arquivos.remover('pacotes/p/.github/workflows/release-assinada.yml');
    const r2 = (await conferirPacote(c, 'pacotes/p')).output.join('\n');
    expect(r2).toContain('@refs/tags/v0.2.0');
    expect(r2).toContain('falta o workflow');
  });

  it('com o projeto exigindo só a raiz da empresa, o laudo acusa assinatura pelo Sigstore público', async () => {
    const c = ctx({
      '.harness/config.json': CONFIG({
        publicSigstore: false,
        trustRoots: [{ name: 'acme', kind: 'key', file: '.harness/trust/a.pub', owners: ['https://github.com/acme'] }],
      }),
      '.harness/trust/a.pub': 'PEM',
      'a.md': '# a',
    });
    await novo(c);
    await adicionarAoPacote(c, { pasta: 'pacotes/p', origem: 'a.md', dryRun: false });
    expect((await conferirPacote(c, 'pacotes/p')).output.join('\n')).toContain('não seria aceita');
  });
});

describe('package sign', () => {
  it('assina com a chave da variável e recusa sem chave, chave inválida ou manifesto sem trustRoot', async () => {
    const k = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const pem = String(k.privateKey.export({ type: 'pkcs8', format: 'pem' }));
    const c = ctx({ 'a.md': '# a' });
    await novo(c, { trustRoot: 'acme' });
    await adicionarAoPacote(c, { pasta: 'pacotes/p', origem: 'a.md', dryRun: false });
    expect((await assinarPacote(c, 'pacotes/p', undefined)).code).toBe(1);
    const ruim = await assinarPacote(c, 'pacotes/p', 'não é pem');
    expect(ruim.erros.join('\n')).not.toContain('não é pem');
    const ok = await assinarPacote(c, 'pacotes/p', pem);
    expect(ok.code, ok.erros.join('\n')).toBe(0);
    expect(JSON.parse(await c.arquivos.read('pacotes/p/harness-package.sigstore.json')).messageSignature).toBeDefined();
    const d = ctx({ 'a.md': '# a' });
    await novo(d);
    await adicionarAoPacote(d, { pasta: 'pacotes/p', origem: 'a.md', dryRun: false });
    expect((await assinarPacote(d, 'pacotes/p', pem)).code).toBe(1);
  });
});

describe('package guide e utilitários', () => {
  it('todo tópico tem texto e tópico desconhecido falha', () => {
    for (const t of TOPICOS_DO_GUIA) expect(mostrarGuia(t).output.length).toBeGreaterThan(2);
    expect(mostrarGuia('x').code).toBe(1);
  });

  it('tipo pelo caminho e workflow com e sem chave', () => {
    expect(tipoPeloCaminho('.claude/agents/r.md', false)).toBe('agent');
    expect(tipoPeloCaminho('x/SKILL.md', false)).toBe('skill');
    expect(tipoPeloCaminho('docs/regra.md', false)).toBe('instruction');
    expect(workflowDeRelease(true)).toContain(`EZPROOF_SIGNING_KEY: \${{ secrets.EZPROOF_SIGNING_KEY }}`);
    expect(workflowDeRelease(true)).not.toContain('id-token');
    expect(workflowDeRelease(false)).toContain('cosign sign-blob');
  });
});
