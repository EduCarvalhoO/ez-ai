import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { faltouNoWorkflow, juntarLembretes, lerVersao, main } from '../../src/cli/main.js';
import { COMANDOS } from '../../src/cli/args.js';

interface SaidasCapturadas {
  readonly stdout: string[];
  readonly stderr: string[];
  readonly outputs: { readonly stdout: (texto: string) => void; readonly stderr: (texto: string) => void };
}

function capturar(): SaidasCapturadas {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    stdout,
    stderr,
    outputs: { stdout: (texto) => stdout.push(texto), stderr: (texto) => stderr.push(texto) },
  };
}

const versaoValida = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?\n$/;
const usoEsperado = /Uso: ezproof --version/;
const ajudaCurtaEsperada = /Uso: ezproof <comando>/;

describe('main', () => {
  it('--version escreve a versão no stdout e retorna 0', async () => {
    const { stdout, stderr, outputs: saidas } = capturar();
    expect(await main(['--version'], saidas)).toBe(0);
    expect(stdout.join('')).toMatch(versaoValida);
    expect(stderr).toEqual([]);
  });

  it('-v escreve a versão no stdout e retorna 0', async () => {
    const { stdout, stderr, outputs: saidas } = capturar();
    expect(await main(['-v'], saidas)).toBe(0);
    expect(stdout.join('')).toMatch(versaoValida);
    expect(stderr).toEqual([]);
  });

  it('sem argumentos mostra a ajuda curta no stdout e retorna 0', async () => {
    const { stdout, stderr, outputs: saidas } = capturar();
    expect(await main([], saidas)).toBe(0);
    expect(stderr).toEqual([]);
    expect(stdout.join('')).toMatch(ajudaCurtaEsperada);
    expect(stdout.join('')).not.toMatch(usoEsperado);
  });

  it('--help e -h mostram a ajuda curta no stdout e retornam 0', async () => {
    for (const flag of ['--help', '-h']) {
      const { stdout, stderr, outputs: saidas } = capturar();
      expect(await main([flag], saidas)).toBe(0);
      expect(stdout.join('')).toMatch(ajudaCurtaEsperada);
      expect(stderr).toEqual([]);
    }
  });

  it('argumento desconhecido retorna 2 e cita o argumento no stderr', async () => {
    const { stdout, stderr, outputs: saidas } = capturar();
    expect(await main(['--desconhecido'], saidas)).toBe(2);
    expect(stdout).toEqual([]);
    expect(stderr.join('')).toContain('--desconhecido');
    expect(stderr.join('')).toContain('ezproof --help');
    expect(stderr.join('')).not.toMatch(usoEsperado);
  });

  it('help --all mostra a lista completa', async () => {
    const { stdout, outputs: saidas } = capturar();
    expect(await main(['help', '--all'], saidas)).toBe(0);
    expect(stdout.join('')).toMatch(usoEsperado);
  });

  it('<comando> --help e help <comando> explicam só aquele comando', async () => {
    for (const args of [
      ['workflow', '--help'],
      ['help', 'workflow'],
    ]) {
      const { stdout, stderr, outputs: saidas } = capturar();
      expect(await main(args, saidas)).toBe(0);
      expect(stderr).toEqual([]);
      expect(stdout.join('')).toContain('workflow status <item>');
      expect(stdout.join('')).not.toContain('hub serve');
    }
  });

  it('comando digitado errado sugere o parecido e não despeja o uso', async () => {
    const { stdout, stderr, outputs: saidas } = capturar();
    expect(await main(['setpu'], saidas)).toBe(2);
    expect(stdout).toEqual([]);
    expect(stderr.join('')).toContain('Você quis dizer "ezproof setup"');
    expect(stderr.join('')).not.toMatch(usoEsperado);
  });

  it('help de comando inexistente falha com 2', async () => {
    const { stderr, outputs: saidas } = capturar();
    expect(await main(['help', 'xyzw'], saidas)).toBe(2);
    expect(stderr.join('')).toContain('xyzw');
  });

  it('opção inválida de comando conhecido mostra o uso daquele comando', async () => {
    const { stderr, outputs: saidas } = capturar();
    expect(await main(['list', '--foo'], saidas)).toBe(2);
    expect(stderr.join('')).toContain('Uso do comando "list"');
  });
});

describe('lerVersao', () => {
  let pasta: string | undefined;

  afterEach(() => {
    if (pasta) rmSync(pasta, { recursive: true, force: true });
    pasta = undefined;
  });

  it('falha com mensagem acionável quando o package.json não tem "version" string', async () => {
    pasta = mkdtempSync(join(tmpdir(), 'ezproof-versao-'));
    const caminho = join(pasta, 'package.json');
    writeFileSync(caminho, JSON.stringify({ name: 'x', version: 1 }), 'utf8');
    expect(() => lerVersao(caminho)).toThrow(/Campo "version" ausente ou inválido .*Reinstale o pacote ezproof/);
  });
});

describe('main com comandos', () => {
  let pasta: string | undefined;
  afterEach(() => {
    if (pasta) rmSync(pasta, { recursive: true, force: true });
    pasta = undefined;
  });

  it('init --dry-run não grava; init grava; doctor e list rodam no projeto temporário', async () => {
    pasta = mkdtempSync(join(tmpdir(), 'ezproof-cli-'));
    const seco = capturar();
    expect(await main(['init', '--dry-run', '--project', pasta], seco.outputs)).toBe(0);
    expect(existsSync(join(pasta, '.harness'))).toBe(false);
    const real = capturar();
    expect(await main(['init', '--project', pasta, '--environments', 'claude-code'], real.outputs)).toBe(0);
    expect(existsSync(join(pasta, '.harness', 'ezproof.yaml'))).toBe(true);
    const lista = capturar();
    expect(await main(['list', '--project', pasta], lista.outputs)).toBe(0);
    expect(lista.stdout.join('')).toMatch(/Nenhum pacote/);
    const saude = capturar();
    expect(await main(['doctor', '--project', pasta], saude.outputs)).toBe(0);
    expect(saude.stdout.join('')).toMatch(/1 evento/);
    const plano = capturar();
    expect(await main(['plan', '--project', pasta], plano.outputs)).toBe(0);
    expect((await main(['validate', '--project', pasta], capturar().outputs)) satisfies number).toBe(0);
  });

  it('projeto inexistente falha com mensagem e código 1', async () => {
    const c = capturar();
    expect(await main(['list', '--project', join(tmpdir(), 'harness-nao-existe-xyz')], c.outputs)).toBe(1);
    expect(c.stderr.join('')).toMatch(/não existe/);
  });

  it.each([
    [['list', '--dry-run'], /não se aplica/],
    [['init', '--environments'], /não reconhecido/],
    [['list', '--foo'], /não reconhecido/],
  ])('uso inválido %j sai com 2', async (args, msg) => {
    const c = capturar();
    expect(await main(args, c.outputs)).toBe(2);
    expect(c.stderr.join('')).toMatch(msg);
  });

  it('usa a dependência injetada e propaga o ator', async () => {
    const c = capturar();
    const codigo = await main(['list'], c.outputs, {
      criarContexto: async () => {
        throw new Error('sem contexto');
      },
    });
    expect(codigo).toBe(1);
    expect(c.stderr.join('')).toMatch(/sem contexto/);
  });
});

describe('validate --server (argumentos)', () => {
  it('exige --base e --repo e recusa --pr não numérico', async () => {
    const a = capturar();
    expect(await main(['validate', '--server'], a.outputs)).toBe(2);
    expect(a.stderr.join('')).toContain('--base');
    const b = capturar();
    expect(
      await main(['validate', '--server', '--base', 'origin/develop', '--repo', 'o/r', '--pr', 'x'], b.outputs),
    ).toBe(2);
    expect(b.stderr.join('')).toContain('--pr');
  });
  it('a flag é só do validate', async () => {
    const a = capturar();
    expect(await main(['plan', '--server'], a.outputs)).toBe(2);
  });
});

describe('faltouNoWorkflow', () => {
  it.each([
    [[], undefined, /informe o que fazer/],
    [['foo'], undefined, /não existe/],
    [['status'], undefined, /faltou o item/],
    [['suggest'], undefined, /faltou o pedido/],
    [['step', 'x'], 'dev', /faltou a etapa/],
    [['step', 'x', 'E1'], 'dev', /faltou o resultado/],
    [['step', 'x', 'E1', 'executed'], undefined, /faltou --agent/],
    [['resume', 'sobra'], undefined, /sobrando/],
  ])('%j', (pos, agente, esperado) => {
    expect(faltouNoWorkflow(pos, agente).join('\n')).toMatch(esperado);
  });
});

describe('ajuda: robustez', () => {
  it('todo comando tem ajuda própria, sem o texto de fallback', async () => {
    for (const c of COMANDOS) {
      const { stdout, outputs } = capturar();
      expect(await main([c, '--help'], outputs)).toBe(0);
      const texto = stdout.join('');
      expect(texto, c).toContain(`Uso do comando "${c}"`);
      expect(texto, c).not.toContain('veja a lista completa');
    }
  });

  it('caractere de controle e bidi no comando ou na opção saem escapados', async () => {
    for (const args of [['\u001b[31mfoo'], ['list', '--x\u001b[2J'], ['\u202efoo']]) {
      const { stderr, outputs } = capturar();
      expect(await main(args, outputs)).toBe(2);
      const saida = stderr.join('');
      expect(saida.includes('\u001b')).toBe(false);
      expect(saida.includes('\u202e')).toBe(false);
    }
  });

  it('comando sem parecido não sugere nada; sinônimo comum sugere o certo', async () => {
    const a = capturar();
    await main(['xyzw'], a.outputs);
    expect(a.stderr.join('')).not.toContain('Você quis dizer');
    const b = capturar();
    await main(['uninstall'], b.outputs);
    expect(b.stderr.join('')).toContain('Você quis dizer "ezproof remove"');
  });

  it('comando inexistente com --help falha com 2', async () => {
    const { stderr, outputs } = capturar();
    expect(await main(['xyzw', '--help'], outputs)).toBe(2);
    expect(stderr.join('')).toContain('xyzw');
  });

  it('--help e --all em qualquer ordem; -h no meio de um valor não vira ajuda', async () => {
    for (const args of [
      ['--help', '--all'],
      ['-h', '--all'],
      ['help', '--all'],
    ]) {
      const { stdout, outputs } = capturar();
      expect(await main(args, outputs)).toBe(0);
      expect(stdout.join('')).toMatch(usoEsperado);
    }
    const { stdout, outputs } = capturar();
    await main(['workflow', 'suggest', '-h', 'texto'], outputs);
    expect(stdout.join('')).not.toContain('Uso do comando');
  });
});

describe('juntarLembretes', () => {
  it('põe os lembretes antes do Resumo, que continua a última linha', () => {
    const r = juntarLembretes(['ok x', 'Resumo: tudo certo. Notas não pedem ação.'], ['lembrete: login vencido']);
    expect(r.at(-1)).toMatch(/^Resumo: o projeto está certo, mas 1 lembrete\(s\)/);
    expect(r.indexOf('lembrete: login vencido')).toBeLessThan(r.length - 1);
  });
  it('com pontos pendentes, soma o aviso dos lembretes; sem Resumo, só acrescenta', () => {
    expect(juntarLembretes(['Resumo: 2 ponto(s) pedem ação.'], ['l']).at(-1)).toContain('além disso, 1 lembrete');
    expect(juntarLembretes(['ok'], ['l'])).toEqual(['ok', 'l', '1 lembrete(s) acima pedem atenção.']);
  });
});
