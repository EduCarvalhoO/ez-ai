// Cola dos recursos de empresa (ADR-0054): decide quais comandos pertencem ao pacote privado `@ezproof/empresa`, obtém a
// extensão (injetada nos testes ou carregada por import dinâmico) e explica o que fazer quando ela não está lá. Nada
// aqui sabe o que o hub, o painel ou a chave externa fazem: isso vive no pacote.
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { lerSeExiste } from '../core/comandos/base.js';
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

/**
 * Comandos que podem gravar pacote no projeto: só neles vale conferir a lista aprovada do hub (ADR-0065). O `plan`
 * entra para avisar antes (não grava nada e nunca recusa por isso).
 */
function podeInstalarPacote(a: Argumentos): boolean {
  const [sub] = a.posicionais;
  switch (a.command) {
    case 'plan':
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
 * Liga ao contexto a conferência da lista de pacotes aprovados do hub (ADR-0065). Só vale quando o comando pode instalar
 * e o `.harness/audit-hub.json` do projeto (versionado e protegido por review) declara `"packageApproval": "required"`;
 * do contrário devolve o mesmo contexto e nem carrega o pacote de empresa (plano gratuito, empresa sem hub e empresa que
 * não ligou a exigência não mudam nada). Ligada a exigência, tudo falha fechado: pacote de empresa ausente, velho demais
 * ou quebrado também recusa a instalação.
 */
export async function comConferenciaDaEmpresa(
  ctx: Contexto,
  a: Argumentos,
  deps: DependenciasDeExtensao,
): Promise<Contexto> {
  if (!podeInstalarPacote(a)) return ctx;
  let exige: boolean;
  try {
    exige = await exigeAprovacaoDePacotes(ctx);
  } catch (erro: unknown) {
    // No `plan` a conferência é só aviso: arquivo do hub ilegível não pode impedir de ver o plano. Nos outros, recusa.
    if (a.command !== 'plan') throw erro;
    return ctx;
  }
  if (!exige) return ctx;
  const recusa = (motivo: string): readonly string[] => [
    `ezproof: esta empresa exige conferir os pacotes aprovados no hub, mas ${motivo}`,
    'Nada foi instalado. Instale ou atualize o pacote @ezproof/empresa junto do ezproof e rode de novo.',
  ];
  return {
    ...ctx,
    conferirPacotesDaEmpresa: async (pacotes) => {
      const carga = await obterExtensao(deps);
      if (!carga.ok) return recusa(`o pacote de empresa não está disponível: ${carga.mensagem}`);
      if (carga.extensao.conferirAprovacaoDePacotes === undefined)
        return recusa(`o @ezproof/empresa ${carga.extensao.versao} é antigo e não sabe conferir.`);
      return carga.extensao.conferirAprovacaoDePacotes(ctx, pacotes, deps);
    },
  };
}

/** `packageApproval: "required"` em `.harness/audit-hub.json`; arquivo ausente ou ilegível = não exige (quem valida o arquivo é o pacote). */
async function exigeAprovacaoDePacotes(ctx: Contexto): Promise<boolean> {
  const texto = await lerSeExiste(ctx.arquivos, CAMINHO_DO_DESTINO_DO_HUB);
  if (texto === undefined) return false;
  try {
    const d: unknown = JSON.parse(texto);
    return typeof d === 'object' && d !== null && (d as { packageApproval?: unknown }).packageApproval === 'required';
  } catch {
    return false;
  }
}
