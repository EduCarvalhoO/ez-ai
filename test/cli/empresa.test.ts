// Ponto de extensão dos recursos de empresa (ADR-0054): o núcleo público sem o pacote, com ele e com ele quebrado.
import { describe, expect, it } from 'vitest';
import type { Argumentos } from '../../src/cli/args.js';
import { ehComandoDeEmpresa, naoFalhaSemOPacote, obterExtensao } from '../../src/cli/empresa.js';
import {
  carregarExtensaoDeEmpresa,
  type ExtensaoDeEmpresa,
  importadorRestritoA,
  pastaDeInstalacaoDoEzProof,
  NOME_DO_PACOTE_DE_EMPRESA,
  VERSAO_DO_CONTRATO_DE_EMPRESA,
} from '../../src/cli/extensao-de-empresa.js';
import { lerArgumentos } from '../../src/cli/args.js';
import { type Dependencias, main } from '../../src/cli/main.js';
import { executarHookDeSessao } from '../../src/cli/sessao.js';
import { type Contexto, init, type ResultadoDoComando } from '../../src/core/index.js';
import type { PortaDeLicenca } from '../../src/cli/licenca.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';

const args = (...a: string[]): Argumentos => {
  const r = lerArgumentos(a);
  if (typeof r === 'string') throw new Error(r);
  return r;
};

function extensaoFalsa(sobre: Partial<ExtensaoDeEmpresa> = {}): ExtensaoDeEmpresa & { readonly chamadas: string[] } {
  const chamadas: string[] = [];
  const ok: ResultadoDoComando = { code: 0, output: ['feito pelo pacote'], erros: [] };
  return {
    contrato: VERSAO_DO_CONTRATO_DE_EMPRESA,
    versao: '9.9.9',
    chamadas,
    executar: async (a) => {
      chamadas.push(`executar:${a.command}:${a.posicionais.join(' ')}`);
      return ok;
    },
    aprovarGateComChave: async () => {
      chamadas.push('chave');
      return ok;
    },
    envioAutomatico: async (_c, _o, gravado) => {
      chamadas.push('envio');
      return gravado;
    },
    sincronizar: async () => {
      chamadas.push('sync');
      return { code: 0, output: [], erros: [] };
    },
    lembretes: async () => ['lembrete do pacote'],
    verificarEvidenciaDaEmpresa: async () => ({ code: 0, output: ['evidência da empresa confere'], erros: [] }),
    assinarEvidencia: (_chave, hash) => ({ assinatura: `assinado:${hash}`, impressao: 'sha256:abc' }),
    ...sobre,
  };
}

const liberada = (pedidos: string[] = []): PortaDeLicenca => ({
  exigir: async (r) => {
    pedidos.push(r);
    return { ok: true };
  },
});
const negada = (pedidos: string[] = []): PortaDeLicenca => ({
  exigir: async (r) => {
    pedidos.push(r);
    return { ok: false, mensagem: `sem licença para ${r}` };
  },
});

function contexto(): Contexto {
  return {
    arquivos: arquivosEmMemoria(),
    git: gitEmMemoria({}),
    relogio: relogioFixo('2026-12-20T12:00:00.000Z'),
    identity: identidadeFixa('ana@empresa.com'),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  };
}

async function rodar(argv: string[], extra: Partial<Dependencias> = {}, c: Contexto = contexto()) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(
    argv,
    { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
    {
      criarContexto: async () => c,
      relogio: relogioFixo('2026-12-20T12:00:00.000Z'),
      perguntarNoTerminal: null,
      pastaDoEstado: null,
      ...extra,
    },
  );
  return { code, out: out.join(''), err: err.join(''), c };
}

describe('carregador do pacote de empresa', () => {
  const falha = (codigo: string | undefined, mensagem: string) => async () => {
    throw Object.assign(new Error(mensagem), codigo ? { code: codigo } : {});
  };

  it('pacote ausente: explica como obter, sem tratar como erro do núcleo', async () => {
    const r = await carregarExtensaoDeEmpresa(
      falha('ERR_MODULE_NOT_FOUND', `Cannot find package '${NOME_DO_PACOTE_DE_EMPRESA}' imported from x`),
    );
    expect(r).toMatchObject({ ok: false, motivo: 'ausente' });
    expect(!r.ok && r.mensagem).toContain('license activate');
  });

  it('dependência do pacote faltando não vira "pacote ausente"', async () => {
    const r = await carregarExtensaoDeEmpresa(
      falha('ERR_MODULE_NOT_FOUND', "Cannot find package 'outra-coisa' imported from y"),
    );
    expect(r).toMatchObject({ ok: false, motivo: 'falhou' });
  });

  it('erro ao carregar: mensagem sem caracteres de controle e limitada', async () => {
    const r = await carregarExtensaoDeEmpresa(falha(undefined, `quebrou\u001b[31m${'x'.repeat(1000)}`));
    expect(r).toMatchObject({ ok: false, motivo: 'falhou' });
    expect(!r.ok && r.mensagem).not.toContain('\u001b');
    expect(!r.ok && r.mensagem.length).toBeLessThan(400);
  });

  it('versão de contrato incompatível ou interface incompleta é recusada (falha fechada)', async () => {
    const velha = await carregarExtensaoDeEmpresa(async () => ({ extensao: { ...extensaoFalsa(), contrato: 0 } }));
    expect(velha).toMatchObject({ ok: false, motivo: 'incompativel' });
    expect(!velha.ok && velha.mensagem).toContain('contrato 0');
    const semNada = await carregarExtensaoDeEmpresa(async () => ({}));
    expect(semNada).toMatchObject({ ok: false, motivo: 'incompativel' });
    const incompleta = await carregarExtensaoDeEmpresa(async () => ({
      extensao: { contrato: VERSAO_DO_CONTRATO_DE_EMPRESA, versao: '1.0.0' },
    }));
    expect(incompleta).toMatchObject({ ok: false, motivo: 'incompativel' });
    expect(!incompleta.ok && incompleta.mensagem).toContain('faltam');
  });

  it('pacote que combina é entregue', async () => {
    const e = extensaoFalsa();
    expect(await carregarExtensaoDeEmpresa(async () => ({ extensao: e }))).toEqual({ ok: true, extensao: e });
  });

  it('obterExtensao: null = ausente, objeto = injetado, importador falso = carregador', async () => {
    expect((await obterExtensao({ extensao: null })).ok).toBe(false);
    const e = extensaoFalsa();
    expect(await obterExtensao({ extensao: e })).toEqual({ ok: true, extensao: e });
    expect((await obterExtensao({ importarExtensao: async () => ({ extensao: e }) })).ok).toBe(true);
  });
});

describe('quais comandos são do pacote', () => {
  it('hub, login, approver e os subcomandos de audit que enviam ou conferem', () => {
    for (const c of [
      ['hub', 'status'],
      ['hub', 'init', 'x'],
      ['login'],
      ['approver', 'list'],
      ['audit', 'ship'],
      ['audit', 'archive'],
      ['audit', 'sync'],
      ['audit', 'approvals'],
    ]) {
      expect(ehComandoDeEmpresa(args(...c)), c.join(' ')).toBe(true);
    }
  });
  it('núcleo grátis fica fora: audit repair, evidence, workflow, package', () => {
    for (const c of [
      ['audit', 'repair'],
      ['evidence'],
      ['workflow', 'status', 'x'],
      ['package', 'check', 'p'],
      ['validate'],
    ]) {
      expect(ehComandoDeEmpresa(args(...c)), c.join(' ')).toBe(false);
    }
  });
  it('só o audit sync não falha sem o pacote', () => {
    expect(naoFalhaSemOPacote(args('audit', 'sync'))).toBe(true);
    expect(naoFalhaSemOPacote(args('hub', 'status'))).toBe(false);
  });
});

describe('main sem o pacote de empresa', () => {
  it('comando de leitura do hub: recusa com a explicação, sem licença nem arquivo tocado', async () => {
    const pedidos: string[] = [];
    const r = await rodar(['hub', 'status'], { extensao: null, licenca: negada(pedidos) });
    expect(r.code).toBe(1);
    expect(r.err).toContain('não está instalado');
    expect(pedidos).toEqual([]);
  });

  it('comando pago sem licença: o portão nega ANTES de procurar o pacote', async () => {
    const e = extensaoFalsa();
    const pedidos: string[] = [];
    const r = await rodar(['hub', 'init', 'auditoria'], { extensao: e, licenca: negada(pedidos) });
    expect(r.code).toBe(1);
    expect(r.err).toContain('sem licença para hub');
    expect(e.chamadas).toEqual([]);
  });

  it('hub setup também é pago: sem licença o portão nega antes de rodar o pacote', async () => {
    const e = extensaoFalsa();
    const pedidos: string[] = [];
    const r = await rodar(['hub', 'setup', 'acme'], { extensao: e, licenca: negada(pedidos) });
    expect(r.code).toBe(1);
    expect(r.err).toContain('sem licença para hub');
    expect(e.chamadas).toEqual([]);
  });

  it('comando pago com licença e sem pacote: explica como obter o pacote (código 1)', async () => {
    const r = await rodar(['hub', 'init', 'auditoria'], { extensao: null, licenca: liberada() });
    expect(r.code).toBe(1);
    expect(r.err).toContain('@ezproof/empresa');
  });

  it('audit sync sem pacote só avisa e sai com 0 (nunca trava o hook)', async () => {
    const r = await rodar(['audit', 'sync'], { extensao: null, licenca: negada() });
    expect(r.code).toBe(0);
    expect(r.err).toContain('não está instalado');
  });

  it('audit repair e evidence continuam no núcleo, sem pacote e sem licença', async () => {
    const c = contexto();
    await init(c, { dryRun: false });
    const r = await rodar(['audit', 'repair', '--dry-run'], { extensao: null, licenca: negada() }, c);
    expect(r.code).toBe(0);
    const e = await rodar(['evidence', '--output', 'ev'], { extensao: null, licenca: negada() }, c);
    expect(e.code, e.err).toBe(0);
    expect(await c.arquivos.existe('ev/manifest.json')).toBe(true);
  });

  it('evidence --sign: portão primeiro; depois exige o pacote; com ele a assinatura vem do pacote', async () => {
    const c = contexto();
    await init(c, { dryRun: false });
    const semLicenca = await rodar(
      ['evidence', '--sign', '--output', 'e1'],
      { extensao: extensaoFalsa(), licenca: negada() },
      c,
    );
    expect(semLicenca.code).toBe(1);
    expect(semLicenca.err).toContain('sem licença para relatorio-assinado');
    const semPacote = await rodar(['evidence', '--sign', '--output', 'e2'], { extensao: null, licenca: liberada() }, c);
    expect(semPacote.code).toBe(1);
    expect(semPacote.err).toContain('@ezproof/empresa');
    expect(await c.arquivos.existe('e2/manifest.json')).toBe(false);
    const com = await rodar(
      ['evidence', '--sign', '--output', 'e3'],
      { extensao: extensaoFalsa(), licenca: liberada() },
      c,
    );
    expect(com.code, com.err).toBe(0);
    expect(await c.arquivos.read('e3/manifest.sigstore.json')).toMatch(/^assinado:sha256:/);
    expect(com.out).toContain('sha256:abc');
  });

  it('evidence verify de evidência da empresa: sem pacote recusa explicando; com pacote delega', async () => {
    const pasta = arquivosEmMemoria({ 'company-manifest.json': '{}' });
    const verifica = async () => pasta;
    const sem = await rodar(['evidence', 'verify', 'p'], { extensao: null, criarArquivosDe: verifica });
    expect(sem.code).toBe(1);
    expect(sem.err).toContain('@ezproof/empresa');
    const com = await rodar(['evidence', 'verify', 'p'], { extensao: extensaoFalsa(), criarArquivosDe: verifica });
    expect(com.out).toContain('evidência da empresa confere');
  });

  it('aprovar G1/G3 com a chave externa sem o pacote: recusa e nada é gravado', async () => {
    const c = contexto();
    await init(c, { dryRun: false });
    const r = await rodar(
      ['workflow', 'step', 'item-1', 'G1', 'approved', '--agent', 'human', '--with-key'],
      { extensao: null },
      c,
    );
    expect(r.code).toBe(1);
    expect(r.err).toContain('@ezproof/empresa');
  });
});

describe('main com o pacote de empresa', () => {
  it('delega o comando ao pacote e devolve o código e a saída dele', async () => {
    const e = extensaoFalsa();
    const pedidos: string[] = [];
    const r = await rodar(['hub', 'dashboard'], { extensao: e, licenca: liberada(pedidos) });
    expect(r.code).toBe(0);
    expect(r.out).toContain('feito pelo pacote');
    expect(e.chamadas).toEqual(['executar:hub:dashboard']);
    expect(pedidos).toEqual(['hub']);
  });

  it('o código de saída do pacote vale (falha dele = falha da CLI)', async () => {
    const e = extensaoFalsa({ executar: async () => ({ code: 1, output: [], erros: ['deu ruim lá dentro'] }) });
    const r = await rodar(['login'], { extensao: e, licenca: liberada() });
    expect(r.code).toBe(1);
    expect(r.err).toContain('deu ruim lá dentro');
  });

  it('pacote com contrato incompatível: recusa o comando em vez de rodar', async () => {
    const r = await rodar(['hub', 'status'], {
      licenca: liberada(),
      importarExtensao: async () => ({ extensao: { ...extensaoFalsa(), contrato: 7 } }),
    });
    expect(r.code).toBe(1);
    expect(r.err).toContain('contrato 7');
  });

  it('workflow step: com o pacote e o hub configurado, o envio automático roda depois do passo gravado', async () => {
    const e = extensaoFalsa();
    const c = contexto();
    await init(c, { dryRun: false });
    await c.arquivos.gravar('.harness/audit-hub.json', '{}');
    const r = await rodar(
      ['workflow', 'step', 'item-1', 'E0', 'requested', '--agent', 'arquiteto'],
      { extensao: e },
      c,
    );
    expect(r.code, r.err).toBe(0);
    expect(e.chamadas).toEqual(['envio']);
  });
});

describe('portões novos: compartilhar pacote na empresa (ADR-0054)', () => {
  it('package sign pede o recurso pacotes-da-empresa; package new e check continuam grátis', async () => {
    const pedidos: string[] = [];
    const sign = await rodar(['package', 'sign', 'pasta'], { extensao: null, licenca: negada(pedidos) });
    expect(sign.code).toBe(1);
    expect(pedidos).toEqual(['pacotes-da-empresa']);
    const livre: string[] = [];
    await rodar(['package', 'check', 'pasta'], { extensao: null, licenca: negada(livre) });
    expect(livre).toEqual([]);
  });

  it('search no catálogo próprio pede licença; no oficial não', async () => {
    const config = (repository: string) => ({
      configVersion: 0,
      catalog: { repository, repositoryId: '1', workflow: 'assinar-catalogo.yml' },
    });
    const c = contexto();
    await init(c, { dryRun: false });
    const base = JSON.parse(await c.arquivos.read('.harness/config.json'));
    const proprio: string[] = [];
    await c.arquivos.gravar(
      '.harness/config.json',
      JSON.stringify({ ...base, catalog: config('https://github.com/acme/catalogo').catalog }),
    );
    const r = await rodar(['search', 'x'], { extensao: null, licenca: negada(proprio) }, c);
    expect(r.code).toBe(1);
    expect(proprio).toEqual(['pacotes-da-empresa']);
    const oficial: string[] = [];
    await c.arquivos.gravar(
      '.harness/config.json',
      JSON.stringify({
        ...base,
        catalog: config('https://github.com/educarvalhoo/ezproof-catalogo').catalog,
      }),
    );
    await rodar(['search', 'x'], { extensao: null, licenca: negada(oficial) }, c);
    expect(oficial).toEqual([]);
  });
});

describe('hooks de sessão e o pacote de empresa', () => {
  const sessao = (c: Contexto, extra: Partial<Dependencias>) =>
    executarHookDeSessao('session-start', c, {
      pastaDoEstado: null,
      ultimaAtualizacao: null,
      atualizarOficiais: async () => ({ code: 0, output: [], erros: [] }),
      ...extra,
    });

  it('sem hub configurado o pacote nem é procurado: silêncio e nenhum import', async () => {
    let importou = false;
    const r = await sessao(contexto(), {
      importarExtensao: async () => {
        importou = true;
        return {};
      },
    });
    expect(importou).toBe(false);
    expect(r).toEqual({ code: 0, output: [], erros: [] });
  });

  it('sem pacote, mas com o envio configurado: avisa que está parado (e sai com 0)', async () => {
    const c = contexto();
    await c.arquivos.gravar('.harness/audit-hub.json', '{}');
    const r = await sessao(c, { extensao: null });
    expect(r.code).toBe(0);
    expect(r.erros.join()).toContain('envio automático ao hub está parado');
  });

  it('com o pacote: sincroniza e soma os lembretes dele', async () => {
    const e = extensaoFalsa();
    const c = contexto();
    await c.arquivos.gravar('.harness/audit-hub.json', '{}');
    const r = await sessao(c, { extensao: e });
    expect(e.chamadas).toEqual(['sync']);
    expect(r.output).toContain('lembrete do pacote');
  });

  it('pacote que não carrega (erro dentro dele) avisa em vez de calar', async () => {
    const c = contexto();
    await c.arquivos.gravar('.harness/audit-hub.json', '{}');
    const r = await sessao(c, {
      importarExtensao: async () => {
        throw new Error('boom');
      },
    });
    expect(r.code).toBe(0);
    expect(r.erros.join()).toContain('boom');
  });
});

describe('workflow step e o pacote de empresa', () => {
  const passo = ['workflow', 'step', 'item-1', 'E0', 'requested', '--agent', 'arquiteto'];

  it('projeto sem hub configurado: o pacote nem é carregado (núcleo grátis intocado)', async () => {
    let importou = false;
    const c = contexto();
    await init(c, { dryRun: false });
    const r = await rodar(
      passo,
      {
        importarExtensao: async () => {
          importou = true;
          return {};
        },
      },
      c,
    );
    expect(r.code, r.err).toBe(0);
    expect(importou).toBe(false);
  });

  it('hub configurado e pacote quebrado: o passo é gravado e o aviso diz que o envio parou', async () => {
    const c = contexto();
    await init(c, { dryRun: false });
    await c.arquivos.gravar('.harness/audit-hub.json', '{}');
    const r = await rodar(passo, { extensao: null }, c);
    expect(r.code, r.err).toBe(0);
    expect(r.err).toContain('envio automático ao hub está parado');
  });
});

describe('carga restrita à instalação do ezproof (pacote plantado em pasta acima não vale)', () => {
  it('a pasta de instalação é o node_modules onde o ezproof está, ou o do repositório em desenvolvimento', () => {
    expect(
      pastaDeInstalacaoDoEzProof('/x/node_modules/ezproof/dist/cli/extensao-de-empresa.js').replace(/\\/g, '/'),
    ).toMatch(/\/x\/node_modules$/);
    expect(pastaDeInstalacaoDoEzProof('/dev/ezproof/dist/cli/extensao-de-empresa.js').replace(/\\/g, '/')).toMatch(
      /\/dev\/ezproof\/node_modules$/,
    );
  });

  it('pacote que existe só fora da pasta de instalação é tratado como ausente (não executa)', async () => {
    // "yaml" resolve a partir daqui (está no node_modules do repositório), mas a pasta de instalação inventada não o contém.
    const importar = importadorRestritoA('/pasta/que/nao/e/a/do/ezproof');
    await expect(importar('yaml')).rejects.toMatchObject({ code: 'ERR_MODULE_NOT_FOUND' });
    const r = await carregarExtensaoDeEmpresa(importar);
    expect(r).toMatchObject({ ok: false, motivo: 'ausente' });
  });

  it('o mesmo pacote DENTRO da pasta de instalação é carregado', async () => {
    const dentro = importadorRestritoA(pastaDeInstalacaoDoEzProof());
    const modulo = (await dentro('yaml')) as Record<string, unknown>;
    expect(typeof modulo.parse).toBe('function');
  });

  it('pacote que não existe em lugar nenhum continua ausente', async () => {
    const r = await carregarExtensaoDeEmpresa(importadorRestritoA(pastaDeInstalacaoDoEzProof()));
    expect(r).toMatchObject({ ok: false, motivo: 'ausente' });
  });
});

describe('comandos grátis não carregam o pacote de empresa', () => {
  it('doctor, validate e list rodam sem tocar no import', async () => {
    const c = contexto();
    await init(c, { dryRun: false });
    let importou = false;
    const extra = {
      importarExtensao: async () => {
        importou = true;
        return {};
      },
    };
    for (const cmd of [['doctor'], ['validate'], ['list']]) {
      await rodar(cmd, extra, c);
    }
    expect(importou).toBe(false);
  });
  it('hub report aceita --key (chave pública do relatório do auditor); comando sem relação continua recusando', () => {
    const r = lerArgumentos(['hub', 'report', 'relatorio.html', '--key', 'pub.pem']);
    expect(typeof r).not.toBe('string');
    expect((r as Argumentos).posicionais).toEqual(['report', 'relatorio.html']);
    expect((r as Argumentos).key).toBe('pub.pem');
    expect(typeof lerArgumentos(['status', '--key', 'pub.pem'])).toBe('string');
    // Nos outros comandos do hub a opção de chaves é --keys; --key não pode ser aceito e ignorado.
    for (const sub of ['verify', 'evidence', 'serve', 'status'])
      expect(lerArgumentos(['hub', sub, '--key', 'pub.pem']), sub).toMatch(/--key/);
    expect(typeof lerArgumentos(['hub', '--key', 'pub.pem'])).toBe('string');
    expect(typeof lerArgumentos(['hub', 'report', 'relatorio.html', '--key'])).toBe('string');
  });
});
