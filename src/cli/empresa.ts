// Cola dos recursos de empresa (ADR-0054): decide quais comandos pertencem ao pacote privado `@ezproof/empresa`, obtém a
// extensão (injetada nos testes ou carregada por import dinâmico) e explica o que fazer quando ela não está lá. Nada
// aqui sabe o que o hub, o painel ou a chave externa fazem: isso vive no pacote.
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import type { Contexto } from '../core/index.js';
import type { Argumentos } from './args.js';
import {
  carregarExtensaoDeEmpresa,
  COMO_OBTER,
  type DependenciasDaEmpresa,
  type ExtensaoDeEmpresa,
  type ResultadoDaCarga,
} from './extensao-de-empresa.js';

export interface DependenciasDeExtensao extends DependenciasDaEmpresa {
  /** Extensão pronta (teste). `null` = pacote ausente. Sem o campo: carrega `@ezproof/empresa` de verdade. */
  readonly extensao?: ExtensaoDeEmpresa | null;
  /** `import()` falso (teste do carregador). */
  readonly importarExtensao?: (nome: string) => Promise<unknown>;
}

/** Destino do hub de auditoria (`.harness/audit-hub.json`): a existência dele diz que a empresa configurou o envio. */
export const CAMINHO_DO_DESTINO_DO_HUB = '.harness/audit-hub.json';

let carregadaDeVerdade: ExtensaoDeEmpresa | undefined;

/** Entrega a extensão ou o motivo de não haver. Só o carregamento real é lembrado (e só quando deu certo). */
export async function obterExtensao(deps: DependenciasDeExtensao): Promise<ResultadoDaCarga> {
  if (deps.extensao === null) {
    return {
      ok: false,
      motivo: 'ausente',
      mensagem: `o pacote @ezproof/empresa não está instalado junto do ezproof (instale os dois do mesmo jeito). ${COMO_OBTER}`,
    };
  }
  if (deps.extensao !== undefined) return { ok: true, extensao: deps.extensao };
  if (deps.importarExtensao === undefined && carregadaDeVerdade !== undefined) {
    return { ok: true, extensao: carregadaDeVerdade };
  }
  const r = await carregarExtensaoDeEmpresa(deps.importarExtensao);
  if (r.ok && deps.importarExtensao === undefined) carregadaDeVerdade = r.extensao;
  return r;
}

/** Subcomandos de `audit` que são do pacote. `audit repair` e o uso ficam no núcleo. */
const SUBCOMANDOS_DE_AUDITORIA_DA_EMPRESA = ['ship', 'archive', 'sync', 'approvals'];

/**
 * O comando é do pacote de empresa? Função pura. `audit approvals`, `hub status|verify|evidence`, `login status|logout`
 * e `approver list` são de leitura (sem licença, ADR-0053), mas o código que lê vive no pacote.
 */
export function ehComandoDeEmpresa(a: Argumentos): boolean {
  const [sub] = a.posicionais;
  switch (a.command) {
    case 'hub':
    case 'login':
    case 'approver':
      return true;
    case 'package':
      // Enviar o pacote para a fila de aprovação do hub (ADR-0065): a rede do hub vive no pacote de empresa.
      return sub === 'submit';
    case 'audit':
      return sub !== undefined && SUBCOMANDOS_DE_AUDITORIA_DA_EMPRESA.includes(sub);
    default:
      return false;
  }
}

/** `audit sync` nunca falha: sem pacote (ou sem licença) só avisa, para o hook de sessão não travar nada. */
export const naoFalhaSemOPacote = (a: Argumentos): boolean => a.command === 'audit' && a.posicionais[0] === 'sync';

/** Arquivo de estado da atualização automática (por projeto), fora do projeto. */
export function arquivoDoEstadoDeAtualizacao(raiz: string, pasta: string): string {
  const id = createHash('sha256').update(resolve(raiz)).digest('hex').slice(0, 16);
  return join(pasta, 'update', `${id}.json`);
}

/**
 * O pacote só é carregado para quem precisa dele (ADR-0054 D2): comando de empresa, `--with-key`, evidência da empresa ou
 * projeto com o envio ao hub configurado. Devolve `undefined` quando o projeto não usa nada disso.
 */
export async function extensaoSeConfigurada(
  ctx: { readonly arquivos: { existe(c: string): Promise<boolean> } },
  deps: DependenciasDeExtensao,
): Promise<{ readonly carga: ResultadoDaCarga; readonly aviso?: string } | undefined> {
  if (!(await ctx.arquivos.existe(CAMINHO_DO_DESTINO_DO_HUB))) return undefined;
  const carga = await obterExtensao(deps);
  return carga.ok ? { carga } : { carga, aviso: `aviso: o envio automático ao hub está parado: ${carga.mensagem}` };
}

/** Comandos que podem gravar pacote no projeto: só neles vale conferir a lista aprovada do hub (ADR-0065). */
function podeInstalarPacote(a: Argumentos): boolean {
  const [sub] = a.posicionais;
  switch (a.command) {
    case 'apply':
    case 'update':
    case 'install':
    case 'setup':
    case 'rollback':
      return true;
    case 'hook':
      // `guard` roda a cada ferramenta da IA: nunca carrega o pacote de empresa.
      return sub === 'ensure' || sub === 'session-start';
    default:
      return false;
  }
}

/**
 * Liga ao contexto a conferência da lista de pacotes aprovados do hub (ADR-0065). Só quando o comando pode instalar,
 * o projeto tem `.harness/audit-hub.json` e o pacote de empresa está instalado e sabe conferir; do contrário devolve o
 * mesmo contexto (plano gratuito e empresa sem hub não mudam nada). Pacote de empresa ausente só avisa: esta máquina
 * não consegue consultar o hub, e quem garante a regra no fim é o job de servidor e a revisão do PR.
 */
export async function comConferenciaDaEmpresa(
  ctx: Contexto,
  a: Argumentos,
  deps: DependenciasDeExtensao,
  avisar: (linha: string) => void,
): Promise<Contexto> {
  if (!podeInstalarPacote(a)) return ctx;
  const cfg = await extensaoSeConfigurada(ctx, deps);
  if (cfg === undefined) return ctx;
  if (!cfg.carga.ok) {
    if (a.command !== 'hook')
      avisar(`aviso: não consegui conferir os pacotes aprovados da empresa: ${cfg.carga.mensagem}`);
    return ctx;
  }
  const extensao = cfg.carga.extensao;
  if (extensao.conferirAprovacaoDePacotes === undefined) return ctx;
  return {
    ...ctx,
    conferirPacotesDaEmpresa: (pacotes) =>
      extensao.conferirAprovacaoDePacotes?.(ctx, pacotes, deps) ?? Promise.resolve([]),
  };
}
