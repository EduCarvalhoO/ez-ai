// ADR-0050: hosts confiáveis (GHES e espelho), raízes de confiança (Sigstore privado e chave) e assinatura por chave.
import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CONFIANCA_PADRAO,
  type ConfiancaDoProjeto,
  conferirAssinatura,
  escolherRaiz,
} from '../../../src/core/assinatura/assinatura.js';
import { assinarComChave, impressaoDaChave } from '../../../src/core/assinatura/chave.js';
import { validarConfiguracao } from '../../../src/core/configuracao/configuracao.js';
import { partesDaUrl, problemasNosHosts, repositorioOriginal } from '../../../src/core/configuracao/hosts.js';
import { raizCobre } from '../../../src/core/configuracao/raizes.js';
import { validarManifesto } from '../../../src/core/manifesto/manifesto.js';
import { criarVerificadorSigstore } from '../../../src/plataforma/assinatura.js';

const par = () => {
  const k = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    privada: String(k.privateKey.export({ type: 'pkcs8', format: 'pem' })),
    publica: String(k.publicKey.export({ type: 'spki', format: 'pem' })),
  };
};

const config = (extra: Record<string, unknown>) =>
  JSON.stringify({ configVersion: 0, environments: ['claude-code'], allowedSources: [], packages: {}, ...extra });

const manifesto = (extra: Record<string, unknown>) =>
  JSON.stringify({
    manifestVersion: 0,
    name: 'acme/padroes',
    version: '1.0.0',
    description: 'x',
    license: 'MIT',
    repository: 'https://github.com/acme/padroes',
    components: [{ id: 'a', type: 'instruction', file: 'a.md' }],
    ...extra,
  });

describe('hosts confiáveis', () => {
  it('separa host, dono e repositório e recusa IP literal e porta', () => {
    expect(partesDaUrl('https://github.acme.com.br/acme/x')).toEqual({
      host: 'github.acme.com.br',
      owner: 'acme',
      repo: 'x',
    });
    expect(partesDaUrl('https://10.0.0.1/acme/x')).toBeUndefined();
    expect(partesDaUrl('https://github.com:8443/acme/x')).toBeUndefined();
  });

  it('espelho aponta para o original com o mesmo caminho', () => {
    const hosts = [{ host: 'git.acme.com', kind: 'mirror' as const, mirrorOf: 'github.com' }];
    expect(repositorioOriginal('https://git.acme.com/acme/x', hosts)).toBe('https://github.com/acme/x');
    expect(repositorioOriginal('https://github.com/acme/x', hosts)).toBe('https://github.com/acme/x');
  });

  it('acusa github.com declarado, espelho sem original e espelho de host não declarado', () => {
    const p = problemasNosHosts([
      { host: 'github.com', kind: 'ghes' },
      { host: 'a.acme.com', kind: 'mirror' },
      { host: 'b.acme.com', kind: 'mirror', mirrorOf: 'outro.com' },
    ]);
    expect(p.map((x) => x.indice)).toEqual([0, 1, 2]);
  });

  it('configuração recusa host não declarado e aceita o declarado', () => {
    const fora = validarConfiguracao(config({ allowedSources: ['https://github.acme.com/acme/x'] }));
    expect(fora.ok).toBe(false);
    if (!fora.ok) expect(fora.erros.map((e) => e.rule)).toContain('host-confiavel');
    const dentro = validarConfiguracao(
      config({
        allowedSources: ['https://github.acme.com/acme/x'],
        trustedHosts: [{ host: 'github.acme.com', kind: 'ghes' }],
      }),
    );
    expect(dentro.ok).toBe(true);
  });
});

describe('raízes de confiança na configuração', () => {
  it('raiz de chave exige owners e arquivo em .harness/trust/', () => {
    const r = validarConfiguracao(
      config({ trustRoots: [{ name: 'acme', kind: 'key', file: '.harness/trust/a.pub' }] }),
    );
    expect(r.ok).toBe(false);
    const ruim = validarConfiguracao(
      config({ trustRoots: [{ name: 'x', kind: 'key', file: 'a.pub', owners: ['https://github.com/acme'] }] }),
    );
    expect(ruim.ok).toBe(false);
  });

  it('publicSigstore false sem raiz é recusado; com raiz passa', () => {
    expect(validarConfiguracao(config({ publicSigstore: false })).ok).toBe(false);
    const ok = validarConfiguracao(
      config({
        publicSigstore: false,
        trustRoots: [{ name: 'acme', kind: 'key', file: '.harness/trust/a.pub', owners: ['https://github.com/acme'] }],
      }),
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.valor.publicSigstore).toBe(false);
  });

  it('owners limita a raiz ao dono', () => {
    const raiz = {
      name: 'acme',
      kind: 'key' as const,
      file: '.harness/trust/a.pub',
      owners: ['https://github.com/acme'],
    };
    expect(raizCobre(raiz, 'https://github.com/ACME/x')).toBe(true);
    expect(raizCobre(raiz, 'https://github.com/outra/x')).toBe(false);
    expect(raizCobre({ ...raiz, owners: [] }, 'https://github.com/acme/x')).toBe(false);
  });

  it('catálogo por chave exige raiz key declarada', () => {
    const r = validarConfiguracao(
      config({ catalog: { repository: 'https://github.com/acme/cat', trustRoot: 'acme' } }),
    );
    expect(r.ok).toBe(false);
  });
});

describe('manifesto', () => {
  it('aceita assinatura só por chave e normaliza', () => {
    const r = validarManifesto(manifesto({ signature: { trustRoot: 'acme' } }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.valor.signature).toEqual({ identity: 'key:acme', issuer: 'key', trustRoot: 'acme' });
  });

  it('recusa chave junto com identidade de outro jeito e aceita repositório do GHES', () => {
    expect(validarManifesto(manifesto({ signature: { trustRoot: 'acme', issuer: 'key' } })).ok).toBe(false);
    const ghes = validarManifesto(
      manifesto({
        repository: 'https://github.acme.com/acme/padroes',
        signature: {
          identity: 'https://github.acme.com/acme/padroes/.github/workflows/r.yml@refs/tags/v1.0.0',
          issuer: 'https://github.acme.com/_services/token',
          trustRoot: 'acme-sigstore',
        },
      }),
    );
    expect(ghes.ok).toBe(true);
  });
});

describe('escolha da raiz (antes da criptografia)', () => {
  const chave = {
    name: 'acme',
    kind: 'key' as const,
    file: '.harness/trust/a.pub',
    owners: ['https://github.com/acme'],
    conteudo: 'PEM',
  };
  const sig = {
    name: 'acme-sig',
    kind: 'sigstore' as const,
    file: '.harness/trust/r.json',
    owners: ['https://ghe.acme.com/acme'],
    conteudo: '{}',
  };
  const conf = (extra: Partial<ConfiancaDoProjeto> = {}): ConfiancaDoProjeto => ({
    ...CONFIANCA_PADRAO,
    raizes: [chave, sig],
    ...extra,
  });
  const wf = (repo: string, issuer = 'https://token.actions.githubusercontent.com') => ({
    identity: `${repo}/.github/workflows/r.yml@refs/tags/v1.0.0`,
    issuer,
  });

  it('Sigstore público só para github.com e só se ligado', () => {
    expect(escolherRaiz(wf('https://github.com/acme/x'), 'https://github.com/acme/x', conf())).toEqual({});
    expect(
      escolherRaiz(wf('https://github.com/acme/x'), 'https://github.com/acme/x', conf({ publicSigstore: false })),
    ).toHaveProperty('reason');
    expect(escolherRaiz(wf('https://ghe.acme.com/acme/x'), 'https://ghe.acme.com/acme/x', conf())).toHaveProperty(
      'reason',
    );
  });

  it('GHES com Sigstore privado exige o emissor do próprio GHES', () => {
    const repo = 'https://ghe.acme.com/acme/x';
    const certo = { ...wf(repo, 'https://ghe.acme.com/_services/token'), trustRoot: 'acme-sig' };
    expect(escolherRaiz(certo, repo, conf())).toEqual({ raiz: { kind: 'sigstore', conteudo: '{}' } });
    expect(
      escolherRaiz({ ...certo, issuer: 'https://token.actions.githubusercontent.com' }, repo, conf()),
    ).toHaveProperty('reason');
  });

  it('chave: raiz declarada, dono coberto e sem identidade', () => {
    const decl = { identity: 'key:acme', issuer: 'key', trustRoot: 'acme' };
    expect(escolherRaiz(decl, 'https://github.com/acme/x', conf())).toEqual({ raiz: { kind: 'key', conteudo: 'PEM' } });
    expect(escolherRaiz(decl, 'https://github.com/outra/x', conf())).toHaveProperty('reason');
    expect(escolherRaiz({ ...decl, trustRoot: 'nada' }, 'https://github.com/acme/x', conf())).toHaveProperty('reason');
  });
});

describe('assinatura por chave de ponta a ponta (verificador real)', () => {
  it('confere com a chave certa, recusa outra chave, outro conteúdo e espelho fora do original', async () => {
    const { privada, publica } = par();
    const outra = par();
    const hash = `sha256:${'a'.repeat(64)}`;
    const bundle = assinarComChave(privada, hash);
    const m = validarManifesto(manifesto({ signature: { trustRoot: 'acme' } }));
    if (!m.ok) throw new Error('manifesto');
    const raiz = (pem: string) => ({
      name: 'acme',
      kind: 'key' as const,
      file: '.harness/trust/a.pub',
      owners: ['https://github.com/acme'],
      conteudo: pem,
    });
    const hosts = [{ host: 'git.acme.com', kind: 'mirror' as const, mirrorOf: 'github.com' }];
    const v = criarVerificadorSigstore();
    const arquivos = new Map([['harness-package.sigstore.json', bundle]]);
    const origem = { type: 'github' as const, url: 'https://git.acme.com/acme/padroes', login: 'acme' };
    const ok = await conferirAssinatura(v, origem, m.valor, arquivos, hash, {
      hosts,
      publicSigstore: false,
      raizes: [raiz(publica)],
    });
    expect(ok.estado).toBe('verificada');
    if (ok.estado === 'verificada') expect(ok.signature.trustRoot).toBe('acme');
    const chaveErrada = await conferirAssinatura(v, origem, m.valor, arquivos, hash, {
      hosts,
      publicSigstore: false,
      raizes: [raiz(outra.publica)],
    });
    expect(chaveErrada.estado).toBe('invalida');
    const conteudoErrado = await conferirAssinatura(v, origem, m.valor, arquivos, `sha256:${'b'.repeat(64)}`, {
      hosts,
      publicSigstore: false,
      raizes: [raiz(publica)],
    });
    expect(conteudoErrado.estado).toBe('invalida');
    const semEspelho = await conferirAssinatura(v, origem, m.valor, arquivos, hash, {
      hosts: [],
      publicSigstore: false,
      raizes: [raiz(publica)],
    });
    expect(semEspelho.estado).toBe('invalida');
  });

  it('recusa envelope DSSE (atestação) da mesma chave: ele valeria para qualquer conteúdo', async () => {
    const { privada, publica } = par();
    const base = JSON.parse(assinarComChave(privada, 'x'));
    const payload = Buffer.from('{"_type":"https://in-toto.io/Statement/v1"}');
    const tipo = 'application/vnd.in-toto+json';
    const pae = Buffer.concat([Buffer.from(`DSSEv1 ${tipo.length} ${tipo} ${payload.length} `), payload]);
    const dsse = {
      mediaType: base.mediaType,
      verificationMaterial: base.verificationMaterial,
      dsseEnvelope: {
        payload: payload.toString('base64'),
        payloadType: tipo,
        signatures: [{ sig: sign('sha256', pae, privada).toString('base64'), keyid: '' }],
      },
    };
    const r = await criarVerificadorSigstore().verificar({
      bundle: JSON.stringify(dsse),
      artefato: `sha256:${'c'.repeat(64)}`,
      identity: 'key:acme',
      issuer: 'key',
      raiz: { kind: 'key', conteudo: publica },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/DSSE/);
  });

  it('recusa Ed25519 ao assinar e a impressão é estável entre privada e pública', () => {
    const ed = generateKeyPairSync('ed25519');
    expect(() => assinarComChave(String(ed.privateKey.export({ type: 'pkcs8', format: 'pem' })), 'x')).toThrow(/EC/);
    const { privada, publica } = par();
    expect(impressaoDaChave(privada)).toBe(impressaoDaChave(publica));
  });
});

describe('API do GHES no job de servidor', () => {
  it('só aceita GITHUB_API_URL de host ghes declarado na configuração da base', async () => {
    const { apiDoGhes } = await import('../../../src/cli/main.js');
    const comGhes = config({ trustedHosts: [{ host: 'ghe.acme.com', kind: 'ghes' }] });
    const base = (texto?: string) => ({ read: async () => texto });
    expect(await apiDoGhes(base(comGhes), undefined)).toBeUndefined();
    expect(await apiDoGhes(base(comGhes), 'https://api.github.com')).toBeUndefined();
    expect(await apiDoGhes(base(comGhes), 'https://ghe.acme.com/api/v3')).toBe('https://ghe.acme.com/api/v3');
    await expect(apiDoGhes(base(config({})), 'https://ghe.acme.com/api/v3')).rejects.toThrow(/ghes/);
    await expect(apiDoGhes(base(comGhes), 'https://evil.com/api/v3')).rejects.toThrow();
  });
});
