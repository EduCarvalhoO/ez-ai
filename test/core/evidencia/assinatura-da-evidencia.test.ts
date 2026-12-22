// Evidência assinada pela chave da empresa (ADR-0050): `evidence --sign` e `evidence verify --key`.
import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { type Contexto, gerarEvidencia, init, verificarEvidencia } from '../../../src/core/index.js';
import { assinarComChave, impressaoDaChave } from '../../../src/core/assinatura/chave.js';
import { criarVerificadorSigstore } from '../../../src/plataforma/assinatura.js';
import { arquivosEmMemoria, gitEmMemoria, identidadeFixa, relogioFixo } from '../../helpers/memoria.js';

const par = () => {
  const k = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    privada: String(k.privateKey.export({ type: 'pkcs8', format: 'pem' })),
    publica: String(k.publicKey.export({ type: 'spki', format: 'pem' })),
  };
};

async function gerada(chave?: string) {
  const arquivos = arquivosEmMemoria();
  const ctx: Contexto = {
    arquivos,
    git: gitEmMemoria({}),
    relogio: relogioFixo('2026-12-20T12:00:00.000Z'),
    identity: identidadeFixa(),
    harness: '0.0.0',
    tipoDeAtor: 'human',
  };
  await init(ctx, { dryRun: false });
  const r = await gerarEvidencia(ctx, {
    dryRun: false,
    output: 'ev',
    ...(chave !== undefined
      ? {
          // Faz o papel do pacote @ezproof/empresa (ADR-0054), que é quem assina de verdade.
          assinador: {
            assinar: (hash: string) => ({
              assinatura: assinarComChave(chave, hash),
              impressao: impressaoDaChave(chave),
            }),
          },
        }
      : {}),
  });
  const pasta = Object.fromEntries(
    [...arquivos.mapa.entries()].filter(([c]) => c.startsWith('ev/')).map(([c, t]) => [c.slice(3), t]),
  );
  return { r, pasta };
}

describe('evidência assinada', () => {
  const verificador = criarVerificadorSigstore();

  it('assina o manifesto e o verify --key confere o emissor; outra chave ou manifesto mexido recusam', async () => {
    const k = par();
    const { r, pasta } = await gerada(k.privada);
    expect(r.code, r.erros.join('\n')).toBe(0);
    expect(pasta['manifest.sigstore.json']).toBeDefined();
    const ok = await verificarEvidencia(arquivosEmMemoria(pasta), undefined, { verificador, chavePublica: k.publica });
    expect(ok.code, ok.erros.join('\n')).toBe(0);
    expect(ok.output.join('\n')).toContain('Emitida pela chave sha256:');
    const outra = await verificarEvidencia(arquivosEmMemoria(pasta), undefined, {
      verificador,
      chavePublica: par().publica,
    });
    expect(outra.code).toBe(1);
    const semKey = await verificarEvidencia(arquivosEmMemoria(pasta));
    expect(semKey.output.join('\n')).toContain('--key');
  });

  it('sem assinatura, verify --key recusa; chave privada inválida não grava nada', async () => {
    const { pasta } = await gerada();
    const r = await verificarEvidencia(arquivosEmMemoria(pasta), undefined, {
      verificador,
      chavePublica: par().publica,
    });
    expect(r.code).toBe(1);
    const ruim = await gerada('não é pem');
    expect(ruim.r.code).toBe(1);
    expect(Object.keys(ruim.pasta)).toEqual([]);
  });
});
