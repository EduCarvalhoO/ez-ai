import { describe, expect, it } from 'vitest';
import {
  ajudantesDeCredencial,
  ambienteDoGit,
  argumentosDeCredencial,
  criarLeitorDeCredenciais,
  blobsDoBatch,
  entradasDaArvore,
  mensagemDeFalhaDoGit,
  shaDaTag,
  tagsDoLsRemote,
} from '../../src/plataforma/git.js';
import { criarGit, criarIdentidade } from '../../src/plataforma/index.js';

const REPO = 'https://github.com/eduardo/revisao-ts';
const SHA = 'a'.repeat(40);
const NUL = String.fromCharCode(0);

describe('criarGit', () => {
  it('lista tags com argumentos em array e depois de --', async () => {
    const chamadas: (readonly string[])[] = [];
    const git = criarGit(async (args) => {
      chamadas.push(args);
      return `${SHA}\trefs/tags/v1.0.0\n${SHA}\trefs/tags/v1.1.0\n`;
    });
    expect(await git.listarTags(REPO)).toEqual(['v1.0.0', 'v1.1.0']);
    expect(chamadas[0]).toEqual(['ls-remote', '--tags', '--refs', '--', REPO]);
  });

  it('resolve tag anotada pelo commit (^{})', async () => {
    const outro = 'b'.repeat(40);
    const git = criarGit(async () => `${outro}\trefs/tags/v1.0.0\n${SHA}\trefs/tags/v1.0.0^{}\n`);
    expect(await git.resolverTag(REPO, 'v1.0.0')).toBe(SHA);
  });

  it('devolve o pai ?nico do commit e recusa commit sem pai ou com dois', async () => {
    const pai = 'c'.repeat(40);
    const chamadas: (readonly string[])[] = [];
    const git = criarGit(async (args) => {
      chamadas.push(args);
      return args[0] === 'rev-list' ? `${SHA} ${pai}\n` : '';
    });
    expect(await git.paiDoCommit(REPO, SHA)).toBe(pai);
    expect(chamadas.some((a) => a[0] === 'fetch' && a.includes('--depth') && a.includes('2'))).toBe(true);
    await expect(criarGit(async (a) => (a[0] === 'rev-list' ? `${SHA}\n` : '')).paiDoCommit(REPO, SHA)).rejects.toThrow(
      /exatamente um pai/,
    );
    await expect(
      criarGit(async (a) => (a[0] === 'rev-list' ? `${SHA} ${pai} ${pai}\n` : '')).paiDoCommit(REPO, SHA),
    ).rejects.toThrow(/exatamente um pai/);
    await expect(git.paiDoCommit(REPO, 'xyz')).rejects.toThrow(/commit inv/);
  });

  it('resolve tag leve', async () => {
    const git = criarGit(async () => `${SHA}\trefs/tags/v1.0.0\n`);
    expect(await git.resolverTag(REPO, 'v1.0.0')).toBe(SHA);
  });

  it('falha quando a tag não existe', async () => {
    const git = criarGit(async () => '');
    await expect(git.resolverTag(REPO, 'v9.9.9')).rejects.toThrow(/não existe/);
  });

  it.each([
    'file:///etc',
    'ssh://git@github.com/a/b',
    '--upload-pack=calc',
    'https://127.0.0.1/a/b',
    'https://github.com:8443/a/b',
    'https://user:senha@github.com/a/b',
    'https://github.com/a/b/../c',
    'git://github.com/a/b',
  ])('recusa a origem %s antes de chamar o git', async (origem) => {
    const git = criarGit(async () => {
      throw new Error('não deveria chamar');
    });
    await expect(git.listarTags(origem)).rejects.toThrow(/recusada/);
    await expect(git.resolverTag(origem, 'v1.0.0')).rejects.toThrow(/recusada/);
    await expect(git.lerArquivos(origem, SHA)).rejects.toThrow(/recusada/);
  });

  it.each(['--exec=x', '-x', 'a..b', '', 'a b'])('recusa a tag %j', async (tag) => {
    const git = criarGit(async () => '');
    await expect(git.resolverTag(REPO, tag)).rejects.toThrow(/tag .* recusada/);
  });

  it('recusa commit que não é SHA completo', async () => {
    const git = criarGit(async () => '');
    await expect(git.lerArquivos(REPO, 'main')).rejects.toThrow(/SHA completo/);
  });

  it('lê todos os blobs num processo só (cat-file --batch), com o tamanho conferido antes', async () => {
    const c = 'c'.repeat(40);
    const d = 'd'.repeat(40);
    const chamadas: { args: readonly string[]; entrada?: string }[] = [];
    const git = criarGit(async (args, _cwd, _bin, entrada) => {
      chamadas.push({ args, ...(entrada !== undefined ? { entrada } : {}) });
      if (args[0] === 'ls-tree') {
        return `100644 blob ${c}      10\tharness-package.json${NUL}100644 blob ${d}       8\tagentes/a.md${NUL}`;
      }
      if (args[0] === 'cat-file') return `${c} blob 10\nconteudo-c\n${d} blob 8\nconteudo\n`;
      return '';
    });
    const arquivos = await git.lerArquivos(REPO, SHA);
    expect(arquivos.get('harness-package.json')).toBe('conteudo-c');
    expect(arquivos.get('agentes/a.md')).toBe('conteudo');
    const gatos = chamadas.filter((x) => x.args[0] === 'cat-file');
    expect(gatos).toEqual([{ args: ['cat-file', '--batch'], entrada: `${c}\n${d}\n` }]);
    expect(chamadas.find((x) => x.args[0] === 'ls-tree')?.args).toEqual(['ls-tree', '-r', '-l', '-z', SHA]);
  });

  it('recusa blob acima do limite sem ler nenhum byte', async () => {
    let leu = false;
    const git = criarGit(async (args) => {
      if (args[0] === 'ls-tree') return `100644 blob ${'c'.repeat(40)} ${1024 * 1024 + 1}\tgrande.md${NUL}`;
      if (args[0] === 'cat-file') leu = true;
      return '';
    });
    await expect(git.lerArquivos(REPO, SHA)).rejects.toThrow(/passa de/);
    expect(leu).toBe(false);
  });

  it('recusa saída do batch fora do formato ou com objeto ausente', () => {
    const c = 'c'.repeat(40);
    expect(blobsDoBatch(`${c} blob 2\noi\n`, [c]).get(c)?.toString()).toBe('oi');
    expect(() => blobsDoBatch(`${c} missing\n`, [c])).toThrow(/não devolveu/);
    expect(() => blobsDoBatch(`${c} blob 5\noi\n`, [c])).toThrow(/incompleta/);
    expect(() => blobsDoBatch(`${'d'.repeat(40)} blob 2\noi\n`, [c])).toThrow(/não devolveu/);
  });

  it('o git não herda variáveis GIT_* do ambiente (B3)', () => {
    const env = ambienteDoGit({
      PATH: '/bin',
      GIT_DIR: '/x',
      GIT_CONFIG_PARAMETERS: "'core.hooksPath=/x'",
      git_config_global: 'y',
    });
    expect(env.PATH).toBe('/bin');
    expect(env.GIT_DIR).toBeUndefined();
    expect(env.GIT_CONFIG_PARAMETERS).toBeUndefined();
    expect(env.git_config_global).toBeUndefined();
    expect(env.GIT_ALLOW_PROTOCOL).toBe('https');
  });
});

describe('lerArquivosDe (só os arquivos pedidos, em bytes brutos)', () => {
  const executor = (modo = '100644', tamanho = '5') =>
    (async (args: readonly string[], _cwd?: string, binario?: boolean) => {
      if (args[0] === 'ls-tree') {
        return args[4] === 'catalogo.json' ? `${modo} blob ${'c'.repeat(40)}\tcatalogo.json${NUL}` : '';
      }
      if (args[0] === 'cat-file' && args[1] === '-s') return `${tamanho}\n`;
      if (args[0] === 'cat-file') return binario ? '\xff\xfeabc' : 'texto';
      return '';
    }) as Parameters<typeof criarGit>[0];

  it('devolve bytes exatos (inclusive inválidos em UTF-8) e deixa de fora o que não existe', async () => {
    const r = await criarGit(executor()).lerArquivosDe(REPO, SHA, ['catalogo.json', 'ausente.json'], 1000);
    expect([...(r.get('catalogo.json') ?? [])]).toEqual([0xff, 0xfe, 0x61, 0x62, 0x63]);
    expect(r.has('ausente.json')).toBe(false);
  });

  it('recusa link simbólico, arquivo grande, caminho com diretório ou opção e commit curto', async () => {
    await expect(criarGit(executor('120000')).lerArquivosDe(REPO, SHA, ['catalogo.json'], 1000)).rejects.toThrow(
      /link simbólico/,
    );
    await expect(
      criarGit(executor('100644', '5000')).lerArquivosDe(REPO, SHA, ['catalogo.json'], 1000),
    ).rejects.toThrow(/passa de/);
    for (const c of ['a/b.json', '-x', '../x']) {
      await expect(criarGit(executor()).lerArquivosDe(REPO, SHA, [c], 1000)).rejects.toThrow(/recusado/);
    }
    await expect(criarGit(executor()).lerArquivosDe(REPO, 'main', ['catalogo.json'], 1000)).rejects.toThrow(
      /SHA completo/,
    );
  });
});

describe('entradasDaArvore', () => {
  it('recusa symlink e submódulo', () => {
    expect(() => entradasDaArvore(`120000 blob ${SHA}	link${NUL}`)).toThrow(/link simbólico/);
    expect(() => entradasDaArvore(`160000 commit ${SHA}	sub${NUL}`)).toThrow(/submódulo/);
  });

  it('recusa árvore com arquivos demais', () => {
    const muitos = Array.from({ length: 1001 }, (_, i) => `100644 blob ${SHA}	f${i}${NUL}`).join('');
    expect(() => entradasDaArvore(muitos)).toThrow(/mais de 1000/);
  });
});

describe('ls-remote', () => {
  it('ignora linhas que não são tags', () => {
    expect(tagsDoLsRemote(`${SHA}\trefs/heads/main\n${SHA}\trefs/tags/v1.0.0\n`)).toEqual(['v1.0.0']);
    expect(shaDaTag(`${SHA}\trefs/tags/outra\n`, 'v1.0.0')).toBeUndefined();
  });
});

describe('criarIdentidade', () => {
  it('usa user.email, depois user.name, depois "desconhecido"', async () => {
    expect(await criarIdentidade(async (a) => (a[2] === 'user.email' ? 'a@b.c\n' : 'Nome')).atorAtual()).toBe('a@b.c');
    expect(
      await criarIdentidade(async (a) => {
        if (a[2] === 'user.email') throw new Error('x');
        return 'Nome';
      }).atorAtual(),
    ).toBe('Nome');
    expect(await criarIdentidade(async () => '').atorAtual()).toBe('desconhecido');
  });
});

describe('credencial do sistema (ADR-0057)', () => {
  it('aceita só ajudantes conhecidos e descarta shell, caminho e desconhecidos', () => {
    expect(ajudantesDeCredencial('manager\n')).toEqual(['manager']);
    expect(ajudantesDeCredencial('manager\r\nosxkeychain\n')).toEqual(['manager', 'osxkeychain']);
    expect(ajudantesDeCredencial('!rm -rf ~\n/tmp/x\nC:/x/git-credential-x.exe\nstore\n')).toEqual([]);
    expect(ajudantesDeCredencial('')).toEqual([]);
  });

  it('valor vazio zera os anteriores, como no git', () => {
    expect(ajudantesDeCredencial('wincred\n\nmanager\n')).toEqual(['manager']);
    expect(ajudantesDeCredencial('manager\n\n')).toEqual([]);
  });

  it('gera -c sem zerar a lista, para o ajudante do usuário responder primeiro', () => {
    expect(argumentosDeCredencial([])).toEqual([]);
    expect(argumentosDeCredencial(['manager'])).toEqual(['-c', 'credential.helper=manager']);
  });

  it('o ambiente continua ignorando a configuração do sistema', () => {
    const env = ambienteDoGit({ SSH_ASKPASS: '/usr/bin/askpass', GIT_ASKPASS: 'x' });
    expect(env.GIT_CONFIG_NOSYSTEM).toBe('1');
    expect(env.GIT_ASKPASS).toBe('');
    expect(env.SSH_ASKPASS).toBe('');
    expect(env.GCM_INTERACTIVE).toBe('never');
    expect(env.GCM_ALLOW_WINDOWSAUTH).toBe('false');
    expect(env.LC_ALL).toBe('C');
  });
});

describe('mensagemDeFalhaDoGit', () => {
  it('fala em login quando o GitHub pediu usuário e não afirma se o repositório existe', () => {
    const m = mensagemDeFalhaDoGit(
      "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
    );
    expect(m).toMatch(/pediu login/);
    expect(m).toMatch(/gh auth setup-git/);
    expect(m).toMatch(/privado sem acesso e para repositório inexistente/);
  });

  it('separa rede, versão inexistente e falha genérica', () => {
    expect(mensagemDeFalhaDoGit('fatal: unable to access x: Could not resolve host: github.com')).toMatch(/rede/);
    expect(mensagemDeFalhaDoGit("fatal: couldn't find remote ref abc")).toMatch(/não existe/);
    expect(mensagemDeFalhaDoGit('remote: Repository not found.')).toMatch(/não existe ou a sua conta/);
    expect(mensagemDeFalhaDoGit('')).toMatch(/falhou ao acessar/);
  });
});

describe('leitor do ajudante do sistema (ligação)', () => {
  it('lê só o credential.helper do sistema, sem NOSYSTEM e sem GIT_*, e guarda o resultado', async () => {
    let chamadas = 0;
    let visto: { args: readonly string[]; env: NodeJS.ProcessEnv } | undefined;
    const ler = criarLeitorDeCredenciais(
      async (args, env) => {
        chamadas++;
        visto = { args, env };
        if (args.includes('--global')) throw Object.assign(new Error('sem chave'), { code: 1 });
        return 'manager\n';
      },
      { PATH: '/bin', GIT_DIR: '/x' },
    );
    expect(await ler()).toEqual(['manager']);
    expect(await ler()).toEqual(['manager']);
    expect(chamadas).toBe(2);
    expect(visto?.args).toEqual(['config', '--system', '--get-all', 'credential.helper']);
    expect(visto?.env.GIT_CONFIG_NOSYSTEM).toBeUndefined();
    expect(visto?.env.GIT_DIR).toBeUndefined();
    expect(visto?.env.PATH).toBe('/bin');
  });

  it('chave ausente (código 1) vale sem ajudante e fica guardado; outra falha não fica guardada', async () => {
    let n = 0;
    const ausente = criarLeitorDeCredenciais(async () => {
      n++;
      throw Object.assign(new Error('x'), { code: 1 });
    }, {});
    expect(await ausente()).toEqual([]);
    expect(await ausente()).toEqual([]);
    expect(n).toBe(2);

    let m = 0;
    const falha = criarLeitorDeCredenciais(async (args) => {
      m++;
      if (m === 1) throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
      if (args.includes('--global')) throw Object.assign(new Error('sem chave'), { code: 1 });
      return 'wincred\n';
    }, {});
    expect(await falha()).toEqual([]);
    expect(await falha()).toEqual(['wincred']);
  });
});

describe('leitor: o ajudante do usuário manda', () => {
  it('com qualquer credential.helper na configuração do usuário (inclusive vazio), o do sistema não entra', async () => {
    const usouSistema: boolean[] = [];
    const ler = criarLeitorDeCredenciais(async (args) => {
      if (args.includes('--global')) return 'credential.https://github.com.helper \n';
      usouSistema.push(true);
      return 'manager\n';
    }, {});
    expect(await ler()).toEqual([]);
    expect(usouSistema).toEqual([]);
  });
});

describe('mensagemDeFalhaDoGit: login recusado', () => {
  it('separa credencial recusada de credencial ausente, e 403 vale mais que "unable to access"', () => {
    expect(mensagemDeFalhaDoGit('fatal: Authentication failed for x')).toMatch(/recusou o login/);
    expect(mensagemDeFalhaDoGit("fatal: unable to access 'x': The requested URL returned error: 403")).toMatch(
      /recusou o login/,
    );
  });
});
