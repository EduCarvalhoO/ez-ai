import { describe, expect, it } from 'vitest';
import { validarAncora } from '../../../src/core/auditoria/ancora.js';
import { CAMINHO_DA_ANCORA, lerAuditoria, registrarEvento } from '../../../src/core/auditoria/registro.js';
import {
  arquivarNoHub,
  enviarAoHub,
  evidenciaDoHub,
  iniciarHub,
  incluirNoHub,
  statusDoHub,
  verificarHub,
} from '../../../src/core/comandos/hub.js';
import { verificarEvidencia } from '../../../src/core/comandos/evidencia.js';
import { conferirEvidenciaDaEmpresa } from '../../../src/core/hub/evidencia-da-empresa.js';
import { LIMITES_DO_HUB, lotesDeEventos, validarHub, validarManifestoDoPacote } from '../../../src/core/hub/hub.js';
import { type Contexto, type EventoDeAuditoria, init, type Relogio } from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa } from '../../helpers/memoria.js';

function relogioMovel(iso: string): Relogio & { ir(iso: string): void } {
  let agora = new Date(iso);
  return {
    agora: () => agora,
    ir(novo: string) {
      agora = new Date(novo);
    },
  };
}

async function projeto(dev: string, relogio: Relogio, tipo: 'human' | 'agent' = 'human'): Promise<Contexto> {
  const ctx: Contexto = {
    arquivos: arquivosEmMemoria(),
    git: gitEmMemoria({}),
    relogio,
    identity: identidadeFixa(dev),
    harness: '0.0.0',
    tipoDeAtor: tipo,
  };
  await init(ctx, { dryRun: false });
  return ctx;
}

const operacao = {
  type: 'operation' as const,
  result: 'executed' as const,
  data: { command: 'validate', dryRun: false, packages: [] },
};
const etapa = (item: string, step: string, result = 'executed') => ({
  type: 'step' as const,
  result: result as 'executed',
  data: {
    item,
    step,
    agent: 'arquiteto',
    cycle: 0,
    round: 0,
    start: '2026-11-02T12:00:00.000Z',
    end: '2026-11-02T12:00:00.000Z',
  },
});

async function hubCom(...repos: string[]) {
  const relogio = relogioMovel('2026-11-02T12:00:00.000Z');
  const h = { arquivos: arquivosEmMemoria(), relogio, harness: '0.0.0' };
  expect((await iniciarHub(h, 'acme', false)).code).toBe(0);
  for (const r of repos) expect((await incluirNoHub(h, r, `repo ${r}`, false)).code).toBe(0);
  return h;
}

const mapa = (a: unknown): Map<string, string> => (a as { mapa: Map<string, string> }).mapa;
const pacotesNoHub = (h: { arquivos: unknown }) => [...mapa(h.arquivos).keys()].filter((k) => k.startsWith('repos/'));

describe('hub de auditoria (ADR-0049)', () => {
  it('valida ez-ai-hub.json: nomes, repetidos, campos e versão', () => {
    expect(validarHub('{"hubVersion":0,"name":"acme","repositories":[{"name":"api"}]}').ok).toBe(true);
    for (const ruim of [
      '{"hubVersion":1,"name":"acme","repositories":[]}',
      '{"hubVersion":0,"name":"ACME","repositories":[]}',
      '{"hubVersion":0,"name":"acme","repositories":[{"name":"api"},{"name":"api"}]}',
      '{"hubVersion":0,"name":"acme","repositories":[{"name":"../x"}]}',
      '{"hubVersion":0,"name":"acme","repositories":[],"extra":1}',
      '{"hubVersion":0,"name":"acme","repositories":[{"name":"api","x":1}]}',
      '{"hubVersion":0,"name":"acme","repositories":[{"name":"api","description":""}]}',
      '[]',
    ]) {
      expect(validarHub(ruim).ok, ruim).toBe(false);
    }
  });

  it('init grava hub, .gitattributes sem troca de fim de linha e README; não sobrescreve', async () => {
    const h = await hubCom();
    expect(mapa(h.arquivos).get('.gitattributes')).toContain(
      'repos/** -text linguist-generated=true gitlab-generated=true',
    );
    expect(mapa(h.arquivos).has('README.md')).toBe(true);
    expect((await iniciarHub(h, 'acme', false)).code).toBe(1);
    const outro = { ...h, arquivos: arquivosEmMemoria({ '.gitattributes': '* text=auto\n' }) };
    const r = await iniciarHub(outro, 'acme', false);
    expect(r.code).toBe(0);
    expect(r.erros.join()).toContain('repos/** -text');
    expect((await iniciarHub(await hubCom(), 'acme', true)).output[0]).toContain('dry-run');
    expect((await incluirNoHub(h, 'api', undefined, true)).output[0]).toContain('dry-run');
    expect((await incluirNoHub({ ...h, arquivos: arquivosEmMemoria() }, 'api', undefined, false)).code).toBe(1);
  });

  it('ship, verify e evidência da empresa com dois repositórios e dois devs', async () => {
    const relogio = relogioMovel('2026-11-02T12:00:00.000Z');
    const h = await hubCom('api', 'mobile');
    const ana = await projeto('ana@acme.com', relogio);
    const beto = await projeto('beto@acme.com', relogio);
    const mob = await projeto('ana@acme.com', relogio);
    await registrarEvento(ana, operacao);
    await registrarEvento(ana, etapa('item-a', 'E0'));
    await registrarEvento(beto, operacao);
    await registrarEvento(mob, operacao);
    for (const [ctx, repo] of [
      [ana, 'api'],
      [beto, 'api'],
      [mob, 'mobile'],
    ] as const) {
      const r = await enviarAoHub(ctx, h.arquivos, { repo, dryRun: false });
      expect(r.code, r.erros.join()).toBe(0);
      expect(r.output.join('\n')).toContain('git push');
    }
    // Duas correntes de api (um dev cada) em pastas diferentes: sem conflito no Git do hub.
    const correntesApi = new Set(
      pacotesNoHub(h)
        .filter((k) => k.startsWith('repos/api/'))
        .map((k) => k.split('/')[2]),
    );
    expect(correntesApi.size).toBe(2);
    expect((await enviarAoHub(ana, h.arquivos, { repo: 'api', dryRun: false })).output[0]).toContain('Nada novo');
    await registrarEvento(ana, operacao);
    expect((await enviarAoHub(ana, h.arquivos, { repo: 'api', dryRun: true })).output[0]).toContain('dry-run');
    expect((await enviarAoHub(ana, h.arquivos, { repo: 'api', dryRun: false })).output[0]).toContain('seq 3-3');

    const v = await verificarHub(h);
    expect(v.code, v.erros.join('\n')).toBe(0);
    expect(v.output.at(-1)).toContain('3 corrente(s), 5 evento(s)');
    expect((await statusDoHub(h)).code).toBe(0);

    const ev = await evidenciaDoHub(h, { output: 'ev', dryRun: false });
    expect(ev.code, ev.erros.join()).toBe(0);
    const pasta = new Map([...mapa(h.arquivos)].filter(([k]) => k.startsWith('ev/')).map(([k, c]) => [k.slice(3), c]));
    expect(pasta.size).toBe(3 * 4 + 3);
    const conf = conferirEvidenciaDaEmpresa(pasta);
    expect(conf).toMatchObject({ ok: true, eventos: 5, correntes: 3 });
    const relatorio = JSON.parse(pasta.get('company-report.json') ?? '');
    expect(relatorio.totals).toMatchObject({ repositories: 2, chains: 3, events: 5 });
    expect((await evidenciaDoHub(h, { output: 'ev', dryRun: false })).code).toBe(1);
    expect((await evidenciaDoHub(h, { dryRun: true })).output[0]).toContain('dry-run');
    expect((await evidenciaDoHub(h, { from: '2026-12', dryRun: true })).code).toBe(1);
    expect((await evidenciaDoHub(h, { from: '2026-12-02', to: '2026-12-01', dryRun: true })).code).toBe(1);
    const periodo = await evidenciaDoHub(h, { from: '2027-01-01', output: 'vazio', dryRun: false });
    expect(periodo.output[0]).toContain('0 evento(s)');

    // `evidence verify` reconhece a pasta da empresa e acusa adulteração.
    const disco = arquivosEmMemoria(Object.fromEntries(pasta));
    const ok = await verificarEvidencia(disco);
    expect(ok.code, ok.erros.join()).toBe(0);
    expect((await verificarEvidencia(disco, 'sha256:00')).code).toBe(1);
    const nome = [...pasta.keys()].find((k) => k.endsWith('audit-excerpt.jsonl')) ?? '';
    disco.mapa.set(nome, `${pasta.get(nome)}{"x":1}\n`);
    expect((await verificarEvidencia(disco)).erros.join('\n')).toContain('hash diferente');
    const extra = new Map(pasta);
    extra.set('api/intruso.txt', 'x');
    expect(conferirEvidenciaDaEmpresa(extra).ok).toBe(false);
    const semResumo = new Map(pasta);
    semResumo.delete('company-report.json');
    expect(conferirEvidenciaDaEmpresa(semResumo).ok).toBe(false);
    expect(conferirEvidenciaDaEmpresa(new Map()).ok).toBe(false);
  });

  it('recusa repositório não cadastrado, hub ausente e log vazio', async () => {
    const relogio = relogioMovel('2026-11-02T12:00:00.000Z');
    const h = await hubCom('api');
    const ctx = await projeto('ana@acme.com', relogio);
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).erros.join()).toContain('vazio');
    await registrarEvento(ctx, operacao);
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'web', dryRun: false })).erros.join()).toContain(
      'não está cadastrado',
    );
    expect((await enviarAoHub(ctx, h.arquivos, { repo: '../x', dryRun: false })).code).toBe(1);
    expect((await enviarAoHub(ctx, arquivosEmMemoria(), { repo: 'api', dryRun: false })).erros.join()).toContain(
      'ez-ai-hub.json',
    );
  });

  it('o hub acusa evento editado, buraco na corrente, arquivo estranho e repositório não cadastrado', async () => {
    const relogio = relogioMovel('2026-11-02T12:00:00.000Z');
    const h = await hubCom('api');
    const ctx = await projeto('ana@acme.com', relogio);
    for (let i = 0; i < 3; i++) {
      await registrarEvento(ctx, operacao);
      expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(0);
    }
    const m = mapa(h.arquivos);
    const chave = (sufixo: string) => [...m.keys()].find((k) => k.endsWith(sufixo)) ?? '';
    const original = new Map(m);
    const restaurar = () => {
      m.clear();
      for (const [k, v] of original) m.set(k, v);
    };

    m.set(
      chave('00000002-00000002/events.jsonl'),
      (m.get(chave('00000002-00000002/events.jsonl')) ?? '').replace('validate', 'apply'),
    );
    expect((await verificarHub(h)).erros.join()).toContain('hash diferente');
    restaurar();

    for (const k of [...m.keys()].filter((x) => x.includes('/00000002-00000002/'))) m.delete(k);
    expect((await verificarHub(h)).erros.join()).toContain('não continua o anterior');
    restaurar();

    m.set(`${chave('00000001-00000001/manifest.json').replace('manifest.json', 'extra.txt')}`, 'x');
    expect((await verificarHub(h)).erros.join()).toContain('arquivo desconhecido');
    restaurar();

    m.set('repos/intruso/0000000000000000/00000001-00000001/manifest.json', '{}');
    const r = await verificarHub(h);
    expect(r.erros.join()).toContain('não cadastrado');
    expect((await evidenciaDoHub(h, { dryRun: false })).erros.join()).toContain('não confere');
    restaurar();

    const manifesto = chave('00000003-00000003/manifest.json');
    m.set(manifesto, (m.get(manifesto) ?? '').replace('"repository": "api"', '"repository": "web"'));
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).erros.join()).toContain(
      'pacote com problema',
    );
    restaurar();
    expect((await verificarHub(h)).code).toBe(0);
  });

  it('ship acusa log local truncado ou reescrito depois do último envio', async () => {
    const relogio = relogioMovel('2026-11-02T12:00:00.000Z');
    const h = await hubCom('api');
    const ctx = await projeto('ana@acme.com', relogio);
    await registrarEvento(ctx, operacao);
    await registrarEvento(ctx, operacao);
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(0);
    const log = mapa(ctx.arquivos);
    const caminho = '.harness/audit/2026-11.jsonl';
    const linhas = (log.get(caminho) ?? '').split('\n').filter(Boolean);
    log.set(caminho, `${linhas[0]}\n`);
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).erros.join()).toContain('truncado');
    // Reescrita a partir do seq 2 (hashes refeitos): a corrente local fecha, mas o hub tem outro hash no seq 2.
    relogio.ir('2026-11-02T13:00:00.000Z');
    await registrarEvento(ctx, operacao);
    await registrarEvento(ctx, operacao);
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).erros.join()).toContain('diverge');
  });

  it('archive tira da máquina os meses fechados já enviados e a corrente continua da âncora', async () => {
    const relogio = relogioMovel('2026-10-10T12:00:00.000Z');
    const h = await hubCom('api');
    const ctx = await projeto('ana@acme.com', relogio);
    await registrarEvento(ctx, operacao);
    await registrarEvento(ctx, etapa('item-a', 'E0'));
    relogio.ir('2026-11-10T12:00:00.000Z');
    await registrarEvento(ctx, operacao);

    expect((await arquivarNoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).erros.join()).toContain('audit ship');
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(0);
    // Outubro tem etapa de item aberto: não sai.
    expect((await arquivarNoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).output[0]).toContain('item-a');
    const agente = { ...ctx, tipoDeAtor: 'agent' as const };
    expect((await arquivarNoHub(agente, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(1);

    // Outro dev, sem item de workflow aberto: outubro e novembro saem depois do envio.
    const r2 = relogioMovel('2026-10-10T12:00:00.000Z');
    const c2 = await projeto('beto@acme.com', r2);
    await registrarEvento(c2, operacao);
    await registrarEvento(c2, operacao);
    r2.ir('2026-11-05T12:00:00.000Z');
    await registrarEvento(c2, operacao);
    expect((await enviarAoHub(c2, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(0);
    r2.ir('2026-12-01T12:00:00.000Z');
    await registrarEvento(c2, operacao);
    expect((await arquivarNoHub(c2, h.arquivos, { repo: 'api', dryRun: true })).output[0]).toContain('dry-run');
    // O seq 4 (dezembro) ainda não foi enviado, mas dezembro é o mês corrente: só outubro e novembro saem.
    const r = await arquivarNoHub(c2, h.arquivos, { repo: 'api', dryRun: false });
    expect(r.code, r.erros.join()).toBe(0);
    expect(r.output[0]).toContain('até 2026-11');
    const disco = mapa(c2.arquivos);
    expect(disco.has('.harness/audit/2026-10.jsonl')).toBe(false);
    expect(disco.has('.harness/audit/2026-11.jsonl')).toBe(false);
    const ancora = validarAncora(disco.get(CAMINHO_DA_ANCORA) ?? '');
    expect(ancora.ok && ancora.valor).toMatchObject({ seq: 3, through: '2026-11' });

    const lido = await lerAuditoria(c2.arquivos);
    expect(lido.ok && lido.eventos.map((e: EventoDeAuditoria) => e.seq)).toEqual([4]);
    const novo = await registrarEvento(c2, operacao);
    expect(novo.seq).toBe(5);
    expect((await enviarAoHub(c2, h.arquivos, { repo: 'api', dryRun: false })).output[0]).toContain('seq 4-5');
    expect((await verificarHub(h)).code).toBe(0);
    expect((await arquivarNoHub(c2, h.arquivos, { repo: 'api', dryRun: false })).output[0]).toContain(
      'Nada a arquivar',
    );

    // Relógio atrasado para um mês já arquivado: recusa gravar.
    r2.ir('2026-11-20T12:00:00.000Z');
    disco.delete('.harness/audit/2026-12.jsonl');
    await expect(registrarEvento(c2, operacao)).rejects.toThrow('arquivado');
    // Âncora adulterada: o log trava (falha fechada).
    disco.set(CAMINHO_DA_ANCORA, '{"anchorVersion":0}');
    expect((await lerAuditoria(c2.arquivos)).ok).toBe(false);
    expect((await enviarAoHub(c2, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(1);
  });

  it('archive recusa quando o hub não tem a corrente inteira (pacote do meio sumiu)', async () => {
    const relogio = relogioMovel('2026-10-10T12:00:00.000Z');
    const h = await hubCom('api');
    const ctx = await projeto('ana@acme.com', relogio);
    await registrarEvento(ctx, operacao);
    await registrarEvento(ctx, operacao);
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(0);
    relogio.ir('2026-11-10T12:00:00.000Z');
    await registrarEvento(ctx, operacao);
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(0);
    relogio.ir('2026-12-10T12:00:00.000Z');
    const m = mapa(h.arquivos);
    for (const k of [...m.keys()].filter((x) => x.includes('/00000001-00000002/'))) m.delete(k);
    const r = await arquivarNoHub(ctx, h.arquivos, { repo: 'api', dryRun: false });
    expect(r.code).toBe(1);
    expect(r.erros.join()).toContain('não confere');
    expect(mapa(ctx.arquivos).has('.harness/audit/2026-10.jsonl')).toBe(true);
  });

  it('avisa quando uma corrente tem mais de um remetente e acusa totais trocados no resumo', async () => {
    const relogio = relogioMovel('2026-11-02T12:00:00.000Z');
    const h = await hubCom('api');
    const ctx = await projeto('ana@acme.com', relogio);
    await registrarEvento(ctx, operacao);
    expect((await enviarAoHub(ctx, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(0);
    const outro = { ...ctx, identity: identidadeFixa('intruso@acme.com') };
    await registrarEvento(outro, operacao);
    expect((await enviarAoHub(outro, h.arquivos, { repo: 'api', dryRun: false })).code).toBe(0);
    const v = await verificarHub(h);
    expect(v.code).toBe(0);
    expect(v.erros.join()).toContain('mais de um remetente');
    expect((await evidenciaDoHub(h, { output: 'ev', dryRun: false })).code).toBe(0);
    const pasta = new Map([...mapa(h.arquivos)].filter(([k]) => k.startsWith('ev/')).map(([k, c]) => [k.slice(3), c]));
    const resumo = JSON.parse(pasta.get('company-report.json') ?? '');
    resumo.totals.events = 99;
    pasta.set('company-report.json', JSON.stringify(resumo));
    expect(conferirEvidenciaDaEmpresa(pasta).problemas.join()).toContain('totais');
  });

  it('valida a âncora e o manifesto do pacote', () => {
    const base = {
      anchorVersion: 0,
      chain: 'a'.repeat(16),
      through: '2026-11',
      seq: 3,
      hash: `sha256:${'b'.repeat(64)}`,
      hub: { repository: 'api', package: '00000001-00000003' },
      at: '2026-12-01T00:00:00.000Z',
    };
    expect(validarAncora(JSON.stringify(base)).ok).toBe(true);
    for (const ruim of [
      { ...base, anchorVersion: 1 },
      { ...base, chain: 'x' },
      { ...base, through: '2026-13' },
      { ...base, seq: 0 },
      { ...base, hash: 'sha256:x' },
      { ...base, at: 'ontem' },
      { ...base, hub: { repository: 'api' } },
      { ...base, extra: 1 },
    ]) {
      expect(validarAncora(JSON.stringify(ruim)).ok, JSON.stringify(ruim)).toBe(false);
    }
    expect(validarAncora('[]').ok).toBe(false);
    expect(validarManifestoDoPacote('{"packageVersion":0}').ok).toBe(false);
    expect(validarManifestoDoPacote('[]').ok).toBe(false);
  });

  it('divide eventos grandes em mais de um pacote', () => {
    const e = (seq: number) => ({ seq, detail: 'x'.repeat(1000) }) as unknown as EventoDeAuditoria;
    const muitos = Array.from({ length: LIMITES_DO_HUB.eventosPorPacote + 5 }, (_, i) => e(i + 1));
    const lotes = lotesDeEventos(muitos);
    expect(lotes.length).toBeGreaterThan(1);
    expect(lotes.flat().length).toBe(muitos.length);
  });
});
