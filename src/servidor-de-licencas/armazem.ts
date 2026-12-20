// Armazém do servidor de licenças (ADR-0053): um arquivo JSON com trava de arquivo e gravação atômica.
// Serve a dezenas de clientes por processo; quem precisar de mais troca este módulo por um banco, o resto não muda.
import { randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface Ativacao {
  /** Identificador da licença desta ativação (fica igual nas renovações). */
  id: string;
  nome: string;
  ativadaEm: string;
  renovadaEm: string;
}

export interface Cobranca {
  /** Valor esperado do Pix, em reais ("49.90"); vazio = qualquer valor confirma. */
  valor?: string;
  criadaEm: string;
  pagaEm?: string;
  endToEndId?: string;
}

export interface Cliente {
  id: string;
  nome: string;
  email?: string;
  plano: string;
  /** sha256 hex do código da conta. O código em si nunca é guardado. */
  chaveHash: string;
  criadoEm: string;
  /** Pago até esta data; sem pagamento ainda = nulo (não ativa). */
  pagoAte: string | null;
  suspenso: boolean;
  /** Ativações por impressão da máquina. */
  ativacoes: Record<string, Ativacao>;
  /** Cobranças Pix esperadas, por txid. */
  cobrancas: Record<string, Cobranca>;
}

export interface EventoDoServidor {
  em: string;
  tipo: string;
  cliente?: string;
  detalhe?: string;
}

export interface Dados {
  v: 1;
  clientes: Record<string, Cliente>;
  eventos: EventoDoServidor[];
}

const MAXIMO_DE_EVENTOS = 1000;
const ESPERA_DA_TRAVA_MS = 5000;
const TRAVA_VELHA_MS = 30_000;

export function dadosVazios(): Dados {
  return { v: 1, clientes: {}, eventos: [] };
}

function dormir(ms: number): Promise<void> {
  return new Promise((ok) => setTimeout(ok, ms));
}

export class Armazem {
  private fila: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly arquivo: string,
    private readonly agora: () => Date = () => new Date(),
  ) {}

  async ler(): Promise<Dados> {
    let texto: string;
    try {
      texto = await readFile(this.arquivo, 'utf8');
    } catch (e: unknown) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return dadosVazios();
      throw e;
    }
    const v: unknown = JSON.parse(texto);
    if (typeof v !== 'object' || v === null || (v as { v?: unknown }).v !== 1) {
      throw new Error(`${this.arquivo} não é um armazém de licenças válido`);
    }
    return v as Dados;
  }

  /** Lê, aplica `fn` e grava (se `fn` não lançar), com trava entre processos (servidor e comandos de admin). */
  transacao<T>(fn: (dados: Dados) => T | Promise<T>): Promise<T> {
    const proxima = this.fila.then(() => this.comTrava(fn));
    this.fila = proxima.catch(() => undefined);
    return proxima;
  }

  registrar(dados: Dados, tipo: string, cliente?: string, detalhe?: string): void {
    dados.eventos.push({
      em: this.agora().toISOString(),
      tipo,
      ...(cliente ? { cliente } : {}),
      ...(detalhe ? { detalhe: detalhe.slice(0, 200) } : {}),
    });
    if (dados.eventos.length > MAXIMO_DE_EVENTOS) dados.eventos.splice(0, dados.eventos.length - MAXIMO_DE_EVENTOS);
  }

  private async comTrava<T>(fn: (dados: Dados) => T | Promise<T>): Promise<T> {
    const trava = `${this.arquivo}.lock`;
    const meu = `${process.pid}:${randomBytes(8).toString('hex')}`;
    await mkdir(dirname(this.arquivo), { recursive: true, mode: 0o700 });
    const limite = Date.now() + ESPERA_DA_TRAVA_MS;
    for (;;) {
      try {
        await writeFile(trava, meu, { flag: 'wx', mode: 0o600 });
        break;
      } catch (e: unknown) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        if (await travaAbandonada(trava)) await rm(trava, { force: true });
        else if (Date.now() > limite) throw new Error('o armazém de licenças está ocupado; tente de novo');
        else await dormir(25);
      }
    }
    try {
      const dados = await this.ler();
      const resultado = await fn(dados);
      const temporario = `${this.arquivo}.${process.pid}.tmp`;
      await writeFile(temporario, `${JSON.stringify(dados, null, 2)}\n`, { mode: 0o600 });
      await rename(temporario, this.arquivo);
      return resultado;
    } finally {
      // Só solta a trava que é sua: uma trava velha apagada por outro processo não leva a dele junto.
      if ((await readFile(trava, 'utf8').catch(() => '')) === meu) await rm(trava, { force: true });
    }
  }
}

/** Trava de um processo que morreu (neste computador) ou parada há mais de 30 s. */
async function travaAbandonada(trava: string): Promise<boolean> {
  // Um handle só: o tamanho, a idade e o conteúdo vêm do mesmo arquivo, sem checar e depois reabrir o caminho.
  const arquivo = await open(trava, 'r').catch(() => undefined);
  if (arquivo === undefined) return false;
  try {
    const info = await arquivo.stat();
    if (Date.now() - info.mtimeMs > TRAVA_VELHA_MS) return true;
    const pid = Number.parseInt((await arquivo.readFile('utf8')).split(':')[0] ?? '', 10);
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0);
      return false;
    } catch (e: unknown) {
      return (e as NodeJS.ErrnoException).code === 'ESRCH';
    }
  } finally {
    await arquivo.close();
  }
}
