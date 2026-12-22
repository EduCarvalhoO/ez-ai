// Testes negativos e de borda da revisão do code review da Sprint 37. Item de spec: sprint-37-sdd (AC-1, AC-2, AC-4).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { lerArgumentos } from '../../../src/cli/args.js';
import { type Dependencias, main } from '../../../src/cli/main.js';
import { chamarFerramentaDoEzProof } from '../../../src/core/comandos/mcp-ezproof.js';
import { conferirSpecDoG1 } from '../../../src/core/comandos/spec.js';
import { type Contexto, verificarPrincipios } from '../../../src/core/index.js';
import { DESTINOS_PROTEGIDOS, globContido } from '../../../src/core/manifesto/caminhos.js';
import { analisarCoerencia, type EntradaDaAnalise } from '../../../src/core/workflow/analise.js';
import { lerPrincipios } from '../../../src/core/workflow/principios.js';
import { criarArquivosAlterados } from '../../../src/plataforma/diff-local.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const SPEC = `# Spec
## Critérios de aceite
- AC-1: gera o CSV.
- AC-2: documenta o formato.
## Fora de escopo
Mexer em \`src/legado\` ou em \`src/antigo/**\`.
`;
const base = (o: Partial<EntradaDaAnalise> = {}): EntradaDaAnalise => ({
  spec: SPEC,
  plano: '- AC-1: gerar em `src/csv.ts`.\n- AC-2: texto em `docs/formato.md`.\n',
  tarefas: '- [ ] AC-1: `src/csv.ts`\n',
  alterados: ['src/csv.ts', 'docs/formato.md', 'test/csv.test.ts'],
  testes: [{ caminho: 'test/csv.test.ts', texto: "it('AC-1', () => {})" }],
  principios: [],
  ...o,
});
const regras = (e: EntradaDaAnalise): string[] => analisarCoerencia(e).achados.map((a) => `${a.severidade}:${a.rule}`);

describe('princípios: bordas e desempenho (AC-1)', () => {
  it('não trava com linha enorme e recusa arquivo grande', () => {
    const t0 = Date.now();
    lerPrincipios(`- P-1${' '.repeat(50_000)}x\n`);
    lerPrincipios(`- P-1: ${'a '.repeat(40_000)}\n`);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(lerPrincipios('x'.repeat(300 * 1024)).problemas[0]).toMatch(/grande demais/);
  });

  it('aceita "sempre" e negrito, e mostra o termo vago encontrado', () => {
    const ok = lerPrincipios('- **P-1:** Sempre exigir revisão de um segundo humano antes do merge.\n');
    expect(ok.problemas).toEqual([]);
    expect(ok.principios[0]?.id).toBe('P-1');
    const vago = lerPrincipios('- P-1: o código deve ser rapido e robusto sempre.\n');
    expect(vago.problemas.join()).toMatch(/termo vago \("/);
  });

  it('P-1.2 não vale como P-1 e item indentado continua o princípio', () => {
    expect(lerPrincipios('- P-1.2: regra com texto suficiente aqui.\n').problemas.join()).toMatch(/sem ID/);
    const l = lerPrincipios('- P-1: toda rota exige\n  autenticação por token de 15 minutos.\n');
    expect(l.problemas).toEqual([]);
    expect(l.principios[0]?.texto).toContain('autenticação');
  });
});

describe('analyze: bordas (AC-2)', () => {
  it('pasta fora de escopo sem barra final e com /** é reconhecida', () => {
    const r = regras(base({ alterados: ['src/csv.ts', 'docs/formato.md', 'src/legado/a.ts', 'src/antigo/b/c.ts'] }));
    expect(r.filter((x) => x === 'erro:fora-de-escopo')).toHaveLength(2);
    expect(regras(base({ alterados: ['src/legado2/a.ts', 'src/csv.ts', 'docs/formato.md'] }))).not.toContain(
      'erro:fora-de-escopo',
    );
  });

  it('só o teste mudou: a promessa de código no plano não é cumprida', () => {
    expect(regras(base({ alterados: ['test/csv.test.ts', 'docs/formato.md'] }))).toContain('erro:plano-fora-do-diff');
  });

  it('critério só de documento não exige teste, e sem critério é erro', () => {
    const r = regras(base());
    expect(r).not.toContain('erro:criterio-sem-teste');
    expect(regras(base({ spec: '# Spec\nsem critério\n' }))).toContain('erro:criterio-desconhecido');
  });

  it('sub-item indentado herda o critério da linha-mãe', () => {
    const r = analisarCoerencia(
      base({
        plano: '- AC-1: gerar\n  - arquivo `src/csv.ts`\n- AC-2: `docs/formato.md`\n',
        alterados: ['docs/formato.md'],
      }),
    );
    expect(r.achados.some((a) => a.rule === 'plano-fora-do-diff' && a.mensagem.startsWith('AC-1'))).toBe(true);
  });
});

describe('diff-local com git de verdade (AC-2)', () => {
  const pastas: string[] = [];
  afterEach(() => {
    for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
  });
  const git = (cwd: string, ...a: string[]): void => {
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], {
      cwd,
      stdio: 'ignore',
    });
  };
  const escreve = (raiz: string, rel: string, txt: string): void => {
    mkdirSync(dirname(join(raiz, rel)), { recursive: true });
    writeFileSync(join(raiz, rel), txt);
  };

  it('mostra renomeado (antigo e novo), nome com espaço e Unicode, e arquivo novo', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ez-git-'));
    pastas.push(raiz);
    git(raiz, 'init', '-q', '-b', 'main');
    escreve(raiz, 'src/velho.ts', 'conteudo longo o bastante para o git detectar a renomeacao\n'.repeat(5));
    git(raiz, 'add', '-A');
    git(raiz, 'commit', '-q', '-m', 'base');
    git(raiz, 'checkout', '-q', '-b', 'feat');
    git(raiz, 'mv', 'src/velho.ts', 'src/novo.ts');
    escreve(raiz, 'docs/meu guia ção.md', 'x');
    git(raiz, 'add', '-A');
    git(raiz, 'commit', '-q', '-m', 'mudanca');
    escreve(raiz, 'solto.txt', 'y');
    const lista = await criarArquivosAlterados(raiz)('main');
    expect(lista).toEqual(expect.arrayContaining(['src/velho.ts', 'src/novo.ts', 'docs/meu guia ção.md', 'solto.txt']));
  });

  it('base inexistente, base hostil e pasta sem git dão mensagem clara', async () => {
    const raiz = mkdtempSync(join(tmpdir(), 'ez-git-'));
    pastas.push(raiz);
    await expect(criarArquivosAlterados(raiz)('--upload-pack=x')).rejects.toThrow(/recusada/);
    await expect(criarArquivosAlterados(raiz)('naoexiste')).rejects.toThrow(/não existe/);
  });
});

describe('princípios ilegíveis, MCP e CLI (AC-1, AC-2, AC-3)', () => {
  const ctxCom = (arquivos: Record<string, string>, extra: Partial<Contexto> = {}): Contexto => ({
    arquivos: arquivosEmMemoria(arquivos),
    git: gitEmMemoria({}),
    relogio: relogioFixo(),
    identity: identidadeFixa('ana@empresa.com'),
    harness: '0.0.0',
    tipoDeAtor: 'human',
    ...extra,
  });
  const ilegivel = (): Contexto => {
    const c = ctxCom({});
    const lerOriginal = c.arquivos.read.bind(c.arquivos);
    return {
      ...c,
      arquivos: {
        ...c.arquivos,
        read: async (caminho: string) => {
          if (caminho === 'specs/principios.md') throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
          return lerOriginal(caminho);
        },
      },
    };
  };

  it('princípios que existem mas não abrem recusam o G1 e o comando', async () => {
    expect((await verificarPrincipios(ilegivel())).code).toBe(1);
    const recusas = await conferirSpecDoG1(ilegivel(), 'item', {} as never, 'light');
    expect(recusas.join()).toMatch(/não pôde ser lido/);
  });

  it('princípios inválidos recusam o G1 mesmo com nome de item fora do padrão', async () => {
    const c = ctxCom({ 'specs/principios.md': '- P-1: TODO escrever\n' });
    const recusas = await conferirSpecDoG1(c, 'nome com espaço', {} as never, 'light');
    expect(recusas.join()).toMatch(/inválido/);
  });

  it('MCP: ez_principios e ez_analisar, caminho feliz e recusa', async () => {
    const c = ctxCom(
      { 'specs/principios.md': '- P-1: toda rota exige autenticação por token.\n' },
      {
        arquivosAlterados: async () => ['src/x.ts'],
      },
    );
    const ok = await chamarFerramentaDoEzProof(c, 'ez_principios', {});
    expect(ok?.isError).toBeUndefined();
    expect(JSON.stringify(ok)).toContain('P-1');
    const semItem = await chamarFerramentaDoEzProof(c, 'ez_analisar', {});
    expect(semItem?.isError).toBe(true);
    const semGit = await chamarFerramentaDoEzProof(ctxCom({}), 'ez_analisar', { item: 'x' });
    expect(semGit?.isError).toBe(true);
    const faltando = await chamarFerramentaDoEzProof(c, 'ez_analisar', { item: 'inexistente' });
    expect(faltando?.isError).toBe(true);
  });

  it('CLI: workflow principles e analyze --changed', async () => {
    const c = ctxCom({ 'specs/principios.md': '- P-1: toda rota exige autenticação por token.\n' });
    const out: string[] = [];
    const err: string[] = [];
    const deps = { criarContexto: async () => c, perguntarNoTerminal: null } as unknown as Dependencias;
    const saidas = { stdout: (t: string) => out.push(t), stderr: (t: string) => err.push(t) };
    expect(await main(['workflow', 'principles'], saidas, deps)).toBe(0);
    expect(out.join('')).toContain('P-1');
    expect(await main(['workflow', 'analyze', 'nada', '--changed', 'src/a.ts'], saidas, deps)).toBe(1);
    expect(err.join('')).toMatch(/faltam arquivos da spec/);
  });

  it('--environments constructor não usa o protótipo', () => {
    const r = lerArgumentos(['setup', '--environments', 'constructor,codex']);
    expect(typeof r === 'string' ? r : r.environments).toBeDefined();
    if (typeof r !== 'string') expect(r.environments).toContain('agents-md');
  });
});

describe('destinos protegidos (AC-4)', () => {
  it('GEMINI.md, na raiz ou em subpasta, não pode ser escrito por pacote', () => {
    for (const alvo of ['GEMINI.md', 'sub/GEMINI.md']) {
      expect(DESTINOS_PROTEGIDOS.some((p) => globContido(alvo, p))).toBe(true);
    }
  });
});
