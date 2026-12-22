import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  apagarArquivoDaLicenca,
  chamarServidorDeLicencas,
  enderecoDoServidor,
  gravarArquivoDaLicenca,
  identificadorDaMaquina,
  lerArquivoDaLicenca,
  pastaDoEzProof,
} from '../../src/plataforma/licenca.js';

const pastas: string[] = [];
function nova(): string {
  const p = mkdtempSync(join(tmpdir(), 'ezproof-lic-'));
  pastas.push(p);
  return p;
}
afterEach(() => {
  for (const p of pastas.splice(0)) rmSync(p, { recursive: true, force: true });
});

describe('licença na máquina', () => {
  it('grava, lê e apaga o arquivo da licença', async () => {
    const pasta = join(nova(), 'sub');
    expect(await lerArquivoDaLicenca(pasta)).toBeUndefined();
    await gravarArquivoDaLicenca(pasta, {
      token: 't',
      servidor: 'https://x.y',
      ultimoVistoEm: '2026-12-20T00:00:00.000Z',
    });
    expect(await lerArquivoDaLicenca(pasta)).toEqual({
      token: 't',
      servidor: 'https://x.y',
      ultimoVistoEm: '2026-12-20T00:00:00.000Z',
    });
    await apagarArquivoDaLicenca(pasta);
    expect(await lerArquivoDaLicenca(pasta)).toBeUndefined();
  });

  it('arquivo corrompido ou de formato errado conta como sem licença', async () => {
    const pasta = nova();
    writeFileSync(join(pasta, 'license.json'), '{nao-json');
    expect(await lerArquivoDaLicenca(pasta)).toBeUndefined();
    writeFileSync(join(pasta, 'license.json'), JSON.stringify({ token: 1 }));
    expect(await lerArquivoDaLicenca(pasta)).toBeUndefined();
  });

  it('a pasta de estado vem de EZPROOF_HOME', () => {
    expect(pastaDoEzProof({ EZPROOF_HOME: '/x/y' })).toBe('/x/y');
    expect(pastaDoEzProof({})).toContain('.ezproof');
  });

  it('o identificador da máquina é estável entre chamadas', async () => {
    const pasta = nova();
    mkdirSync(pasta, { recursive: true });
    const a = await identificadorDaMaquina(pasta);
    expect(a.length).toBeGreaterThanOrEqual(16);
    expect(await identificadorDaMaquina(pasta)).toBe(a);
  });

  it('só fala com servidor https (http só em localhost) e sem segredo na URL', () => {
    expect(enderecoDoServidor('https://licencas.exemplo.com')).toBeInstanceOf(URL);
    expect(enderecoDoServidor('http://localhost:8787')).toBeInstanceOf(URL);
    expect(enderecoDoServidor('http://127.0.0.1:1')).toBeInstanceOf(URL);
    expect(enderecoDoServidor('http://exemplo.com')).toContain('https');
    expect(enderecoDoServidor('ftp://exemplo.com')).toContain('https');
    expect(enderecoDoServidor('nada')).toContain('inválido');
    expect(enderecoDoServidor('https://u:p@exemplo.com')).toContain('usuário');
    expect(enderecoDoServidor('https://exemplo.com/?a=1')).toContain('parâmetros');
  });

  it('recusa chamar servidor com endereço inseguro antes de abrir a rede', async () => {
    await expect(chamarServidorDeLicencas('http://exemplo.com', '/v1/renew', {})).rejects.toThrow(/https/);
  });
});
