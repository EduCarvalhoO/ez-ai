import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  assinarLicenca,
  avaliarLicenca,
  chavePublicaDe,
  type DadosDaLicenca,
  decidirPortao,
  impressaoDaMaquina,
  lerLicenca,
  PREFIXO_DA_LICENCA,
  RECURSOS,
} from '../../../src/core/licenca/licenca.js';

const privada = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const outra = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const chaves = [{ kid: 'k1', pem: chavePublicaDe(privada) }];
const maquina = impressaoDaMaquina('maquina-da-ana');
const AGORA = new Date('2026-12-20T12:00:00.000Z');
const dia = (n: number) => new Date(AGORA.getTime() + n * 86_400_000).toISOString();

function dados(extra: Partial<DadosDaLicenca> = {}): DadosDaLicenca {
  return {
    v: 1,
    id: 'a1',
    cliente: 'c1',
    plano: 'empresa',
    recursos: ['hub', 'oidc'],
    maquina,
    emitidaEm: dia(0),
    expiraEm: dia(30),
    toleranciaDias: 5,
    kid: 'k1',
    ...extra,
  };
}

function lida(d: DadosDaLicenca) {
  const r = lerLicenca(assinarLicenca(d, privada), chaves);
  if (!r.ok) throw new Error(r.motivo);
  return r.dados;
}

describe('licença: assinatura e leitura', () => {
  it('confere uma licença assinada pela chave do servidor', () => {
    const token = assinarLicenca(dados(), privada);
    expect(token.startsWith(`${PREFIXO_DA_LICENCA}.`)).toBe(true);
    const r = lerLicenca(token, chaves);
    expect(r).toMatchObject({ ok: true, dados: { plano: 'empresa', recursos: ['hub', 'oidc'] } });
  });

  it('recusa dados adulterados, assinatura de outra chave e kid desconhecido', () => {
    const [p, corpo, ass] = assinarLicenca(dados(), privada).split('.') as [string, string, string];
    const adulterado = Buffer.from(JSON.stringify({ ...dados(), recursos: [...RECURSOS] }), 'utf8').toString(
      'base64url',
    );
    expect(lerLicenca(`${p}.${adulterado}.${ass}`, chaves)).toMatchObject({
      ok: false,
      motivo: expect.stringContaining('assinatura'),
    });
    expect(lerLicenca(assinarLicenca(dados(), outra), chaves)).toMatchObject({ ok: false });
    expect(lerLicenca(assinarLicenca(dados({ kid: 'k9' }), privada), chaves)).toMatchObject({
      ok: false,
      motivo: expect.stringContaining('desconhecida'),
    });
    expect(corpo.length).toBeGreaterThan(10);
  });

  it('recusa formato ruim, tamanho absurdo e campos fora do contrato', () => {
    expect(lerLicenca('lixo', chaves)).toMatchObject({ ok: false });
    expect(lerLicenca(`${PREFIXO_DA_LICENCA}.a.b`, chaves)).toMatchObject({ ok: false });
    expect(lerLicenca('x'.repeat(9000), chaves)).toMatchObject({
      ok: false,
      motivo: expect.stringContaining('grande'),
    });
    expect(lerLicenca(assinarLicenca(dados({ maquina: 'curta' }), privada), chaves)).toMatchObject({ ok: false });
    expect(lerLicenca(assinarLicenca(dados({ toleranciaDias: 99 }), privada), chaves)).toMatchObject({ ok: false });
    expect(lerLicenca(assinarLicenca(dados({ expiraEm: 'ontem' }), privada), chaves)).toMatchObject({ ok: false });
    // Sem nenhuma chave embutida (estado de fábrica), nada vale: falha fechada.
    expect(lerLicenca(assinarLicenca(dados(), privada), [])).toMatchObject({ ok: false });
  });

  it('ignora recurso que esta versão não conhece, sem liberar nada a mais', () => {
    const d = dados({ recursos: ['hub', 'recurso-do-futuro' as never] });
    expect(lida(d).recursos).toEqual(['hub']);
  });

  it('só assina com chave Ed25519', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();
    expect(() => assinarLicenca(dados(), rsa)).toThrow(/Ed25519/);
  });
});

describe('licença: validade, máquina e relógio', () => {
  it('válida dentro do prazo, com dias restantes', () => {
    expect(avaliarLicenca(lida(dados()), { agora: AGORA, maquina })).toEqual({ estado: 'valida', diasRestantes: 30 });
  });

  it('tolerância depois de vencer e expirada depois dela', () => {
    const d = lida(dados());
    expect(avaliarLicenca(d, { agora: new Date(dia(33)), maquina })).toEqual({
      estado: 'tolerancia',
      diasRestantes: 2,
    });
    expect(avaliarLicenca(d, { agora: new Date(dia(36)), maquina })).toMatchObject({ estado: 'expirada' });
  });

  it('licença presa à máquina: outra máquina não vale', () => {
    const r = avaliarLicenca(lida(dados()), { agora: AGORA, maquina: impressaoDaMaquina('outra') });
    expect(r).toMatchObject({ estado: 'invalida', motivo: expect.stringContaining('outra máquina') });
  });

  it('relógio voltado para trás é detectado (data vista antes ou emissão no futuro)', () => {
    const d = lida(dados());
    expect(avaliarLicenca(d, { agora: AGORA, maquina, ultimoVistoEm: dia(20) })).toMatchObject({ estado: 'invalida' });
    // Um dia de folga do relógio não derruba.
    expect(avaliarLicenca(d, { agora: AGORA, maquina, ultimoVistoEm: dia(0.5) })).toMatchObject({ estado: 'valida' });
    expect(avaliarLicenca(d, { agora: new Date(dia(-10)), maquina })).toMatchObject({ estado: 'invalida' });
  });
});

describe('licença: portão', () => {
  const ok = (d: DadosDaLicenca, agora: Date) => ({
    dados: lida(d),
    avaliacao: avaliarLicenca(lida(d), { agora, maquina }),
  });

  it('sem licença nega e diz como ativar, sem prometer perda de dados', () => {
    const r = decidirPortao('hub', undefined);
    expect(r).toMatchObject({ ok: false, mensagem: expect.stringContaining('license activate') });
    expect(r.ok ? '' : r.mensagem).toContain('continuam intactos');
  });

  it('libera o que o plano inclui e nega o que não inclui', () => {
    expect(decidirPortao('hub', ok(dados(), AGORA))).toEqual({ ok: true });
    expect(decidirPortao('chave-externa', ok(dados(), AGORA))).toMatchObject({
      ok: false,
      mensagem: expect.stringContaining('não inclui'),
    });
  });

  it('em tolerância libera com aviso; expirada e inválida negam', () => {
    expect(decidirPortao('hub', ok(dados(), new Date(dia(32))))).toMatchObject({
      ok: true,
      aviso: expect.stringContaining('tolerância'),
    });
    expect(decidirPortao('hub', ok(dados(), new Date(dia(40))))).toMatchObject({ ok: false });
    const outraMaquina = {
      dados: lida(dados()),
      avaliacao: avaliarLicenca(lida(dados()), { agora: AGORA, maquina: 'x' }),
    };
    expect(decidirPortao('hub', outraMaquina)).toMatchObject({ ok: false });
  });

  it('a impressão da máquina é estável e não vaza o identificador', () => {
    expect(impressaoDaMaquina('abc')).toBe(impressaoDaMaquina('abc'));
    expect(impressaoDaMaquina('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(impressaoDaMaquina('abc')).not.toContain('abc');
  });
});
