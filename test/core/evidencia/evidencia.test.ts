import { describe, expect, it } from 'vitest';
import { lerLockfileApm } from '../../../src/core/apm/lockfile-apm.js';
import { conferirEvidencia, contarDecisoesDeGate } from '../../../src/core/evidencia/relatorio.js';
import {
  adicionar,
  aplicar,
  type Contexto,
  gerarEvidencia,
  init,
  registrarEvento,
  verificarEvidencia,
} from '../../../src/core/index.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa } from '../../helpers/memoria.js';

function projeto(inicial: Record<string, string> = {}, agora = '2026-12-10T12:00:00.000Z') {
  let instante = agora;
  const arquivos = arquivosEmMemoria(inicial);
  const ctx: Contexto = {
    arquivos,
    git: gitEmMemoria({}),
    relogio: { agora: () => new Date(instante) },
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  };
  return {
    ctx,
    arquivos,
    em: (iso: string) => {
      instante = iso;
    },
  };
}

async function comEventos() {
  const p = projeto();
  await init(p.ctx, { dryRun: false });
  p.em('2026-12-01T10:00:00.000Z');
  await registrarEvento(p.ctx, {
    type: 'policy-decision',
    result: 'executed',
    data: { package: 'educarvalhoo/x', effect: 'deny', items: [] },
  });
  p.em('2026-12-10T10:00:00.000Z');
  await registrarEvento(p.ctx, {
    type: 'verification',
    result: 'requested',
    data: { name: 'testes', level: 'requested-only' },
  });
  p.em('2026-12-20T10:00:00.000Z');
  return p;
}

/** Policy de norma sintética (o conteúdo real dos pacotes de norma vive em @ezproof/empresa, ADR-0054). */
function policyDeNorma(prefixo: string, quantidade: number): string {
  return JSON.stringify({
    policyVersion: 0,
    rules: Array.from({ length: quantidade }, (_, n) => ({
      id: `${prefixo}${String(n + 1).padStart(2, '0')}-leitura-sensivel`,
      effect: 'deny',
      category: 'read',
      mark: 'sensitive',
      reason: 'regra sintética de teste',
    })),
  });
}

describe('evidence: relatório para auditor', () => {
  it('gera a pasta, grava sem sobrescrever e a verificação offline confere', async () => {
    const p = await comEventos();
    const r = await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' });
    expect(r.code).toBe(0);
    expect(r.output.join('\n')).toContain('apoia');
    const pasta = [...p.arquivos.mapa.keys()].filter((c) => c.startsWith('ev/')).sort();
    expect(pasta).toEqual([
      'ev/audit-excerpt.jsonl',
      'ev/evidence-report.json',
      'ev/evidence-report.md',
      'ev/manifest.json',
    ]);
    const md = p.arquivos.mapa.get('ev/evidence-report.md') ?? '';
    expect(md).toContain('não revisado por auditor');
    expect(md).toContain('A.8.15');
    expect(md).toContain('0 aprovada(s), 0 reprovada(s)');
    expect(md).toContain('nenhuma decisão de pessoa em G1/G3');
    expect(md).toContain('"requested" é só o pedido');
    const relatorio = JSON.parse(p.arquivos.mapa.get('ev/evidence-report.json') ?? '{}');
    expect(relatorio.auditLog.events).toBeGreaterThan(0);
    expect(relatorio.policy.decisions.deny).toBe(1);

    const de = arquivosEmMemoria(Object.fromEntries(pasta.map((c) => [c.slice(3), p.arquivos.mapa.get(c) as string])));
    const ok = await verificarEvidencia(de);
    expect(ok.code).toBe(0);
    expect(ok.output.join('\n')).toContain('confere');
    expect(ok.output.join('\n')).toContain('Escopo: confere a pasta contra o próprio manifesto');

    // Segunda geração na mesma pasta não sobrescreve.
    const de2 = await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' });
    expect(de2.code).toBe(1);
    expect(de2.erros.join('\n')).toContain('já existe');
  });

  it('comando da IA barrado pelo hook entra nos bloqueios; comando que passou não entra', async () => {
    const p = await comEventos();
    p.em('2026-12-15T10:00:00.000Z');
    await registrarEvento(p.ctx, {
      type: 'tool-denied',
      result: 'skipped',
      reasonCode: 'policy-denied',
      data: { origin: 'hook', tool: 'Bash', effect: 'deny', rules: ['no-force-push', 'no-force-push'] },
    });
    await registrarEvento(p.ctx, {
      type: 'tool-denied',
      result: 'skipped',
      reasonCode: 'policy-denied',
      data: { origin: 'mcp', tool: 'wit_work_item_write', effect: 'require-approval', rules: ['board-write'] },
    });
    // Evento comum no mesmo período não vira bloqueio: só `tool-denied` e falha por policy contam.
    await registrarEvento(p.ctx, {
      type: 'verification',
      result: 'executed',
      data: { name: 'lint', level: 'requested-only' },
    });
    p.em('2026-12-20T10:00:00.000Z');
    expect((await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' })).code).toBe(0);
    const relatorio = JSON.parse(p.arquivos.mapa.get('ev/evidence-report.json') ?? '{}');
    expect(relatorio.blocked.map((b: { kind: string; detail: string }) => [b.kind, b.detail])).toEqual([
      ['policy-deny', 'educarvalhoo/x: '],
      ['tool-deny', 'Bash: no-force-push'],
      ['tool-require-approval', 'wit_work_item_write: board-write'],
    ]);
    const md = p.arquivos.mapa.get('ev/evidence-report.md') ?? '';
    expect(md).toContain('| tool-deny | Bash: no-force-push |');
    // O mapa de controles não muda por causa de comando barrado: quem evidencia "blocked" continua sendo o pacote.
    const soComando = projeto();
    await init(soComando.ctx, { dryRun: false });
    await registrarEvento(soComando.ctx, {
      type: 'tool-denied',
      result: 'skipped',
      reasonCode: 'policy-denied',
      data: { origin: 'hook', tool: 'Bash', effect: 'deny', rules: ['no-force-push'] },
    });
    expect((await gerarEvidencia(soComando.ctx, { dryRun: false, output: 'ev' })).code).toBe(0);
    const semPacote = JSON.parse(soComando.arquivos.mapa.get('ev/evidence-report.json') ?? '{}');
    expect(semPacote.blocked).toHaveLength(1);
    const status = (r: { controls: { control: string; status: string }[] }, c: string) =>
      r.controls.find((x) => x.control === c)?.status;
    expect(status(semPacote, 'AST01')).not.toBe('evidenced');
    expect(status(relatorio, 'AST01')).toBe('evidenced');
    // Só o período anterior ao hook: os comandos barrados ficam de fora.
    expect((await gerarEvidencia(p.ctx, { dryRun: false, output: 'antes', to: '2026-12-05' })).code).toBe(0);
    const antes = JSON.parse(p.arquivos.mapa.get('antes/evidence-report.json') ?? '{}');
    expect(antes.blocked).toHaveLength(1);
  });

  it('o período filtra os eventos e a corrente do trecho continua do evento anterior', async () => {
    const p = await comEventos();
    const r = await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev', from: '2026-12-05', to: '2026-12-15' });
    expect(r.code).toBe(0);
    const relatorio = JSON.parse(p.arquivos.mapa.get('ev/evidence-report.json') ?? '{}');
    expect(relatorio.auditLog.continuation).not.toBeNull();
    expect(relatorio.verifications).toHaveLength(1);
    const mapa = new Map(
      [...p.arquivos.mapa.entries()].filter(([c]) => c.startsWith('ev/')).map(([c, v]) => [c.slice(3), v]),
    );
    expect(conferirEvidencia(mapa).ok).toBe(true);
  });

  it('detecta arquivo alterado, arquivo extra, log adulterado e manifesto ausente', async () => {
    const p = await comEventos();
    await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' });
    const base = new Map(
      [...p.arquivos.mapa.entries()].filter(([c]) => c.startsWith('ev/')).map(([c, v]) => [c.slice(3), v]),
    );
    const alterado = new Map(base).set('evidence-report.md', `${base.get('evidence-report.md')}x`);
    expect(conferirEvidencia(alterado).problemas.join()).toContain('hash diferente');
    const extra = new Map(base).set('outro.txt', 'x');
    expect(conferirEvidencia(extra).problemas.join()).toContain('fora do manifesto');
    const sem = new Map(base);
    sem.delete('audit-excerpt.jsonl');
    expect(conferirEvidencia(sem).problemas.join()).toContain('ausente');
    const semManifesto = new Map(base);
    semManifesto.delete('manifest.json');
    expect(conferirEvidencia(semManifesto).ok).toBe(false);
    // Log adulterado COM manifesto refeito: a corrente do log continua pegando.
    const linhas = (base.get('audit-excerpt.jsonl') ?? '').split('\n').filter(Boolean);
    const adulterado = linhas.map((l, i) => (i === 0 ? l.replace('"executed"', '"failed"') : l)).join('\n');
    expect(adulterado).not.toBe(linhas.join('\n'));
    const m = JSON.parse(base.get('manifest.json') ?? '{}');
    expect(m.files).toHaveLength(3);
    expect(conferirEvidencia(new Map(base).set('audit-excerpt.jsonl', `${adulterado}\n`)).ok).toBe(false);
    expect(conferirEvidencia(new Map([['manifest.json', 'não é json']])).ok).toBe(false);
    expect(conferirEvidencia(new Map([['manifest.json', '{}']])).ok).toBe(false);
  });

  it('recusa data fora do formato, período invertido, projeto sem init, e --dry-run não grava', async () => {
    const p = await comEventos();
    expect((await gerarEvidencia(p.ctx, { dryRun: false, from: '01/12/2026' })).code).toBe(1);
    expect((await gerarEvidencia(p.ctx, { dryRun: false, from: '2026-12-10', to: '2026-12-01' })).code).toBe(1);
    const seco = await gerarEvidencia(p.ctx, { dryRun: true, output: 'ev' });
    expect(seco.code).toBe(0);
    expect([...p.arquivos.mapa.keys()].some((c) => c.startsWith('ev/'))).toBe(false);
    const vazio = projeto();
    const r = await gerarEvidencia(vazio.ctx, { dryRun: false });
    expect(r.code).toBe(1);
    expect(r.erros.join()).toContain('init');
  });

  it('lê policy do projeto e o apm.lock.yaml; APM inválido vira aviso no relatório, não falha', async () => {
    const p = projeto({
      '.harness/policy.json': policyDeNorma('ast', 9),
      'apm.lock.yaml':
        'lockfile_version: "1"\ndependencies:\n  - repo_url: github.com/org/kit\n    resolved_commit: 0123456789abcdef0123456789abcdef01234567\n    depth: 2\n',
    });
    await init(p.ctx, { dryRun: false });
    expect((await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' })).code).toBe(0);
    const rel = JSON.parse(p.arquivos.mapa.get('ev/evidence-report.json') ?? '{}');
    expect(rel.apm.dependencies).toBe(1);
    expect(rel.apm.transitive).toBe(1);
    expect(rel.policy.normPacks).toEqual([{ framework: 'owasp-ast', rules: 9 }]);
    p.arquivos.mapa.set('apm.lock.yaml', 'isso: [não fecha');
    expect((await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev2' })).code).toBe(0);
    const rel2 = JSON.parse(p.arquivos.mapa.get('ev2/evidence-report.json') ?? '{}');
    expect(rel2.apm.error).toContain('YAML');
    expect(p.arquivos.mapa.get('ev2/evidence-report.md')).toContain('recusado');
  });
});

describe('leitor do lockfile do APM', () => {
  const base = 'lockfile_version: "1"\napm_version: "0.6.4"\n';
  it('lê o exemplo da spec e copia só campos conhecidos', () => {
    const r = lerLockfileApm(`${base}dependencies:
  - repo_url: github.com/example-org/review-kit
    resolved_ref: v0.3.0
    resolved_commit: 0123456789abcdef0123456789abcdef01234567
    version: 0.3.0
    content_hash: sha256:abc
    is_insecure: true
    campo_novo: ignorado
    depth: 1
mcp_servers:
  - example-server
`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.apmVersion).toBe('0.6.4');
    expect(r.valor.dependencies[0]).toEqual({
      repoUrl: 'github.com/example-org/review-kit',
      version: '0.3.0',
      commit: '0123456789abcdef0123456789abcdef01234567',
      contentHash: 'sha256:abc',
      depth: 1,
      isInsecure: true,
    });
    expect(r.valor.mcpServers).toEqual(['example-server']);
  });

  it('recusa alias, chave duplicada, versão ausente, entrada sem repo_url, tipo errado e arquivo grande', () => {
    expect(lerLockfileApm(`${base}dependencies: &a []\nx: *a\n`).ok).toBe(false);
    expect(lerLockfileApm('lockfile_version: "1"\nlockfile_version: "2"\ndependencies: []\n').ok).toBe(false);
    expect(lerLockfileApm('dependencies: []\n').ok).toBe(false);
    expect(lerLockfileApm(`${base}dependencies:\n  - version: 1\n`).ok).toBe(false);
    expect(lerLockfileApm(`${base}dependencies:\n  - texto\n`).ok).toBe(false);
    expect(lerLockfileApm(`${base}dependencies: nao-e-lista\n`).ok).toBe(false);
    expect(lerLockfileApm('- lista na raiz\n').ok).toBe(false);
    expect(lerLockfileApm(`${base}dependencies: []\n${'#'.repeat(3 * 1024 * 1024)}`).ok).toBe(false);
    expect(lerLockfileApm('lockfile_version: "1"\ndependencies:\n  - repo_url: "a\u202eb"\n').ok).toBe(false);
  });
});

describe('evidence com pacote de policy instalado', () => {
  const ORG = 'https://github.com/acme/politicas';
  const SHA = '2'.repeat(40);
  const pacoteDeOrganizacao = (policy: string) => ({
    'harness-package.json': JSON.stringify({
      manifestVersion: 0,
      name: 'acme/politicas',
      version: '1.0.0',
      description: 'Pacote de teste',
      license: 'MIT',
      repository: ORG,
      components: [{ id: 'rules', type: 'policy', file: 'policy.json' }],
    }),
    'policy.json': policy,
  });

  async function instalado(policy: string) {
    const p = projeto();
    p.ctx = {
      ...p.ctx,
      git: gitEmMemoria({ [ORG]: { tags: { 'v1.0.0': SHA }, commits: { [SHA]: pacoteDeOrganizacao(policy) } } }),
    };
    await init(p.ctx, { dryRun: false });
    const config = JSON.parse(await p.arquivos.read('.harness/config.json'));
    config.allowedSources = [ORG];
    await p.arquivos.gravar('.harness/config.json', JSON.stringify(config));
    expect((await adicionar(p.ctx, { source: ORG, version: '^1.0.0', dryRun: false })).code).toBe(0);
    const depois = JSON.parse(await p.arquivos.read('.harness/config.json'));
    depois.organizationPolicy = 'acme/politicas';
    await p.arquivos.gravar('.harness/config.json', JSON.stringify(depois));
    const r = await aplicar(p.ctx, { nomes: [], approve: [], force: false, acceptPermissions: false, dryRun: false });
    expect(r.code, r.erros.join()).toBe(0);
    return p;
  }

  it('lista as regras do pacote de organização no relatório e conta o pacote de norma', async () => {
    const p = await instalado(policyDeNorma('iso27001-a-8', 8));
    expect((await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' })).code).toBe(0);
    const rel = JSON.parse(p.arquivos.mapa.get('ev/evidence-report.json') ?? '{}');
    expect(rel.installed[0].name).toBe('acme/politicas');
    expect(rel.policy.rules.every((r: { level: string }) => r.level === 'organization')).toBe(true);
    expect(rel.policy.normPacks).toEqual([{ framework: 'iso27001', rules: 8 }]);
  });

  it.each([
    ['lgpd-art-46', 'lgpd'],
    ['bacen-art-3-p2', 'bacen'],
  ])('conta o pacote de norma %s e mostra a seção da norma no relatório (ADR-0072)', async (prefixo, framework) => {
    const p = await instalado(policyDeNorma(prefixo, 8));
    expect((await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' })).code).toBe(0);
    const rel = JSON.parse(p.arquivos.mapa.get('ev/evidence-report.json') ?? '{}');
    expect(rel.policy.normPacks).toEqual([{ framework, rules: 8 }]);
    expect(rel.controls.filter((c: { framework: string }) => c.framework === framework).length).toBe(8);
    expect(p.arquivos.mapa.get('ev/evidence-report.md')).toContain(
      framework === 'lgpd' ? 'LGPD (Lei 13.709/2018)' : 'Resolução CMN 4.893/2021',
    );
  });

  it('id parecido que não começa com o prefixo da norma não conta como pacote de norma', async () => {
    const p = await instalado(policyDeNorma('minha-lgpd-art', 2));
    expect((await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' })).code).toBe(0);
    const rel = JSON.parse(p.arquivos.mapa.get('ev/evidence-report.json') ?? '{}');
    expect(rel.policy.normPacks).toEqual([]);
  });

  it('policy de pacote ilegível vira aviso, não falha', async () => {
    const p = await instalado(policyDeNorma('soc2-cc', 6));
    p.arquivos.mapa.set('.harness/packages/acme/politicas/policy.json', 'não é json');
    const r = await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' });
    expect(r.code).toBe(0);
    expect(r.erros.join()).toContain('ilegível');
    p.arquivos.mapa.delete('.harness/packages/acme/politicas/harness-package.json');
    expect((await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev2' })).code).toBe(0);
    p.arquivos.mapa.set('.harness/policy.json', 'quebrado');
    expect((await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev3' })).erros.join()).toContain('inválido');
  });
});

describe('endurecimento da revisão de segurança (Sprint 29)', () => {
  it('usuário e senha dentro do repo_url do APM não vão para o relatório', () => {
    const r = lerLockfileApm(
      'lockfile_version: "1"\ndependencies:\n  - repo_url: https://user:token123@github.com/org/kit\n  - repo_url: git@github.com:org/kit.git\n',
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.dependencies.map((d) => d.repoUrl)).toEqual([
      'https://github.com/org/kit',
      'git@github.com:org/kit.git',
    ]);
    expect(JSON.stringify(r.valor)).not.toContain('token123');
  });

  it('verify recusa pasta com arquivos demais, hash esperado diferente e relatório sem auditLog', async () => {
    const p = await comEventos();
    await gerarEvidencia(p.ctx, { dryRun: false, output: 'ev' });
    const base = Object.fromEntries(
      [...p.arquivos.mapa.entries()].filter(([c]) => c.startsWith('ev/')).map(([c, v]) => [c.slice(3), v]),
    );
    const bom = await verificarEvidencia(arquivosEmMemoria(base));
    expect(bom.code).toBe(0);
    const hash = bom.output.join('\n').match(/sha256:[0-9a-f]{64}/)?.[0] ?? '';
    expect((await verificarEvidencia(arquivosEmMemoria(base), hash)).output.join()).toContain('igual ao esperado');
    expect((await verificarEvidencia(arquivosEmMemoria(base), `sha256:${'0'.repeat(64)}`)).code).toBe(1);
    const muitos = { ...base, ...Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`x${i}.txt`, 'x'])) };
    expect((await verificarEvidencia(arquivosEmMemoria(muitos))).code).toBe(1);
    const semCabeca = new Map(Object.entries(base));
    semCabeca.set('evidence-report.json', '{}');
    expect(conferirEvidencia(semCabeca).problemas.join()).toContain('auditLog');
  });
});

describe('contarDecisoesDeGate', () => {
  const g = (actor: string, step: string, result: string) => ({ actor, step, result });
  it('só verified e failed de pessoa em G1/G3 contam', () => {
    expect(
      contarDecisoesDeGate([
        g('human:a@a', 'G1', 'requested'),
        g('human:a@a', 'G1', 'verified'),
        g('human:a@a', 'G3', 'failed'),
        g('human:a@a', 'G3', 'skipped'),
        g('human:a@a', 'G0', 'verified'),
        g('human:a@a', 'G2', 'verified'),
        g('agent:x@a', 'G1', 'verified'),
        g('ci:x', 'G3', 'failed'),
      ]),
    ).toEqual({ aprovadas: 1, reprovadas: 1 });
  });
  it('sem gates, zero', () => {
    expect(contarDecisoesDeGate([])).toEqual({ aprovadas: 0, reprovadas: 0 });
  });
});
