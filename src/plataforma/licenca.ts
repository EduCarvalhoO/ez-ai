// Licença na máquina (ADR-0053): arquivo em ~/.ezproof, identificador da máquina e cliente HTTP do servidor de licenças.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const executar = promisify(execFile);
const ARQUIVO = 'license.json';
const ARQUIVO_DA_MAQUINA = 'machine-id';
const LIMITE_DA_RESPOSTA = 65_536;
const PRAZO_DA_CHAMADA_MS = 10_000;

/** Pasta de estado do ezproof fora do projeto (a mesma do login): `EZPROOF_HOME` ou `~/.ezproof`. */
export function pastaDoEzProof(env: NodeJS.ProcessEnv = process.env): string {
  return env.EZPROOF_HOME ?? join(homedir(), '.ezproof');
}

export interface ArquivoDaLicenca {
  readonly token: string;
  readonly servidor: string;
  /** Maior data já vista com esta licença (detecta relógio voltado para trás). */
  readonly ultimoVistoEm?: string;
  /** Última tentativa de renovação (evita bater no servidor a cada comando). */
  readonly ultimaTentativaEm?: string;
}

function ehArquivoDaLicenca(v: unknown): v is ArquivoDaLicenca {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return (
    typeof o.token === 'string' &&
    typeof o.servidor === 'string' &&
    (o.ultimoVistoEm === undefined || typeof o.ultimoVistoEm === 'string') &&
    (o.ultimaTentativaEm === undefined || typeof o.ultimaTentativaEm === 'string')
  );
}

export async function lerArquivoDaLicenca(pasta: string): Promise<ArquivoDaLicenca | undefined> {
  let texto: string;
  try {
    texto = await readFile(join(pasta, ARQUIVO), 'utf8');
  } catch {
    return undefined;
  }
  try {
    const v: unknown = JSON.parse(texto);
    return ehArquivoDaLicenca(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Grava por arquivo temporário + rename (nunca deixa a licença pela metade) e com acesso só do dono. */
export async function gravarArquivoDaLicenca(pasta: string, dados: ArquivoDaLicenca): Promise<void> {
  await mkdir(pasta, { recursive: true, mode: 0o700 });
  const temporario = join(pasta, `${ARQUIVO}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  await writeFile(temporario, `${JSON.stringify(dados, null, 2)}\n`, { mode: 0o600 });
  await rename(temporario, join(pasta, ARQUIVO));
}

export async function apagarArquivoDaLicenca(pasta: string): Promise<void> {
  await rm(join(pasta, ARQUIVO), { force: true });
}

async function identificadorDoSistema(): Promise<string | undefined> {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await executar(
        'reg',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { windowsHide: true, timeout: 5000 },
      );
      return /MachineGuid\s+REG_SZ\s+(\S+)/.exec(stdout)?.[1];
    }
    if (process.platform === 'darwin') {
      const { stdout } = await executar('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { timeout: 5000 });
      return /"IOPlatformUUID"\s*=\s*"([^"]+)"/.exec(stdout)?.[1];
    }
    for (const caminho of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
      const texto = (await readFile(caminho, 'utf8').catch(() => '')).trim();
      if (texto.length >= 16) return texto;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Identificador da máquina: o do sistema (MachineGuid, machine-id, IOPlatformUUID) ou, sem ele (contêiner), um
 * sorteado uma vez e guardado na pasta de estado. Nunca é enviado em claro: só a impressão (sha256).
 */
export async function identificadorDaMaquina(pasta: string): Promise<string> {
  let doSistema = await identificadorDoSistema();
  if (!doSistema && process.platform !== 'linux') {
    // Windows e macOS sempre têm identificador: uma falha de consulta (tempo, política) não vira máquina nova.
    doSistema = await identificadorDoSistema();
    if (!doSistema) throw new Error('não consegui ler o identificador desta máquina (tente de novo)');
  }
  if (doSistema) return doSistema;
  const caminho = join(pasta, ARQUIVO_DA_MAQUINA);
  const guardado = (await readFile(caminho, 'utf8').catch(() => '')).trim();
  if (/^[0-9a-f]{32}$/.test(guardado)) return guardado;
  const novo = randomBytes(16).toString('hex');
  await mkdir(pasta, { recursive: true, mode: 0o700 });
  await writeFile(caminho, `${novo}\n`, { mode: 0o600 });
  return novo;
}

export interface RespostaDoServidorDeLicencas {
  readonly status: number;
  readonly corpo: unknown;
}

export type ChamarServidorDeLicencas = (
  servidor: string,
  caminho: string,
  corpo: unknown,
) => Promise<RespostaDoServidorDeLicencas>;

/** O servidor de licenças só é falado por HTTPS (HTTP só em loopback, para teste local). */
export function enderecoDoServidor(texto: string): URL | string {
  let url: URL;
  try {
    url = new URL(texto);
  } catch {
    return `endereço do servidor de licenças inválido: "${texto}"`;
  }
  const loopback = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    return 'o servidor de licenças precisa de https:// (http só em localhost)';
  }
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '') {
    return 'o endereço do servidor de licenças não pode ter usuário, parâmetros ou fragmento';
  }
  return url;
}

export const chamarServidorDeLicencas: ChamarServidorDeLicencas = async (servidor, caminho, corpo) => {
  const url = enderecoDoServidor(servidor);
  if (typeof url === 'string') throw new Error(url);
  const destino = new URL(`${url.pathname.replace(/\/+$/, '')}${caminho}`, url);
  const resposta = await fetch(destino, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(corpo),
    redirect: 'error',
    signal: AbortSignal.timeout(PRAZO_DA_CHAMADA_MS),
  });
  const partes: Buffer[] = [];
  let total = 0;
  if (resposta.body) {
    for await (const parte of resposta.body) {
      total += parte.length;
      // Para de ler assim que passa do teto: um servidor hostil não enche a memória.
      if (total > LIMITE_DA_RESPOSTA) throw new Error('resposta grande demais do servidor de licenças');
      partes.push(Buffer.from(parte));
    }
  }
  const bytes = Buffer.concat(partes);
  let json: unknown;
  try {
    json = JSON.parse(bytes.toString('utf8'));
  } catch {
    json = undefined;
  }
  return { status: resposta.status, corpo: json };
};
