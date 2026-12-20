// Registro privado do pacote de empresa (ADR-0053): o mínimo do protocolo do npm (packument + tarball) para
// `npm install @ez-ai/empresa` com a licença como senha (`_authToken` no .npmrc).
import { createHash } from 'node:crypto';
import { copyFile, link, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
/** Campos do package.json que o npm precisa no packument para resolver e instalar. */
const CAMPOS = [
  'name',
  'version',
  'description',
  'license',
  'type',
  'main',
  'exports',
  'bin',
  'engines',
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
] as const;

/** Nome de arquivo seguro do pacote: `@ez-ai/empresa` → `ez-ai-empresa`. */
function base(nome: string): string {
  return nome.replace(/^@/, '').replace('/', '-');
}

/** Lê `package/package.json` de um .tgz (tar mínimo: só procura a entrada, sem extrair nada em disco). */
export function lerManifestoDoTarball(tgz: Buffer): Record<string, unknown> {
  const tar = gunzipSync(tgz, { maxOutputLength: 200 * 1024 * 1024 });
  let pos = 0;
  while (pos + 512 <= tar.length) {
    const cabecalho = tar.subarray(pos, pos + 512);
    if (cabecalho.every((b) => b === 0)) break;
    const nome = cabecalho.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    const tamanho = Number.parseInt(
      cabecalho.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0',
      8,
    );
    const inicio = pos + 512;
    if (nome === 'package/package.json') {
      const v: unknown = JSON.parse(tar.subarray(inicio, inicio + tamanho).toString('utf8'));
      if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('package.json inválido no tarball');
      return v as Record<string, unknown>;
    }
    pos = inicio + Math.ceil(tamanho / 512) * 512;
  }
  throw new Error('o tarball não tem package/package.json');
}

/** Admin: confere o tarball e o guarda na pasta de pacotes com o manifesto e os hashes ao lado. Nunca sobrescreve. */
export async function publicarTarball(pasta: string, nomeEsperado: string, arquivoTgz: string): Promise<string> {
  const bytes = await readFile(arquivoTgz);
  const manifesto = lerManifestoDoTarball(bytes);
  if (manifesto.name !== nomeEsperado)
    throw new Error(`o pacote precisa se chamar ${nomeEsperado} (veio ${String(manifesto.name)})`);
  const versao = manifesto.version;
  if (typeof versao !== 'string' || !SEMVER.test(versao)) throw new Error('versão do pacote inválida');
  await mkdir(pasta, { recursive: true, mode: 0o700 });
  const destino = join(pasta, `${base(nomeEsperado)}-${versao}.tgz`);
  const destinoDoJson = join(pasta, `${base(nomeEsperado)}-${versao}.json`);
  const util = Object.fromEntries(CAMPOS.filter((c) => manifesto[c] !== undefined).map((c) => [c, manifesto[c]]));
  const sidecar = {
    ...util,
    _hashes: {
      shasum: createHash('sha1').update(bytes).digest('hex'),
      integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
    },
  };
  // Cada arquivo nasce por `link` de um temporário: o link falha se o destino já existe (nada de checar e depois gravar).
  // Republicar a mesma versão mudaria a integridade que os clientes já viram (EINTEGRITY): suba uma versão nova.
  // O manifesto vai primeiro: o tarball é o que torna a versão visível, então um corte no meio não deixa versão pela metade.
  const temporarioDoJson = join(pasta, `.${base(nomeEsperado)}-${versao}.json.tmp`);
  const temporarioDoTgz = join(pasta, `.${base(nomeEsperado)}-${versao}.tgz.tmp`);
  try {
    await writeFile(temporarioDoJson, `${JSON.stringify(sidecar, null, 2)}\n`);
    await copyFile(arquivoTgz, temporarioDoTgz);
    for (const [de, para] of [
      [temporarioDoJson, destinoDoJson],
      [temporarioDoTgz, destino],
    ] as const) {
      try {
        await link(de, para);
      } catch (e: unknown) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') {
          throw new Error(`${nomeEsperado}@${versao} já foi publicado; publique uma versão nova`);
        }
        throw e;
      }
    }
  } finally {
    await rm(temporarioDoJson, { force: true });
    await rm(temporarioDoTgz, { force: true });
  }
  return versao;
}

export interface RegistroDePacotes {
  readonly packument: () => Promise<Record<string, unknown> | undefined>;
  /** Bytes do tarball de uma versão; só abre arquivos cujo nome sai da lista da pasta (nunca do pedido). */
  readonly tarball: (versao: string) => Promise<Buffer | undefined>;
}

function comparar(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true });
}

export function criarRegistro(pasta: string, nome: string, urlPublica: string): RegistroDePacotes {
  const prefixo = `${base(nome)}-`;
  async function versoes(): Promise<string[]> {
    const nomes = await readdir(pasta).catch(() => [] as string[]);
    return nomes
      .filter((n) => n.startsWith(prefixo) && n.endsWith('.tgz'))
      .map((n) => n.slice(prefixo.length, -'.tgz'.length))
      .filter((v) => SEMVER.test(v));
  }
  return {
    packument: async () => {
      const lista = await versoes();
      if (lista.length === 0) return undefined;
      const mapa: Record<string, unknown> = {};
      const curto = nome.split('/').pop() ?? nome;
      for (const v of lista) {
        const { _hashes, ...manifesto } = JSON.parse(
          await readFile(join(pasta, `${prefixo}${v}.json`), 'utf8'),
        ) as Record<string, unknown>;
        mapa[v] = {
          ...manifesto,
          _id: `${nome}@${v}`,
          dist: { ...(_hashes as object), tarball: `${urlPublica}/npm/${nome}/-/${curto}-${v}.tgz` },
        };
      }
      // "latest" é a maior versão estável; pré-release só vira latest se não houver nenhuma estável.
      const estaveis = lista.filter((v) => !v.includes('-')).sort(comparar);
      const todas = [...lista].sort(comparar);
      const latest = estaveis[estaveis.length - 1] ?? todas[todas.length - 1];
      return { name: nome, 'dist-tags': { latest }, versions: mapa };
    },
    tarball: async (versao) => {
      if (!(await versoes()).includes(versao)) return undefined;
      return readFile(join(pasta, `${prefixo}${versao}.tgz`));
    },
  };
}
