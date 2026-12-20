// Sprint 34 (ADR-0052): o ez-ai faz sozinho os passos que o dev fazia à mão.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { lerArgumentos } from '../../src/cli/args.js';
import { type Dependencias, main } from '../../src/cli/main.js';
import { lembretes } from '../../src/cli/sessao.js';
import { fragmentoDeHook } from '../../src/core/adaptadores/configuracao.js';
import {
  atualizarOficiais,
  type Contexto,
  configurarProjeto,
  incluirNoHub,
  iniciarHub,
  init,
  nomesOficiais,
  ORIGENS_OFICIAIS,
  registrarEtapa,
  serializarConfiguracao,
  validarConfiguracao,
  validarDestino,
  verificarHub,
} from '../../src/core/index.js';
import { type ExecutorDoHub, limparPacotesIncompletos, publicarNoHub } from '../../src/plataforma/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../helpers/memoria.js';
import { LICENCA_LIBERADA } from '../helpers/licenca.js';

const WF = 'https://github.com/educarvalhoo/workflow-feature';
const SHA = 'a'.repeat(40);
const manifesto = (versao: string) =>
  JSON.stringify({
    manifestVersion: 0,
    name: 'educarvalhoo/workflow-feature',
    version: versao,
    description: 'Workflow de teste',
    license: 'MIT',
    repository: WF,
    components: [{ id: 'wf', type: 'instruction', file: 'instrucoes/w.md' }],
  });
const repos = {
  [WF]: {
    tags: { 'v0.10.0': SHA, 'v0.11.0': 'b'.repeat(40) },
    commits: {
      [SHA]: { 'harness-package.json': manifesto('0.10.0'), 'instrucoes/w.md': 'w' },
      ['b'.repeat(40)]: { 'harness-package.json': manifesto('0.11.0'), 'instrucoes/w.md': 'w2' },
    },
  },
};

function contexto(ator: Contexto['tipoDeAtor'] = 'human'): Contexto {
  return {
    arquivos: arquivosEmMemoria(),
    git: gitEmMemoria(repos),
    relogio: relogioFixo(),
    identity: identidadeFixa('ana@empresa.com'),
    harness: '0.0.0',
    tipoDeAtor: ator,
  };
}

async function executar(args: string[], projeto: Contexto, extra: Partial<Dependencias> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const c = await main(
    args,
    { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
    {
      criarContexto: async () => projeto,
      relogio: relogioFixo(),
      perguntarNoTerminal: null,
      pastaDoEstado: null,
      ultimaAtualizacao: null,
      licenca: LICENCA_LIBERADA,
      ...extra,
    },
  );
  return { c, out: out.join(''), err: err.join('') };
}

const temporarias: string[] = [];
afterEach(() => {
  for (const t of temporarias.splice(0)) rmSync(t, { recursive: true, force: true });
});

describe('destino do hub: novos campos (ADR-0052)', () => {
  const base = { auditHubVersion: 0, repo: 'api' };
  it('aceita auto always, push no git e archive after-ship só com confirmação possível', () => {
    const ok = validarDestino(
      JSON.stringify({
        ...base,
        auto: 'always',
        archive: 'after-ship',
        destination: { kind: 'git', path: '../h', push: true },
      }),
    );
    expect(ok.ok && ok.valor).toMatchObject({ auto: 'always', archive: 'after-ship', destination: { push: true } });
    const semPush = validarDestino(
      JSON.stringify({ ...base, archive: 'after-ship', destination: { kind: 'git', path: '../h' } }),
    );
    expect(!semPush.ok && semPush.erros[0]?.mensagem).toContain('exige "push": true');
    const s3 = validarDestino(
      JSON.stringify({
        ...base,
        archive: 'after-ship',
        destination: { kind: 's3', bucket: 'empresa-aud', region: 'sa-east-1' },
      }),
    );
    expect(s3.ok).toBe(true);
    expect(
      validarDestino(JSON.stringify({ ...base, auto: 'sempre', destination: { kind: 'git', path: 'h' } })).ok,
    ).toBe(false);
    expect(validarDestino(JSON.stringify({ ...base, destination: { kind: 'git', path: 'h', push: 'sim' } })).ok).toBe(
      false,
    );
  });
});

/** Git falso do clone do hub: grava cada chamada e responde pelo roteiro. */
function gitFalso(roteiro: (args: readonly string[]) => { code: number; stdout?: string; stderr?: string }) {
  const chamadas: string[][] = [];
  const git: ExecutorDoHub = async (args) => {
    chamadas.push([...args]);
    if (args[0] === 'rev-parse' && args[1] === '--show-toplevel')
      return { code: 0, stdout: '/memoria/hub\n', stderr: '' };
    const r = roteiro(args);
    return { code: r.code, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
  };
  return { git, chamadas };
}

describe('push automático do hub em Git', () => {
  it('commit só da pasta da corrente, push e confere HEAD = @{u}', async () => {
    const { git, chamadas } = gitFalso((a) =>
      a[0] === 'diff' ? { code: 1 } : a[0] === 'rev-parse' ? { code: 0, stdout: 'abc\n' } : { code: 0 },
    );
    const ignorado = gitFalso((a) =>
      a[0] === 'status' ? { code: 0, stdout: '!! repos/api/c1/p/events.jsonl\n' } : { code: 0 },
    );
    const comIgnorado = await publicarNoHub('/memoria/hub', 'repos/api/c1', 'm', ignorado.git);
    expect(comIgnorado.confirmado).toBe(false);
    expect(comIgnorado.erro).toContain('fora do commit');
    expect(ignorado.chamadas.some((c) => c[0] === 'push')).toBe(false);
    const r = await publicarNoHub('/memoria/hub', 'repos/api/c1', 'chore(audit): api seq 1-3', git);
    expect(r).toMatchObject({ confirmado: true });
    expect(chamadas).toContainEqual(['add', '--', 'repos/api/c1']);
    expect(chamadas).toContainEqual(['commit', '--no-verify', '-m', 'chore(audit): api seq 1-3', '--', 'repos/api/c1']);
    expect(chamadas.filter((c) => c[0] === 'push')).toHaveLength(1);
  });

  it('remoto andou: pull --rebase e tenta de novo; sem upstream, para e explica', async () => {
    let pushes = 0;
    const { git, chamadas } = gitFalso((a) => {
      if (a[0] === 'push') return pushes++ === 0 ? { code: 1, stderr: 'rejected (fetch first)' } : { code: 0 };
      if (a[0] === 'rev-parse') return { code: 0, stdout: 'x\n' };
      return { code: 0 };
    });
    expect((await publicarNoHub('/memoria/hub', 'repos/api/c1', 'm', git)).confirmado).toBe(true);
    expect(chamadas).toContainEqual(['pull', '--rebase', '--autostash']);
    const sem = gitFalso((a) =>
      a[0] === 'push' ? { code: 128, stderr: 'fatal: The current branch has no upstream' } : { code: 0 },
    );
    const r = await publicarNoHub('/memoria/hub', 'repos/api/c1', 'm', sem.git);
    expect(r.confirmado).toBe(false);
    expect(r.erro).toContain('git push falhou');
  });

  it('recusa caminho estranho, mensagem com controle e pasta que não é raiz de clone', async () => {
    const { git } = gitFalso(() => ({ code: 0 }));
    expect((await publicarNoHub('/memoria/hub', '../x/y', 'm', git)).erro).toContain('inesperado');
    expect((await publicarNoHub('/memoria/hub', 'repos/api/c1', 'a\nb', git)).erro).toContain('mensagem');
    const fora: ExecutorDoHub = async () => ({ code: 0, stdout: '/outro\n', stderr: '' });
    expect((await publicarNoHub('/memoria/hub', 'repos/api/c1', 'm', fora)).erro).toContain(
      'dentro de outro repositório',
    );
  });

  it('clone dentro do projeto é achado pelo caminho real (symlink)', async () => {
    const { cloneDentroDoProjeto } = await import('../../src/plataforma/index.js');
    const raiz = mkdtempSync(join(tmpdir(), 'ez-proj-'));
    const fora = mkdtempSync(join(tmpdir(), 'ez-fora-'));
    temporarias.push(raiz, fora);
    mkdirSync(join(raiz, 'hub'));
    symlinkSync(join(raiz, 'hub'), join(fora, 'atalho'), process.platform === 'win32' ? 'junction' : 'dir');
    const git: ExecutorDoHub = async () => ({ code: 1, stdout: '', stderr: '' });
    expect(await cloneDentroDoProjeto(join(fora, 'atalho'), raiz, git)).toBe(true);
    expect(await cloneDentroDoProjeto(fora, raiz, git)).toBe(false);
    const gitDentro: ExecutorDoHub = async () => ({ code: 0, stdout: `${join(raiz, 'hub', '.git')}\n`, stderr: '' });
    expect(await cloneDentroDoProjeto(fora, raiz, gitDentro)).toBe(true);
    // Link DENTRO do projeto apontando para um clone de fora: recusado pelo texto (o agente trocaria o link).
    symlinkSync(fora, join(raiz, 'link-hub'), process.platform === 'win32' ? 'junction' : 'dir');
    expect(await cloneDentroDoProjeto(join(raiz, 'link-hub'), raiz, git)).toBe(true);
    const { cloneForaDoProjeto } = await import('../../src/plataforma/index.js');
    expect(await cloneForaDoProjeto(join(fora, '.'), raiz, git)).toBe(realpathSync.native(fora));
    // Pasta do projeto que começa com ".." continua dentro; o projeto dentro do clone (clone "..") também é recusado.
    mkdirSync(join(raiz, '..hub'));
    expect(await cloneDentroDoProjeto(join(raiz, '..hub'), raiz, git)).toBe(true);
    expect(await cloneDentroDoProjeto(join(raiz, '..'), raiz, git)).toBe(true);
    const { relativoDentro } = await import('../../src/plataforma/git-do-hub.js');
    expect([relativoDentro('..hub'), relativoDentro('..'), relativoDentro(join('..', 'x'))]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('tira só pacote incompleto e nunca commitado (Git de verdade)', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'ez-hub-'));
    temporarias.push(pasta);
    const g = (...a: string[]) => execFileSync('git', a, { cwd: pasta, stdio: 'pipe' });
    g('init', '-q');
    g('config', 'user.email', 't@t');
    g('config', 'user.name', 't');
    mkdirSync(join(pasta, 'repos/api/c1/p-1-2'), { recursive: true });
    writeFileSync(join(pasta, 'repos/api/c1/p-1-2/manifest.json'), '{}');
    writeFileSync(join(pasta, 'repos/api/c1/p-1-2/events.jsonl'), '{}');
    g('add', '-A');
    g('commit', '-q', '-m', 'p1');
    mkdirSync(join(pasta, 'repos/api/c1/p-3-4'), { recursive: true });
    writeFileSync(join(pasta, 'repos/api/c1/p-3-4/events.jsonl'), '{}');
    mkdirSync(join(pasta, 'repos/api/c1/p-5-6'), { recursive: true });
    writeFileSync(join(pasta, 'repos/api/c1/p-5-6/events.jsonl'), '{}');
    writeFileSync(join(pasta, 'repos/api/c1/p-5-6/manifest.json'), '{}');
    expect(await limparPacotesIncompletos(pasta, 'api')).toEqual([]); // recente: outro envio pode estar gravando
    const tirados = await limparPacotesIncompletos(pasta, 'api', undefined, undefined, 0);
    expect(tirados).toEqual(['repos/api/c1/p-3-4']);
    expect(existsSync(join(pasta, 'repos/api/c1/p-3-4'))).toBe(false);
    expect(existsSync(join(pasta, 'repos/api/c1/p-5-6/manifest.json'))).toBe(true);
    expect(existsSync(join(pasta, 'repos/api/c1/p-1-2/events.jsonl'))).toBe(true);
    expect(await limparPacotesIncompletos(pasta, '../x')).toEqual([]);
  });
});

async function projetoComHub(auto: string) {
  const c = contexto();
  await init(c, { dryRun: false });
  const hub = arquivosEmMemoria();
  const h = { arquivos: hub, relogio: relogioFixo(), harness: '0.0.0' };
  await iniciarHub(h, 'empresa', false);
  await incluirNoHub(h, 'api', undefined, false);
  await c.arquivos.gravar(
    '.harness/audit-hub.json',
    JSON.stringify({
      auditHubVersion: 0,
      repo: 'api',
      auto,
      destination: { kind: 'server', url: 'https://hub.empresa.com' },
    }),
  );
  return { c, hub, h, deps: { abrirHubRemoto: async () => hub } satisfies Partial<Dependencias> };
}

describe('envio automático com auto: always, audit sync e hooks de sessão', () => {
  it('envia depois de qualquer etapa e o audit sync manda o que faltou', async () => {
    const { c, h, deps } = await projetoComHub('always');
    const e1 = await executar(['workflow', 'step', 'x', 'E1', 'executed', '--agent', 'arquiteto'], c, deps);
    expect(e1.c, e1.err).toBe(0);
    expect(e1.out).toContain('envio automático ao hub (auto: always)');
    expect((await verificarHub(h)).code).toBe(0);
    await registrarEtapa(c, { item: 'x', step: 'E2', result: 'executed', agent: 'a' });
    const sync = await executar(['audit', 'sync'], c, deps);
    expect(sync.c, sync.err).toBe(0);
    expect(sync.out).toContain('Enviado ao hub');
    expect((await executar(['audit', 'sync'], c, deps)).out).toContain('Nada novo');
  });

  it('after-gate não envia em etapa comum; sync desligado só informa', async () => {
    const { c, deps } = await projetoComHub('after-gate');
    const e1 = await executar(['workflow', 'step', 'x', 'E1', 'executed', '--agent', 'a'], c, deps);
    expect(e1.out).not.toContain('envio automático');
    expect((await executar(['audit', 'sync'], c, deps)).out).toContain('desligado');
  });

  it('falha no envio vira aviso, fica no estado e aparece como lembrete', async () => {
    const { c } = await projetoComHub('always');
    const estado = mkdtempSync(join(tmpdir(), 'ez-estado-'));
    temporarias.push(estado);
    const r = await executar(['audit', 'sync'], c, {
      abrirHubRemoto: async () => {
        throw new Error('rede fora');
      },
      pastaDoEstado: estado,
    });
    expect(r.c).toBe(0);
    expect(r.err).toContain('rede fora');
    expect((await lembretes(c, estado)).join('\n')).toContain('último envio automático ao hub falhou');
  });

  it('session-end grava o consumo da sessão e o cost mostra; session-start atualiza e envia', async () => {
    const { c, deps } = await projetoComHub('always');
    await registrarEtapa(c, { item: 'x', step: 'E1', result: 'executed', agent: 'a' });
    const pasta = mkdtempSync(join(tmpdir(), 'ez-tr-'));
    temporarias.push(pasta);
    const transcript = join(pasta, 't.jsonl');
    writeFileSync(
      transcript,
      `${JSON.stringify({ message: { id: 'm1', model: 'claude-x', usage: { input_tokens: 10, output_tokens: 5 } } })}\n`,
    );
    const fim = await executar(['hook', 'session-end'], c, {
      ...deps,
      lerEntrada: async () => JSON.stringify({ session_id: 's-1', transcript_path: transcript }),
    });
    expect(fim.c, fim.err).toBe(0);
    expect(fim.out).toContain('.harness/usage/sessions/s-1.json');
    expect(fim.out).toContain('Enviado ao hub');
    expect((await executar(['cost'], c)).out).toContain(
      'sessões medidas pelo hook de fim de sessão: 1, entrada 10, saída 5',
    );
    let atualizou = 0;
    const inicio = await executar(['hook', 'session-start'], c, {
      ...deps,
      atualizarOficiais: async () => {
        atualizou++;
        return { code: 0, output: ['pacotes oficiais atualizados'], erros: [] };
      },
    });
    expect(inicio.c).toBe(0);
    expect(atualizou).toBe(1);
    expect(inicio.out).toContain('pacotes oficiais atualizados');
    // Uma vez por dia: com o controle dizendo "agora há pouco", não atualiza de novo.
    await executar(['hook', 'session-start'], c, {
      ...deps,
      ultimaAtualizacao: { ler: async () => '2026-11-02T11:00:00.000Z', gravar: async () => undefined },
      atualizarOficiais: async () => {
        atualizou++;
        return { code: 0, output: [], erros: [] };
      },
    });
    expect(atualizou).toBe(1);
    // Data ilegível conta como vencida; falha (rede fora) não marca o dia, então a próxima sessão tenta de novo.
    const gravadas: string[] = [];
    const controleRuim = { ler: async () => 'lixo', gravar: async (v: string) => void gravadas.push(v) };
    await executar(['hook', 'session-start'], c, {
      ...deps,
      ultimaAtualizacao: controleRuim,
      atualizarOficiais: async () => {
        atualizou++;
        return { code: 0, output: [], erros: ['aviso: a atualização automática dos pacotes oficiais parou'] };
      },
    });
    expect(atualizou).toBe(2);
    expect(gravadas).toEqual([]);
    expect((await executar(['hook', 'outro'], c)).c).toBe(1);
    // Entrada ruim não trava a sessão.
    expect((await executar(['hook', 'session-end'], c, { ...deps, lerEntrada: async () => '{x' })).c).toBe(0);
  });
});

describe('arquivamento automático e trava', () => {
  it('agente nunca arquiva, nem no automático; clone dentro do projeto recusa o push', async () => {
    const { enviarEPublicar } = await import('../../src/cli/empresa.js');
    const { c, hub } = await projetoComHub('always');
    const agente = { ...c, tipoDeAtor: 'agent' as const };
    await registrarEtapa(c, { item: 'x', step: 'E1', result: 'executed', agent: 'a' });
    const destino = validarDestino(
      JSON.stringify({
        auditHubVersion: 0,
        repo: 'api',
        archive: 'after-ship',
        destination: { kind: 'server', url: 'https://h' },
      }),
    );
    if (!destino.ok) throw new Error('destino');
    const r = await enviarEPublicar(
      agente,
      { ok: true, hub, repo: 'api', destino: destino.valor, push: false },
      { dryRun: false, arquivar: true },
      { pastaDoEstado: null },
    );
    expect(r.output.join('\n')).toContain('fica para quando você rodar');
    const loop = validarDestino(
      JSON.stringify({
        auditHubVersion: 0,
        repo: 'api',
        archive: 'after-ship',
        destination: { kind: 'server', url: 'http://127.0.0.1:9999' },
      }),
    );
    if (!loop.ok) throw new Error('destino');
    const rl = await enviarEPublicar(
      c,
      { ok: true, hub, repo: 'api', destino: loop.valor, push: false },
      { dryRun: false, arquivar: true },
      { pastaDoEstado: null },
    );
    expect(rl.output.join('\n')).toContain('loopback');
    // Pessoa + servidor remoto: o envio aceito confirma e o arquivamento roda (sem mês fechado, nada a tirar).
    let arquivou = false;
    const remoto = await enviarEPublicar(
      c,
      { ok: true, hub, repo: 'api', destino: destino.valor, push: false },
      { dryRun: false, arquivar: true },
      { pastaDoEstado: null },
    );
    arquivou = !remoto.output.join('\n').includes('fica para quando') && !remoto.output.join('\n').includes('loopback');
    expect(arquivou).toBe(true);
    expect(remoto.output.join('\n')).toMatch(/arquiv/i);
    // Git com push que não confirmou: não arquiva e sai com erro.
    const semConfirmar: ExecutorDoHub = async (a) =>
      a.includes('push') ? { code: 1, stdout: '', stderr: 'fatal: rede fora' } : { code: 0, stdout: '', stderr: '' };
    const gitDestino = validarDestino(
      JSON.stringify({
        auditHubVersion: 0,
        repo: 'api',
        archive: 'after-ship',
        destination: { kind: 'git', path: '../fora', push: true },
      }),
    );
    if (!gitDestino.ok) throw new Error('destino');
    const { enviarEPublicarSemTravaParaTeste } = await import('../../src/cli/empresa.js');
    const g = await enviarEPublicarSemTravaParaTeste(
      c,
      { ok: true, hub, repo: 'api', destino: gitDestino.valor, clone: '/fora-do-projeto', push: true },
      { dryRun: false, arquivar: true },
      { pastaDoEstado: null, gitDoHub: semConfirmar },
    );
    expect(g.code).toBe(1);
    expect(g.output.join('\n')).not.toMatch(/arquivad/i);
    const dentro = await enviarEPublicar(
      c,
      { ok: true, hub, repo: 'api', clone: `${c.arquivos.raiz}/hub`, push: true },
      { dryRun: false },
      { pastaDoEstado: null },
    );
    expect(dentro.erros[0]).toContain('dentro do projeto');
    const estado = mkdtempSync(join(tmpdir(), 'ez-trava-'));
    temporarias.push(estado);
    const { arquivoDoEstado } = await import('../../src/cli/empresa.js');
    mkdirSync(join(estado, 'sync'), { recursive: true });
    writeFileSync(`${arquivoDoEstado(c.arquivos.raiz, estado)}.lock`, '');
    const travado = await enviarEPublicar(
      c,
      { ok: true, hub, repo: 'api', clone: '/fora/hub', push: true },
      { dryRun: false },
      { pastaDoEstado: estado },
    );
    expect(travado.output[0]).toContain('outro envio deste projeto está em andamento');
  });
});

describe('setup e pacotes oficiais (ADR-0052)', () => {
  it('as origens oficiais estão liberadas sem allowedSources', () => {
    expect(ORIGENS_OFICIAIS).toContain(WF);
    expect(ORIGENS_OFICIAIS).not.toContain('https://github.com/educarvalhoo/ez-ai-catalogo');
  });

  it('setup faz init, catálogo, autoUpdate, add na versão mais nova e apply', async () => {
    const c = contexto();
    const seco = await configurarProjeto(c, { with: [], acceptPermissions: false, dryRun: true });
    expect(seco.output.join('\n')).toContain('dry-run');
    expect(await c.arquivos.existe('.harness/config.json')).toBe(false);
    const r = await configurarProjeto(c, { with: [], acceptPermissions: false, dryRun: false });
    expect(r.code, r.erros.join('\n')).toBe(0);
    const cfg = validarConfiguracao(await c.arquivos.read('.harness/config.json'));
    expect(cfg.ok && cfg.valor).toMatchObject({
      autoUpdate: 'official',
      catalog: { repository: 'https://github.com/educarvalhoo/ez-ai-catalogo' },
      packages: [{ name: 'educarvalhoo/workflow-feature', version: '>=0.1.0 <1.0.0' }],
    });
    expect(await c.arquivos.read('.harness/lock.json')).toContain('"version": "0.11.0"');
    expect(cfg.ok && nomesOficiais(cfg.valor)).toEqual(['educarvalhoo/workflow-feature']);
    const de_novo = await configurarProjeto(c, { with: [], acceptPermissions: false, dryRun: false });
    expect(de_novo.output.join('\n')).toContain('já registrado');
    expect(
      (await configurarProjeto(c, { with: ['policy-xyz'], acceptPermissions: false, dryRun: false })).erros[0],
    ).toContain('desconhecido');
  });

  it('atualização automática recusa pacote sem assinatura e só avisa', async () => {
    const c = contexto();
    await configurarProjeto(c, { with: [], acceptPermissions: false, dryRun: false });
    const r = await atualizarOficiais(c);
    expect(r.code).toBe(0);
    expect(r.erros.join('\n')).toContain('sem assinatura conferida');
    const desligado = contexto();
    await init(desligado, { dryRun: false });
    expect(await atualizarOficiais(desligado)).toEqual({ code: 0, output: [], erros: [] });
  });

  it('setup pela CLI e opções novas', async () => {
    const c = contexto();
    const r = await executar(['setup'], c);
    expect(r.c, r.err).toBe(0);
    expect(r.out).toContain('Pronto.');
    expect(lerArgumentos(['setup', '--with', 'policy-soc2,policy-iso27001'])).toMatchObject({
      with: ['policy-soc2', 'policy-iso27001'],
    });
    expect(lerArgumentos(['audit', 'ship', '--push'])).toMatchObject({ push: true });
    expect(typeof lerArgumentos(['list', '--push'])).toBe('string');
    expect(typeof lerArgumentos(['hook', 'session-end', '--dry-run'])).toBe('string');
  });

  it('add e remove não apagam trustedHosts', () => {
    const texto = JSON.stringify({
      configVersion: 0,
      environments: ['claude-code'],
      allowedSources: [],
      packages: {},
      trustedHosts: [{ host: 'git.empresa.com', kind: 'ghes' }],
    });
    const lido = validarConfiguracao(texto);
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const de_novo = validarConfiguracao(serializarConfiguracao(lido.valor));
    expect(de_novo.ok && de_novo.valor).toMatchObject({ trustedHosts: [{ host: 'git.empresa.com' }] });
  });
});

describe('hooks de sessão e hub fetch', () => {
  it('hook de sessão sai sem onFailure block e com prazo maior', () => {
    const modelo = {
      arquivoDeHooks: '.claude/settings.json',
      arquivoDeMcp: '.mcp.json',
      eventos: {
        'before-tool': 'PreToolUse',
        'after-tool': 'PostToolUse',
        'prompt-submit': 'UserPromptSubmit',
        'session-start': 'SessionStart',
        'session-end': 'SessionEnd',
      },
      raizDosPacotes: '.harness/packages',
      extrasDoHook: { onFailure: 'block' },
    } as const;
    const componente = (event: 'session-end' | 'before-tool') => ({
      id: 'h',
      type: 'hook' as const,
      file: 'hooks/s.mjs',
      event,
      command: { program: 'node', arguments: ['hooks/s.mjs'] },
      permissions: {
        configureEnvironment: ['.claude/settings.json'],
        read: [],
        write: [],
        execute: [],
        network: [],
        secrets: [],
      },
    });
    const entrada = {
      manifesto: { name: 'educarvalhoo/workflow-feature' },
      arquivos: new Map([['hooks/s.mjs', '']]),
    } as never;
    const sessao = fragmentoDeHook(modelo, entrada, componente('session-end') as never);
    expect('fragmento' in sessao && sessao.fragmento.valor).toMatchObject({ hooks: [{ timeout: 120 }] });
    expect(JSON.stringify(sessao)).not.toContain('onFailure');
    expect(JSON.stringify(fragmentoDeHook(modelo, entrada, componente('before-tool') as never))).toContain('onFailure');
  });

  it('hub fetch baixa do S3 para uma pasta e acusa arquivo diferente', async () => {
    const c = contexto();
    await init(c, { dryRun: false });
    const remoto = arquivosEmMemoria();
    const h = { arquivos: remoto, relogio: relogioFixo(), harness: '0.0.0' };
    await iniciarHub(h, 'empresa', false);
    await incluirNoHub(h, 'api', undefined, false);
    await remoto.gravar('repos/api/c1/p/manifest.json', '{}');
    const local = arquivosEmMemoria();
    const deps: Partial<Dependencias> = { abrirHubRemoto: async () => remoto, criarArquivosDe: async () => local };
    expect((await executar(['hub', 'fetch', '--output', 'copia'], c, deps)).err).toContain('só vale para destino "s3"');
    await c.arquivos.gravar(
      '.harness/audit-hub.json',
      JSON.stringify({
        auditHubVersion: 0,
        repo: 'api',
        destination: { kind: 's3', bucket: 'empresa-aud', region: 'sa-east-1' },
      }),
    );
    const r = await executar(['hub', 'fetch', '--output', 'copia'], c, deps);
    expect(r.c, r.err).toBe(0);
    expect(await local.read('repos/api/c1/p/manifest.json')).toBe('{}');
    expect(await local.existe('ez-ai-hub.json')).toBe(true);
    await local.gravar('repos/api/c1/p/manifest.json', '{"x":1}');
    const r2 = await executar(['hub', 'fetch', '--output', 'copia'], c, deps);
    expect(r2.c).toBe(1);
    expect(r2.err).toContain('repos/api/c1/p/manifest.json');
    expect((await executar(['hub', 'fetch'], c, deps)).err).toContain('--output');
  });
});
