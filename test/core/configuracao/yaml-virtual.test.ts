import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lerYaml } from '../../../src/core/configuracao/yaml.js';
import { textoCanonico } from '../../../src/core/configuracao/yaml-virtual.js';
import { criarArquivos } from '../../../src/plataforma/arquivos.js';

let pasta: string;
beforeEach(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'ez-yaml-'));
});
afterEach(async () => {
  await rm(pasta, { recursive: true, force: true });
});

describe('lerYaml', () => {
  it('recusa alias, chave duplicada, __proto__ e raiz que não é mapa', () => {
    expect(() => lerYaml('a: &x [1]\nb: *x\n', 'f')).toThrow();
    expect(() => lerYaml('a: 1\na: 2\n', 'f')).toThrow();
    expect(() => lerYaml('__proto__:\n  x: 1\n', 'f')).toThrow(/não é aceita/);
    expect(() => lerYaml('- 1\n', 'f')).toThrow(/mapa/);
    expect(() => lerYaml('a: [\n', 'f')).toThrow();
  });
  it('usa YAML 1.2 core: no/yes continuam texto e vazio vale mapa vazio', () => {
    expect(lerYaml('a: no\nb: yes\n', 'f')).toEqual({ a: 'no', b: 'yes' });
    expect(lerYaml('# só comentário\n', 'f')).toEqual({});
  });
});

describe('lerYaml: revisão', () => {
  it('recusa tag explícita, aviso do parser e arquivo grande', () => {
    expect(() => lerYaml('a: !!set {x: 1}\n', 'f')).toThrow();
    expect(() => lerYaml('a: !foo bar\n', 'f')).toThrow();
    expect(() => lerYaml(`a: ${'x'.repeat(200 * 1024)}\n`, 'f')).toThrow(/grande/);
  });
});

describe('arquivos com YAML virtual', () => {
  it('chave desconhecida no YAML de policy falha em vez de desligar a governança', async () => {
    const fs = await criarArquivos(pasta);
    await mkdir(join(pasta, '.harness'), { recursive: true });
    await writeFile(join(pasta, '.harness/ezproof.policy.yaml'), 'polices:\n  rules: []\n');
    await expect(fs.read('.harness/policy.json')).rejects.toThrow(/desconhecida/);
  });
  it('seção gravada num projeto com config.json antigo vai para o JSON e não esconde o config', async () => {
    const fs = await criarArquivos(pasta);
    await mkdir(join(pasta, '.harness'), { recursive: true });
    await writeFile(join(pasta, '.harness/config.json'), '{"a":1}\n');
    await fs.gravar('.harness/project-profile.json', '{"p":1}\n');
    await expect(readFile(join(pasta, '.harness/ezproof.yaml'))).rejects.toThrow();
    expect(JSON.parse(await fs.read('.harness/config.json'))).toEqual({ a: 1 });
  });
  it('YAML só com seções não esconde o config.json antigo', async () => {
    const fs = await criarArquivos(pasta);
    await mkdir(join(pasta, '.harness'), { recursive: true });
    await writeFile(join(pasta, '.harness/config.json'), '{"a":1}\n');
    await writeFile(join(pasta, '.harness/ezproof.yaml'), 'profile:\n  p: 1\n');
    expect(JSON.parse(await fs.read('.harness/config.json'))).toEqual({ a: 1 });
  });
  it('sem YAML, grava o config novo em ezproof.yaml e relê o mesmo JSON', async () => {
    const fs = await criarArquivos(pasta);
    const json = `${JSON.stringify({ configVersion: 0, environments: ['claude-code'], packages: {} }, null, 2)}\n`;
    expect(await fs.existe('.harness/config.json')).toBe(false);
    await fs.gravar('.harness/config.json', json);
    expect(await fs.existe('.harness/config.json')).toBe(true);
    expect(JSON.parse(await fs.read('.harness/config.json'))).toEqual(JSON.parse(json));
    const yaml = await readFile(join(pasta, '.harness/ezproof.yaml'), 'utf8');
    expect(yaml).toMatch(/^# ezproof/);
    await expect(readFile(join(pasta, '.harness/config.json'))).rejects.toThrow();
  });
  it('seções vão para o mesmo YAML sem pisar no config e preservam comentário', async () => {
    const fs = await criarArquivos(pasta);
    await mkdir(join(pasta, '.harness'), { recursive: true });
    await writeFile(
      join(pasta, '.harness/ezproof.yaml'),
      '# meu comentário\nconfigVersion: 0\nenvironments: [claude-code]\npackages: {}\n',
    );
    await fs.gravar('.harness/workflow.json', '{"mode":"light"}\n');
    const yaml = await readFile(join(pasta, '.harness/ezproof.yaml'), 'utf8');
    expect(yaml).toContain('# meu comentário');
    expect(yaml).toContain('workflow:');
    expect(JSON.parse(await fs.read('.harness/config.json'))).not.toHaveProperty('workflow');
    expect(JSON.parse(await fs.read('.harness/workflow.json'))).toEqual({ mode: 'light' });
    await fs.remover('.harness/workflow.json');
    expect(await fs.existe('.harness/workflow.json')).toBe(false);
  });
  it('policy e MCP vão para ezproof.policy.yaml', async () => {
    const fs = await criarArquivos(pasta);
    await fs.gravar('.harness/policy.json', '{"policyVersion":0,"rules":[]}\n');
    await fs.gravar('.harness/mcp-policy.json', '{"rules":[]}\n');
    const y = lerYaml(await readFile(join(pasta, '.harness/ezproof.policy.yaml'), 'utf8'), 'p');
    expect(Object.keys(y).sort()).toEqual(['mcp', 'policy']);
  });
  it('projeto só com JSON antigo segue funcionando e não cria YAML', async () => {
    const fs = await criarArquivos(pasta);
    await mkdir(join(pasta, '.harness'), { recursive: true });
    await writeFile(join(pasta, '.harness/config.json'), '{"a":1}\n');
    await fs.gravar('.harness/config.json', '{"a":2}\n');
    expect(JSON.parse(await readFile(join(pasta, '.harness/config.json'), 'utf8'))).toEqual({ a: 2 });
    await expect(readFile(join(pasta, '.harness/ezproof.yaml'))).rejects.toThrow();
  });
  it('lockfile novo vai para ezproof.lock.json; o antigo continua sendo lido e gravado se só ele existe', async () => {
    const fs = await criarArquivos(pasta);
    await fs.gravar('.harness/lock.json', '{"x":1}\n');
    expect(await readFile(join(pasta, '.harness/ezproof.lock.json'), 'utf8')).toBe('{"x":1}\n');
    await rm(join(pasta, '.harness/ezproof.lock.json'));
    await writeFile(join(pasta, '.harness/lock.json'), '{"x":0}\n');
    await fs.gravar('.harness/lock.json', '{"x":3}\n');
    expect(await readFile(join(pasta, '.harness/lock.json'), 'utf8')).toBe('{"x":3}\n');
  });
  it('YAML inválido falha em vez de cair no JSON antigo calado', async () => {
    const fs = await criarArquivos(pasta);
    await mkdir(join(pasta, '.harness'), { recursive: true });
    await writeFile(join(pasta, '.harness/ezproof.yaml'), 'a: &x 1\nb: *x\n');
    await expect(fs.read('.harness/config.json')).rejects.toThrow();
  });
  it('textoCanonico lê a base do PR com as mesmas regras', async () => {
    const arquivos: Record<string, string> = { '.harness/ezproof.policy.yaml': 'policy:\n  policyVersion: 0\n' };
    const ler = (c: string) => Promise.resolve(arquivos[c]);
    expect(JSON.parse((await textoCanonico('.harness/policy.json', ler)) ?? '')).toEqual({ policyVersion: 0 });
    expect(await textoCanonico('.harness/roles.json', ler)).toBeUndefined();
  });
});
