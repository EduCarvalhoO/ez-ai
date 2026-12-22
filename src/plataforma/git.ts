// Porta Git com o `git` do sistema (ADR-0005, ADR-0018, T3): só repositórios https do GitHub, argumentos em array e
// depois de `--`, protocolos travados por `-c` e variável de ambiente, nenhum hook ou código do pacote executa.
// Lê blobs do commit (não a cópia de trabalho) e recusa symlink e submódulo no pacote.
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { HOST_DO_ESPELHO_OFICIAL, PADRAO_HOST } from '../core/configuracao/hosts.js';
import type { Git } from '../core/portas/index.js';
import { escaparInvisiveis } from '../core/seguranca/caminhos.js';
import { lerArquivoDaLicenca, pastaDoEzProof } from './licenca.js';

// O host vem do núcleo, que só chega aqui com github.com ou um host de `trustedHosts` (ADR-0050). Aqui só a forma:
// https, nome DNS sem porta, usuário nem IP literal.
const REPOSITORIO = new RegExp(
  `^https://${PADRAO_HOST}/[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9._-]{1,100}$`,
);
const TAG = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;
const COMMIT = /^[0-9a-f]{40}$/;
// Caminho de arquivo na raiz do repositório, sem diretório e sem começar por `-` (nunca vira opção do git).
const CAMINHO_PEDIDO = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;
const MAXIMO_DE_ARQUIVOS = 1000;
const MAXIMO_DE_BYTES_POR_ARQUIVO = 1024 * 1024;
/** Soma dos blobs de um pacote; cabe no buffer de saída do executor (M4). */
const MAXIMO_DE_BYTES_DO_PACOTE = 48 * 1024 * 1024;

/**
 * Executa `git` com os argumentos; injetável para teste. Devolve o stdout. `entrada` vai para o stdin (usado por
 * `cat-file --batch`, que lê todos os blobs num processo só).
 */
export type ExecutorDeGit = (
  argumentos: readonly string[],
  cwd?: string,
  binario?: boolean,
  entrada?: string,
) => Promise<string>;

const executar = promisify(execFile);
const DECODIFICADOR = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true,
});

const TRAVAS = ['-c', 'protocol.allow=never', '-c', 'protocol.https.allow=always', '-c', 'core.hooksPath=/dev/null'];

/**
 * Ambiente do git sem nenhuma variável `GIT_*` herdada (B3): `GIT_DIR`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_PARAMETERS` e
 * afins mudariam o repositório lido ou desfariam as travas de `-c`. Só ficam as que o harness define.
 */
export function ambienteDoGit(herdado: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const limpo = Object.fromEntries(Object.entries(herdado).filter(([k]) => !/^GIT_/i.test(k)));
  return {
    ...limpo,
    GIT_ALLOW_PROTOCOL: 'https',
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_NOSYSTEM: '1',
    // Sem janela de login do Git Credential Manager nem autenticação integrada do Windows (ADR-0057), e texto de erro estável.
    // `GIT_ASKPASS` vazio (definido) desliga também `core.askPass` e `SSH_ASKPASS`: nenhuma janela de senha.
    GIT_ASKPASS: '',
    SSH_ASKPASS: '',
    GCM_INTERACTIVE: 'never',
    GCM_ALLOW_WINDOWSAUTH: 'false',
    LC_ALL: 'C',
  };
}

/** Ajudantes de credencial aceitos da configuração do sistema (ADR-0057): só estes nomes, nunca caminho nem shell. */
const AJUDANTES_CONHECIDOS = new Set(['manager', 'manager-core', 'osxkeychain', 'wincred', 'libsecret']);

/**
 * Interpreta `git config --system --get-all credential.helper` (um valor por linha): valor vazio zera
 * a lista; ficam só os ajudantes conhecidos. Forma `!comando`, caminho e nome desconhecido são descartados (ADR-0057).
 */
export function ajudantesDeCredencial(saida: string): string[] {
  let lista: string[] = [];
  // O git termina a saída com `\n`; o último pedaço vazio não é valor vazio.
  for (const linha of saida.replace(/\n$/, '').split('\n')) {
    const valor = linha.replace(/\r$/, '').trim();
    if (valor === '') lista = [];
    else if (AJUDANTES_CONHECIDOS.has(valor)) lista.push(valor);
  }
  return lista;
}

/**
 * Argumentos `-c` com os ajudantes do sistema. Sem zerar a lista: o ajudante do usuário (inclusive o de
 * `gh auth setup-git`) responde primeiro; o do sistema só entra quando o usuário não configurou nenhum (ADR-0057).
 */
export function argumentosDeCredencial(ajudantes: readonly string[]): string[] {
  return ajudantes.flatMap((a) => ['-c', `credential.helper=${a}`]);
}

type ExecutarConfig = (argumentos: readonly string[], env: NodeJS.ProcessEnv) => Promise<string>;

const lerConfigDoSistema: ExecutarConfig = async (argumentos, env) =>
  (await executar('git', [...argumentos], { env, timeout: 10_000 })).stdout;

/**
 * Cria o leitor do ajudante de credencial da configuração do sistema (onde o Git para Windows põe o `manager`). Só esse
 * valor entra; o resto da configuração do sistema continua ignorado (`GIT_CONFIG_NOSYSTEM`). Guarda o resultado quando o
 * git respondeu (inclusive "chave ausente", código 1); falha de leitura vale "sem ajudante" só naquela chamada.
 */
export function criarLeitorDeCredenciais(executarConfig: ExecutarConfig, herdado: NodeJS.ProcessEnv) {
  let guardado: Promise<string[]> | undefined;
  return (): Promise<string[]> => {
    guardado ??= (async () => {
      const env = ambienteDoGit(herdado);
      delete env.GIT_CONFIG_NOSYSTEM;
      try {
        // Quem configurou ajudante no próprio usuário (inclusive o vazio, que desliga) decide: o do sistema não entra.
        const usuario = await executarConfig(
          ['config', '--global', '--get-regexp', '^credential\\.(.*\\.)?helper$'],
          env,
        ).catch((erro: unknown) => {
          if (typeof erro === 'object' && erro !== null && 'code' in erro && erro.code === 1) return '';
          throw erro;
        });
        if (usuario.trim() !== '') return [];
        return ajudantesDeCredencial(
          await executarConfig(['config', '--system', '--get-all', 'credential.helper'], env),
        );
      } catch (erro: unknown) {
        const ausente = typeof erro === 'object' && erro !== null && 'code' in erro && erro.code === 1;
        if (!ausente) guardado = undefined;
        return [];
      }
    })();
    return guardado;
  };
}

const lerCredenciaisDoSistema = criarLeitorDeCredenciais(lerConfigDoSistema, process.env);

/** Texto do erro do git: distingue falta de login das demais falhas, sem repetir a saída bruta (pode ter URL). */
export function mensagemDeFalhaDoGit(stderr: string): string {
  if (/Authentication failed|HTTP 40[13]|error: 40[13]|Permission denied|access denied/i.test(stderr)) {
    return 'o servidor recusou o login do Git desta máquina (credencial vencida, sem permissão ou sem autorização de SSO). Entre de novo (`gh auth login`) e confira se a conta tem acesso ao repositório.';
  }
  if (/could not read (?:Username|Password)|terminal prompts disabled/i.test(stderr)) {
    return (
      'o servidor pediu login e o ezproof não encontrou credencial. Se o repositório é privado, entre no Git desta máquina ' +
      '(`gh auth login` e depois `gh auth setup-git`, ou o Git Credential Manager) e tente de novo. ' +
      'O GitHub responde igual para repositório privado sem acesso e para repositório inexistente; confira também o endereço.'
    );
  }
  if (/Repository not found|repository '.*' not found/i.test(stderr)) {
    return 'o servidor não achou o repositório: ele não existe ou a sua conta não tem acesso (o GitHub responde igual nos dois casos). Confira o endereço e o login do Git.';
  }
  if (/Could not resolve host|unable to access|timed out|Connection (?:refused|reset)|SSL/i.test(stderr)) {
    return 'o git não conseguiu falar com o servidor (rede, proxy ou certificado); confira a conexão e tente de novo.';
  }
  if (/couldn't find remote ref|not our ref|invalid ref|Remote branch/i.test(stderr)) {
    return 'a versão pedida não existe no repositório; confira a tag.';
  }
  return 'o git falhou ao acessar o repositório (rede, login, repositório ou versão inexistente); confira a origem e a tag.';
}

/**
 * Texto do erro quando o pacote vem do espelho do servidor de licenças (ADR-0061). O git escreve coisas diferentes para
 * cada resposta do servidor (401 vira "could not read Username"; 402, 403, 429 e 5xx viram "returned error: NNN"), então
 * cada caso ganha o seu texto. `undefined` quando o erro não é do espelho.
 */
export function mensagemDoEspelho(
  stderr: string,
  { comLicenca, doEspelho }: { readonly comLicenca: boolean; readonly doEspelho: boolean },
): string | undefined {
  if (!doEspelho) return undefined;
  const codigo = /returned error: (\d{3})/.exec(stderr)?.[1];
  const semLogin = /could not read (?:Username|Password)|terminal prompts disabled|Authentication failed/i.test(stderr);
  if (codigo === '402') {
    return 'o servidor de licenças diz que a conta está suspensa ou sem pagamento em dia. Fale com o suporte.';
  }
  if (codigo === '429') return 'o servidor de licenças recebeu pedidos demais; espere um minuto e tente de novo.';
  if (codigo?.startsWith('5')) {
    return 'o servidor de licenças está com problema agora (erro do servidor); tente de novo em alguns minutos.';
  }
  if (!comLicenca && (semLogin || codigo === '401' || codigo === '403')) {
    return 'este pacote vem do servidor de licenças e esta máquina não tem licença ativada para ele. Rode "ezproof license activate" (veja "ezproof license status").';
  }
  if (comLicenca && (semLogin || codigo === '401' || codigo === '403')) {
    return 'o servidor de licenças recusou a licença desta máquina (vencida, desativada ou plano sem as regras de norma). Rode "ezproof license status" e, se preciso, "ezproof license renew".';
  }
  return undefined;
}

const TOKEN_DE_LICENCA = /^[A-Za-z0-9._~+/=-]{10,4096}$/;

/**
 * Licença como senha do espelho oficial (ADR-0061): só quando o repositório pedido está no MESMO host do servidor de
 * licenças em que a pessoa ativou a licença (https, nome exato). A licença vai por variável de ambiente `GIT_CONFIG_*`
 * (não aparece na lista de processos), restrita à URL desse host, e sem seguir redirecionamento para outro host.
 */
export function ambienteDaLicenca(
  argumentos: readonly string[],
  licenca: { readonly token: string; readonly servidor: string } | undefined,
): NodeJS.ProcessEnv {
  if (licenca === undefined || !TOKEN_DE_LICENCA.test(licenca.token)) return {};
  const repositorio = argumentos.find((a) => a.startsWith('https://'));
  if (repositorio === undefined) return {};
  let alvo: URL;
  let servidor: URL;
  try {
    alvo = new URL(repositorio);
    servidor = new URL(licenca.servidor);
  } catch {
    return {};
  }
  if (servidor.protocol !== 'https:' || alvo.protocol !== 'https:' || alvo.host !== servidor.host) return {};
  return {
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: `http.https://${alvo.host}/.extraHeader`,
    GIT_CONFIG_VALUE_0: `Authorization: Bearer ${licenca.token}`,
    GIT_CONFIG_KEY_1: 'http.followRedirects',
    GIT_CONFIG_VALUE_1: 'false',
  };
}

/** Executor real: sem shell, sem prompt de credencial, só https. */
export const executorDoSistema: ExecutorDeGit = async (argumentos, cwd, binario, entrada) => {
  let comLicenca = false;
  try {
    const credencial = argumentosDeCredencial(await lerCredenciaisDoSistema());
    const arquivoDaLicenca = argumentos.some((a) => a.startsWith('https://'))
      ? await lerArquivoDaLicenca(pastaDoEzProof()).catch(() => undefined)
      : undefined;
    const daLicenca = ambienteDaLicenca(argumentos, arquivoDaLicenca);
    comLicenca = Object.keys(daLicenca).length > 0;
    const processo = executar('git', [...TRAVAS, ...credencial, ...argumentos], {
      ...(cwd ? { cwd } : {}),
      maxBuffer: MAXIMO_DE_BYTES_DO_PACOTE + 1024 * 1024,
      timeout: 120_000,
      // Modo binário: `latin1` preserva cada byte como um caractere, e `Buffer.from(texto, 'latin1')` os devolve exatos.
      ...(binario ? { encoding: 'latin1' as const } : {}),
      env: { ...ambienteDoGit(process.env), ...daLicenca },
    });
    if (entrada !== undefined) {
      // git que sai cedo fecha o stdin (EPIPE); o erro real vem do próprio processo, abaixo.
      processo.child.stdin?.on('error', () => undefined);
      processo.child.stdin?.end(entrada);
    }
    const { stdout } = await processo;
    return stdout;
  } catch (erro: unknown) {
    const ausente = typeof erro === 'object' && erro !== null && 'code' in erro && erro.code === 'ENOENT';
    const stderr =
      typeof erro === 'object' && erro !== null && 'stderr' in erro ? String((erro as { stderr: unknown }).stderr) : '';
    const doEspelho = argumentos.some((a) => a.startsWith(`https://${HOST_DO_ESPELHO_OFICIAL}/`));
    throw new Error(
      ausente
        ? 'git não encontrado no PATH; instale o Git para resolver pacotes do GitHub.'
        : (mensagemDoEspelho(stderr, { comLicenca, doEspelho }) ?? mensagemDeFalhaDoGit(stderr)),
    );
  }
};

function exigirRepositorio(repositorio: string): void {
  if (!REPOSITORIO.test(repositorio)) {
    throw new Error(`origem "${escaparInvisiveis(repositorio)}" recusada: só https://<host>/<login>/<repo>.`);
  }
}

function exigirTag(tag: string): void {
  if (!TAG.test(tag) || tag.includes('..')) throw new Error(`tag "${escaparInvisiveis(tag)}" recusada.`);
}

/** Interpreta `git ls-remote --tags --refs`: nomes das tags. */
export function tagsDoLsRemote(saida: string): string[] {
  return saida
    .split('\n')
    .map((l) => l.split('\t')[1])
    .filter((r): r is string => r?.startsWith('refs/tags/') === true)
    .map((r) => r.slice('refs/tags/'.length));
}

/** SHA de uma tag a partir do `ls-remote`; tag anotada vale pelo commit (`^{}`). */
export function shaDaTag(saida: string, tag: string): string | undefined {
  let direto: string | undefined;
  for (const linha of saida.split('\n')) {
    const [sha, ref] = linha.split('\t');
    if (ref === `refs/tags/${tag}^{}` && sha) return sha;
    if (ref === `refs/tags/${tag}`) direto = sha;
  }
  return direto;
}

export interface EntradaDaArvore {
  readonly modo: string;
  readonly sha: string;
  readonly caminho: string;
  /** Tamanho do blob, quando a listagem veio de `ls-tree -l`. */
  readonly tamanho?: number;
}

/** Interpreta `git ls-tree -r -z`: recusa symlink (120000), submódulo (160000) e árvore grande demais. */
export function entradasDaArvore(saida: string): EntradaDaArvore[] {
  const entradas = saida
    .split('\0')
    .filter((l) => l !== '')
    .map((linha) => {
      const [meta = '', caminho = ''] = linha.split('\t');
      // Com `-l` o tamanho vem alinhado à direita (vários espaços); árvore e submódulo mostram "-".
      const [modo = '', , sha = '', tamanho] = meta.split(/ +/);
      const n = tamanho === undefined ? Number.NaN : Number(tamanho);
      return {
        modo,
        sha,
        caminho,
        ...(Number.isInteger(n) ? { tamanho: n } : {}),
      };
    });
  if (entradas.length > MAXIMO_DE_ARQUIVOS) {
    throw new Error(`o pacote tem mais de ${MAXIMO_DE_ARQUIVOS} arquivos; o harness recusa.`);
  }
  for (const e of entradas) {
    if (e.modo === '120000') throw new Error(`"${escaparInvisiveis(e.caminho)}" é link simbólico no pacote; recusado.`);
    if (e.modo === '160000') throw new Error(`"${escaparInvisiveis(e.caminho)}" é submódulo no pacote; recusado.`);
  }
  return entradas;
}

/**
 * Lê a saída de `git cat-file --batch` (em latin1, um caractere por byte): para cada objeto, `<sha> blob <tamanho>\n`,
 * os bytes e um `\n`. Recusa objeto ausente, que não é blob, ou saída fora do formato.
 */
export function blobsDoBatch(saida: string, esperados: readonly string[]): Map<string, Buffer> {
  const blobs = new Map<string, Buffer>();
  let pos = 0;
  for (const sha of esperados) {
    const fim = saida.indexOf('\n', pos);
    if (fim < 0) throw new Error('saída do git cat-file incompleta; o pacote é recusado.');
    const [lido, tipo, tamanho] = saida.slice(pos, fim).split(' ');
    const n = Number(tamanho);
    if (lido !== sha || tipo !== 'blob' || !Number.isInteger(n) || n < 0) {
      throw new Error(`o git não devolveu o blob ${sha.slice(0, 12)}; o pacote é recusado.`);
    }
    const inicio = fim + 1;
    if (saida.length < inicio + n + 1 || saida[inicio + n] !== '\n') {
      throw new Error('saída do git cat-file incompleta; o pacote é recusado.');
    }
    blobs.set(sha, Buffer.from(saida.slice(inicio, inicio + n), 'latin1'));
    pos = inicio + n + 1;
  }
  return blobs;
}

/** Cria a porta Git. `executor` só muda em teste. */
export function criarGit(executor: ExecutorDeGit = executorDoSistema): Git {
  /** Repositório vazio numa pasta temporária, com só o commit pedido buscado; a pasta some no fim, mesmo com erro. */
  async function comCommitBuscado<T>(
    repositorio: string,
    commit: string,
    profundidade: 1 | 2,
    corpo: (pasta: string) => Promise<T>,
  ): Promise<T> {
    exigirRepositorio(repositorio);
    if (!COMMIT.test(commit)) throw new Error('commit inválido: use o SHA completo de 40 caracteres.');
    const pasta = await mkdtemp(join(tmpdir(), 'ezproof-git-'));
    try {
      await executor(['init', '--quiet'], pasta);
      await executor(
        ['fetch', '--quiet', '--depth', String(profundidade), '--no-tags', '--', repositorio, commit],
        pasta,
      );
      return await corpo(pasta);
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  }

  return {
    async listarTags(repositorio) {
      exigirRepositorio(repositorio);
      return tagsDoLsRemote(await executor(['ls-remote', '--tags', '--refs', '--', repositorio]));
    },
    async resolverTag(repositorio, tag) {
      exigirRepositorio(repositorio);
      exigirTag(tag);
      const sha = shaDaTag(
        await executor(['ls-remote', '--', repositorio, `refs/tags/${tag}`, `refs/tags/${tag}^{}`]),
        tag,
      );
      if (!sha || !COMMIT.test(sha)) throw new Error(`a tag "${tag}" não existe em ${repositorio}.`);
      return sha;
    },
    paiDoCommit(repositorio, commit) {
      return comCommitBuscado(repositorio, commit, 2, async (pasta) => {
        const pais = (await executor(['rev-list', '--parents', '-n', '1', commit], pasta)).trim().split(/\s+/).slice(1);
        const [pai] = pais;
        if (pais.length !== 1 || pai === undefined || !COMMIT.test(pai)) {
          throw new Error('o commit da tag deve ter exatamente um pai (o commit que foi assinado).');
        }
        return pai;
      });
    },
    lerArquivos(repositorio, commit) {
      return comCommitBuscado(repositorio, commit, 1, async (pasta) => {
        // Tamanhos da própria listagem (`-l`): o limite é conferido antes de ler qualquer byte (M4).
        const arvore = entradasDaArvore(await executor(['ls-tree', '-r', '-l', '-z', commit], pasta));
        let total = 0;
        for (const e of arvore) {
          if (e.tamanho === undefined) throw new Error(`"${escaparInvisiveis(e.caminho)}" sem tamanho na árvore.`);
          if (e.tamanho > MAXIMO_DE_BYTES_POR_ARQUIVO) {
            throw new Error(`"${escaparInvisiveis(e.caminho)}" passa de ${MAXIMO_DE_BYTES_POR_ARQUIVO} bytes.`);
          }
          total += e.tamanho;
        }
        if (total > MAXIMO_DE_BYTES_DO_PACOTE) {
          throw new Error(`o pacote passa de ${MAXIMO_DE_BYTES_DO_PACOTE} bytes; o harness recusa.`);
        }
        const arquivos = new Map<string, string>();
        if (arvore.length === 0) return arquivos;
        // Um processo só para todos os blobs (M4), em bytes e decodificados de forma estrita (A3): arquivo que não é
        // UTF-8 válido é recusado, em vez de virar U+FFFD e produzir um hash que não é o dos bytes do repositório.
        const shas = arvore.map((e) => e.sha);
        const blobs = blobsDoBatch(await executor(['cat-file', '--batch'], pasta, true, `${shas.join('\n')}\n`), shas);
        for (const e of arvore) {
          const bytes = blobs.get(e.sha) ?? Buffer.alloc(0);
          if (bytes.length !== e.tamanho)
            throw new Error(`"${escaparInvisiveis(e.caminho)}" mudou de tamanho; recusado.`);
          try {
            arquivos.set(e.caminho, DECODIFICADOR.decode(bytes));
          } catch {
            throw new Error(`"${escaparInvisiveis(e.caminho)}" não é texto UTF-8 válido; o pacote é recusado.`);
          }
        }
        return arquivos;
      });
    },
    lerArquivosDe(repositorio, commit, caminhos, limiteDeBytes) {
      return comCommitBuscado(repositorio, commit, 1, async (pasta) => {
        const lidos = new Map<string, Uint8Array>();
        for (const caminho of caminhos) {
          if (!CAMINHO_PEDIDO.test(caminho)) throw new Error(`caminho "${escaparInvisiveis(caminho)}" recusado.`);
          const [entrada] = entradasDaArvore(await executor(['ls-tree', '-z', commit, '--', caminho], pasta));
          if (!entrada) continue;
          if (entrada.caminho !== caminho)
            throw new Error(`"${escaparInvisiveis(caminho)}" não confere com a árvore; recusado.`);
          if (entrada.modo !== '100644' && entrada.modo !== '100755') {
            throw new Error(`"${escaparInvisiveis(caminho)}" não é um arquivo comum; recusado.`);
          }
          const tamanho = Number((await executor(['cat-file', '-s', entrada.sha], pasta)).trim());
          if (!Number.isInteger(tamanho) || tamanho > limiteDeBytes) {
            throw new Error(`"${escaparInvisiveis(caminho)}" passa de ${limiteDeBytes} bytes.`);
          }
          lidos.set(caminho, Buffer.from(await executor(['cat-file', 'blob', entrada.sha], pasta, true), 'latin1'));
        }
        return lidos;
      });
    },
  };
}
