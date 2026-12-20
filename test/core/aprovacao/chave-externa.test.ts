import { describe, expect, it } from 'vitest';
import {
  aprovarComChave,
  CAMINHO_DAS_CHAVES,
  cadastrarChave,
  type Contexto,
  conferirAprovacoes,
  conferirAssinaturaDoGate,
  conferirCadastro,
  desafioDoGate,
  lerAuditoria,
  type PedirChaveExterna,
  registrarEtapa,
  registrarEtapaPelaCli,
  validarChaves,
} from '../../../src/core/index.js';
import { afrouxamentosDoWorkflow } from '../../../src/core/workflow/afrouxamento.js';
import { validarConfiguracaoDoWorkflow } from '../../../src/core/workflow/configuracao.js';
import { WORKFLOW_PADRAO } from '../../../src/core/workflow/motor.js';
import { autenticadorFalso } from '../../helpers/autenticador.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const novo = (arquivos: Record<string, string> = {}, ator: Contexto['tipoDeAtor'] = 'human'): Contexto => ({
  arquivos: arquivosEmMemoria(arquivos),
  git: gitEmMemoria({}),
  relogio: relogioFixo(),
  identity: identidadeFixa('ana@empresa.com'),
  harness: '0.0.0',
  tipoDeAtor: ator,
});

async function ateG1(c: Contexto, item = 'x') {
  for (const [step, result] of [
    ['E1', 'executed'],
    ['E2', 'executed'],
    ['G0', 'verified'],
  ] as const) {
    const r = await registrarEtapa({ ...c, tipoDeAtor: 'agent' }, { item, step, result, agent: 'a' });
    expect(r.code, r.erros.join('\n')).toBe(0);
  }
}

async function cadastrar(c: Contexto, aut = autenticadorFalso()) {
  const pedir: PedirChaveExterna = async (p) => aut.cadastrar(p.challenge);
  const r = await cadastrarChave(c, { id: 'ana-yubikey', owner: 'Ana@Empresa.com', dryRun: false }, pedir);
  expect(r.code, r.erros.join('\n')).toBe(0);
  return aut;
}

describe('chave externa: conferência pura (WebAuthn)', () => {
  it('cadastro aceita EC e RSA, guarda a chave pública e recusa desafio, tipo ou bandeiras erradas', () => {
    for (const tipo of ['ec', 'rsa'] as const) {
      const aut = autenticadorFalso(tipo);
      const k = conferirCadastro(aut.cadastrar('abc') as never, 'abc', 'k1', 'a@b.com', new Date(0));
      expect(k.algorithm).toBe(tipo === 'ec' ? -7 : -257);
      expect(validarChaves(JSON.stringify({ keysVersion: 0, keys: [k] })).ok).toBe(true);
    }
    const aut = autenticadorFalso();
    expect(() => conferirCadastro(aut.cadastrar('abc') as never, 'outro', 'k1', 'a@b.com', new Date())).toThrow(
      /desafio/,
    );
    expect(() =>
      conferirCadastro(aut.cadastrar('abc', { tipo: 'webauthn.get' }) as never, 'abc', 'k1', 'a@b.com', new Date()),
    ).toThrow(/tipo/);
    expect(() =>
      conferirCadastro(aut.cadastrar('abc', { flags: 0x01 }) as never, 'abc', 'k1', 'a@b.com', new Date()),
    ).toThrow(/PIN ou biometria/);
    expect(() =>
      conferirCadastro(
        aut.cadastrar('abc', { origin: 'https://evil.example' }) as never,
        'abc',
        'k1',
        'a@b.com',
        new Date(),
      ),
    ).toThrow(/origem/);
    expect(() => conferirCadastro(aut.cadastrar('abc') as never, 'abc', 'K!', 'a@b.com', new Date())).toThrow(/--id/);
    expect(() => conferirCadastro(aut.cadastrar('abc') as never, 'abc', 'k1', 'sem-email', new Date())).toThrow(
      /--owner/,
    );
  });

  it('assinatura do gate confere só com a chave cadastrada, o desafio, o rpId e presença + verificação', () => {
    const aut = autenticadorFalso();
    const k = conferirCadastro(aut.cadastrar('c') as never, 'c', 'k1', 'a@b.com', new Date(0));
    const chaves = { keysVersion: 0 as const, keys: [k] };
    const d = desafioDoGate('h1', 'x', 'G1', 'verified');
    expect(d).not.toBe(desafioDoGate('h2', 'x', 'G1', 'verified'));
    expect(conferirAssinaturaDoGate(aut.assinar(d) as never, d, chaves).owner).toBe('a@b.com');
    expect(() => conferirAssinaturaDoGate(aut.assinar('outro') as never, d, chaves)).toThrow(/desafio/);
    expect(() => conferirAssinaturaDoGate(aut.assinar(d, { rpId: 'evil.com' }) as never, d, chaves)).toThrow(/rpId/);
    expect(() => conferirAssinaturaDoGate(aut.assinar(d, { flags: 0x04 }) as never, d, chaves)).toThrow(/toque/);
    expect(() => conferirAssinaturaDoGate(autenticadorFalso('ec', 'cred-2').assinar(d) as never, d, chaves)).toThrow(
      /não está cadastrada/,
    );
    const outra = autenticadorFalso('ec', 'cred-1');
    expect(() => conferirAssinaturaDoGate(outra.assinar(d) as never, d, chaves)).toThrow(/não confere/);
    expect(() =>
      conferirAssinaturaDoGate({ ...(aut.assinar(d) as object), signature: 'a+b' } as never, d, chaves),
    ).toThrow(/base64url/);
  });

  it('o arquivo de chaves é fechado e recusa repetição e chave fraca', () => {
    expect(validarChaves('{}').ok).toBe(false);
    const k = conferirCadastro(autenticadorFalso().cadastrar('c') as never, 'c', 'k1', 'a@b.com', new Date(0));
    expect(validarChaves(JSON.stringify({ keysVersion: 0, keys: [k, k] })).ok).toBe(false);
    expect(validarChaves(JSON.stringify({ keysVersion: 0, keys: [{ ...k, extra: 1 }] })).ok).toBe(false);
    expect(validarChaves(JSON.stringify({ keysVersion: 0, keys: [{ ...k, algorithm: -257 }] })).ok).toBe(false);
  });
});

describe('chave externa: comandos', () => {
  it('cadastra, aprova G1 com a chave, grava o canal e a assinatura e reconfere offline', async () => {
    const c = novo();
    const aut = await cadastrar(c);
    expect((await c.arquivos.read(CAMINHO_DAS_CHAVES)).includes('ana@empresa.com')).toBe(true);
    await ateG1(c);
    const pedidos: string[] = [];
    const r = await aprovarComChave(c, { item: 'x', step: 'G1', result: 'verified', agent: 'human' }, async (p) => {
      pedidos.push(p.titulo);
      return aut.assinar(p.challenge);
    });
    expect(r.code, r.erros.join('\n')).toBe(0);
    expect(r.output[0]).toContain('ana-yubikey');
    expect(pedidos[0]).toContain('G1 verified: x');
    const log = await lerAuditoria(c.arquivos);
    if (!log.ok) throw new Error(log.mensagem);
    const g1 = log.eventos.at(-1);
    expect(g1?.actor.type).toBe('human');
    expect(g1?.data).toMatchObject({ step: 'G1', channel: 'webauthn', keyApproval: { keyId: 'ana-yubikey' } });
    const conf = await conferirAprovacoes(c);
    expect(conf.code).toBe(0);
    expect(conf.output.join('\n')).toContain('assinatura confere');
  });

  it('assinatura reaproveitada noutra posição do log não confere no audit approvals', async () => {
    const c = novo();
    const aut = await cadastrar(c);
    await ateG1(c);
    await aprovarComChave(c, { item: 'x', step: 'G1', result: 'verified', agent: 'human' }, async (p) =>
      aut.assinar(p.challenge),
    );
    // Troca a chave cadastrada por outra: a assinatura gravada deixa de conferir.
    const outra = autenticadorFalso('ec', 'cred-1');
    const k = conferirCadastro(outra.cadastrar('z') as never, 'z', 'ana-yubikey', 'ana@empresa.com', new Date(0));
    await c.arquivos.gravar(CAMINHO_DAS_CHAVES, JSON.stringify({ keysVersion: 0, keys: [k] }));
    const conf = await conferirAprovacoes(c);
    expect(conf.code).toBe(1);
    expect(conf.erros.join('\n')).toContain('não confere');
  });

  it('recusa: sem chave cadastrada, gate errado, etapa fora de ordem, navegador ausente e resposta inválida', async () => {
    const c = novo();
    const o = { item: 'x', step: 'G1', result: 'verified', agent: 'human' };
    expect((await aprovarComChave(c, o, undefined)).erros[0]).toContain('nenhuma chave');
    expect((await aprovarComChave(c, { ...o, step: 'E1' }, undefined)).erros[0]).toContain('só para G1 e G3');
    expect((await aprovarComChave(c, { ...o, result: 'requested' }, undefined)).erros[0]).toContain('requested');
    const aut = await cadastrar(c);
    expect((await aprovarComChave(c, o, async (p) => aut.assinar(p.challenge))).erros[0]).toContain('não é a próxima');
    await ateG1(c);
    expect((await aprovarComChave(c, o, undefined)).erros[0]).toContain('navegador');
    const r = await aprovarComChave(c, o, async () => ({ credentialId: 'x' }));
    expect(r.code).toBe(1);
    expect(r.erros[0]).toContain('nada foi gravado');
  });

  it('cadastro: só a pessoa, id único, dry-run e mesma chave com outro id', async () => {
    const c = novo();
    expect(
      (await cadastrarChave({ ...c, tipoDeAtor: 'agent' }, { id: 'a', owner: 'a@b.com', dryRun: false }, undefined))
        .code,
    ).toBe(1);
    expect((await cadastrarChave(c, { id: 'a', owner: 'a@b.com', dryRun: true }, undefined)).output[0]).toContain(
      'dry-run',
    );
    expect((await cadastrarChave(c, { id: 'a', owner: 'a@b.com', dryRun: false }, undefined)).erros[0]).toContain(
      'navegador',
    );
    const aut = await cadastrar(c);
    expect(
      (await cadastrarChave(c, { id: 'ana-yubikey', owner: 'a@b.com', dryRun: false }, undefined)).erros[0],
    ).toContain('já existe');
    const r = await cadastrarChave(c, { id: 'outra', owner: 'a@b.com', dryRun: false }, async (p) =>
      aut.cadastrar(p.challenge),
    );
    expect(r.erros[0]).toContain('já está cadastrada');
    const ruim = await cadastrarChave(c, { id: 'nova', owner: 'a@b.com', dryRun: false }, async () => ({}));
    expect(ruim.erros[0]).toContain('cadastro não concluído');
  });

  it('approval.requireKey: G1 pela CLI (terminal) é recusado; com chave passa; afrouxar é detectado', async () => {
    const wf = JSON.stringify({ approval: { requireKey: true } });
    const c = novo({ '.harness/workflow.json': wf });
    const aut = await cadastrar(c);
    await ateG1(c);
    const pelaCli = await registrarEtapaPelaCli(
      c,
      { item: 'x', step: 'G1', result: 'verified', agent: 'human' },
      async () => 'x',
    );
    expect(pelaCli.code).toBe(1);
    expect(pelaCli.erros[0]).toContain('approval.requireKey');
    const comChave = await aprovarComChave(
      c,
      { item: 'x', step: 'G1', result: 'verified', agent: 'human' },
      async (p) => aut.assinar(p.challenge),
    );
    expect(comChave.code, comChave.erros.join('\n')).toBe(0);
    expect((await conferirAprovacoes(c)).output.join('\n')).toContain('requireKey ligado');
    const cfg = validarConfiguracaoDoWorkflow(wf);
    if (!cfg.ok) throw new Error('cfg');
    expect(afrouxamentosDoWorkflow(cfg.valor, WORKFLOW_PADRAO)).toEqual([
      'approval.requireKey desligado (G1/G3 voltam a aceitar aprovação sem chave externa)',
    ]);
    expect(afrouxamentosDoWorkflow(WORKFLOW_PADRAO, cfg.valor)).toEqual([]);
    expect(validarConfiguracaoDoWorkflow('{"approval":{"requireKey":"sim"}}').ok).toBe(false);
  });

  it('o log que muda entre o pedido e a gravação não grava a aprovação assinada', async () => {
    const c = novo();
    const aut = await cadastrar(c);
    await ateG1(c);
    const r = await aprovarComChave(c, { item: 'x', step: 'G1', result: 'verified', agent: 'human' }, async (p) => {
      await registrarEtapa({ ...c, tipoDeAtor: 'agent' }, { item: 'y', step: 'E1', result: 'executed', agent: 'a' });
      return aut.assinar(p.challenge);
    });
    expect(r.code).toBe(1);
    expect(r.erros.join('\n')).toContain('o log mudou');
  });
});

describe('chave externa: origem exata da página local', () => {
  it('assinatura feita noutra porta de localhost é recusada quando a página informa a própria origem', () => {
    const aut = autenticadorFalso();
    const k = conferirCadastro(aut.cadastrar('c') as never, 'c', 'k1', 'a@b.com', new Date(0));
    const chaves = { keysVersion: 0 as const, keys: [k] };
    const d = desafioDoGate(null, 'x', 'G1', 'verified');
    const r = aut.assinar(d, { origin: 'http://localhost:9999' });
    expect(() =>
      conferirAssinaturaDoGate({ ...r, expectedOrigin: 'http://localhost:4321' } as never, d, chaves),
    ).toThrow(/outra página local/);
    expect(conferirAssinaturaDoGate({ ...r, expectedOrigin: 'http://localhost:9999' } as never, d, chaves).keyId).toBe(
      'k1',
    );
  });
});
