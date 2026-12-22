import type { Consumo } from '../auditoria/evento.js';
import type { Chunk } from '../conhecimento/chunks.js';
import type { CheckRun, DadosDoPr } from '../servidor/conferir.js';

// Portas do núcleo (ADR-0015): interfaces que o núcleo pede para falar com o mundo.
// Só tipos; as implementações com Node ficam em src/plataforma, e os testes usam versões em memória.

/** Sistema de arquivos preso a uma raiz validada; caminhos são relativos a ela. Única via de escrita do núcleo. */
export interface OpcoesDeListagem {
  /**
   * Só para leitura (B2): com ele, link simbólico e arquivo especial são pulados e informados aqui, em vez de recusar a
   * árvore inteira. Sem ele, `listar` recusa (é o padrão para tudo que depois grava).
   */
  readonly aoPular?: (caminho: string) => void;
}

export interface SistemaDeArquivos {
  /** Raiz absoluta, já validada, sob a qual todo caminho é resolvido. */
  readonly raiz: string;
  /** Lê um arquivo de texto UTF-8. */
  read(caminho: string): Promise<string>;
  /**
   * Grava um arquivo de texto UTF-8, criando as pastas que faltarem. A gravação é atômica: quem lê vê o conteúdo
   * antigo inteiro ou o novo inteiro, nunca um arquivo pela metade (ADR-0041).
   */
  gravar(caminho: string, conteudo: string): Promise<void>;
  /**
   * Acrescenta texto UTF-8 ao fim do arquivo (O_APPEND), criando-o se faltar, e força para o disco. Não lê nem
   * regrava o que já existe: é a gravação do log de auditoria (M2, ADR-0048). Recusa link e arquivo que não é comum.
   */
  acrescentar(caminho: string, conteudo: string): Promise<void>;
  /**
   * Cria o arquivo só se ele ainda não existe; devolve `false` (sem alterar nada) se já existia. É a base da trava
   * do log de auditoria: dois processos nunca criam o mesmo arquivo ao mesmo tempo (ADR-0041).
   */
  criarExclusivo(caminho: string, conteudo: string): Promise<boolean>;
  /**
   * Copia um arquivo fielmente, byte a byte, sem decodificar e sem o limite de leitura de texto; devolve o tamanho e
   * o sha256 (hex) do que foi copiado. Serve ao reparo da auditoria, que precisa selar até um arquivo ilegível
   * (ADR-0042). Sobrescreve o destino de forma atômica.
   */
  copiar(de: string, para: string): Promise<{ readonly bytes: number; readonly sha256: string }>;
  /**
   * Troca a pasta `destino` pela pasta `preparada` (escrita antes, ao lado) de uma vez só: quem olha vê a pasta
   * antiga inteira ou a nova inteira. Se `destino` não existe, só renomeia. Em falha, `destino` volta ao que era
   * (ADR-0042).
   */
  trocarPasta(preparada: string, destino: string): Promise<void>;
  /** Apaga uma pasta e tudo que há nela (nunca segue link). Caminho inexistente não é erro. */
  removerPasta(caminho: string): Promise<void>;
  /** Lista os arquivos sob uma pasta, com caminhos relativos à raiz. */
  listar(pasta: string, opcoes?: OpcoesDeListagem): Promise<readonly string[]>;
  /** Diz se o caminho existe. */
  existe(caminho: string): Promise<boolean>;
  /** Apaga um arquivo comum (nunca pasta nem link). Caminho inexistente não é erro. */
  remover(caminho: string): Promise<void>;
  /**
   * Só nas portas que servem configuração em YAML (ADR-0058): passa o arquivo de configuração antigo (JSON) para o YAML
   * novo e apaga o antigo. Devolve o que aconteceu: `migrado`, `ausente` (não havia o antigo) ou `conflito` (o YAML já
   * tem a seção com outro conteúdo; nada é apagado).
   */
  migrarParaYaml?(caminho: string, dryRun: boolean): Promise<'migrado' | 'ausente' | 'conflito'>;
}

/** Acesso de leitura a repositórios Git de pacotes (ADR-0005). */
export interface Git {
  /** Lista as tags do repositório. */
  listarTags(repositorio: string): Promise<readonly string[]>;
  /** Resolve uma tag ou ref de um repositório para o SHA do commit. */
  resolverTag(repositorio: string, tag: string): Promise<string>;
  /**
   * Pai único de um commit (lança se não tiver exatamente um). O workflow que assina o catálogo roda no commit da tag e
   * depois grava o bundle num commit filho, para onde a tag se move: o commit assinado é o pai do commit da tag.
   */
  paiDoCommit(repositorio: string, commit: string): Promise<string>;
  /** Lê os arquivos de um commit, indexados por caminho relativo. */
  lerArquivos(repositorio: string, commit: string): Promise<ReadonlyMap<string, string>>;
  /**
   * Lê só os arquivos pedidos de um commit, em bytes brutos (sem decodificar). Arquivo ausente fica de fora do mapa;
   * link simbólico, submódulo e arquivo maior que `limiteDeBytes` são recusados (lança). Serve ao catálogo, que não
   * precisa da árvore inteira e assina os bytes exatos (ADR-0039).
   */
  lerArquivosDe(
    repositorio: string,
    commit: string,
    caminhos: readonly string[],
    limiteDeBytes: number,
  ): Promise<ReadonlyMap<string, Uint8Array>>;
}

/** Fonte de data e hora, para evidências e eventos reproduzíveis em teste. */
export interface Relogio {
  /** Instante atual. */
  agora(): Date;
}

/** Quem executa a operação (identidade Git na v1, ADR-0003). */
export interface Identidade {
  /** Ator atual, como nome ou e-mail configurado no Git. */
  atorAtual(): Promise<string>;
}

/** Evento de auditoria ou telemetria emitido pelo núcleo. */
export interface Evento {
  /** Tipo do evento, como `pacote.aplicado`. */
  readonly type: string;
  /** Instante do evento, vindo do Relogio. */
  readonly at: Date;
  /** Dados do evento. */
  readonly data: Readonly<Record<string, unknown>>;
}

/** Destino dos eventos: arquivo local sempre; exportadores opcionais na F5 (ADR-0004). */
export interface DestinoDeEventos {
  /** Entrega um evento ao destino. */
  emitir(evento: Evento): Promise<void>;
}

/** Janela de tempo e agente para ler o consumo de tokens (F3). */
export interface JanelaDeConsumo {
  readonly start: Date;
  readonly end: Date;
  /** Identificador do agente (`^[a-z0-9._/-]{1,64}$`); sem ele, todos os agentes da janela. */
  readonly agent?: string;
}

/**
 * Lê o consumo de tokens que o próprio ambiente já mede (OpenTelemetry), por agente. Cada adapter da F3 implementa;
 * devolve só o tipo fechado `Consumo` (números e identificadores) e descarta o resto do payload. O núcleo valida
 * e grava. Consumo é métrica, nunca evidência (spec de auditoria e evidências).
 */
export interface LeitorDeConsumo {
  read(janela: JanelaDeConsumo): Promise<readonly Consumo[]>;
}

/** Um lote de spans OTLP/HTTP em JSON para enviar ao destino de telemetria escolhido pelo projeto (ADR-0029). */
export interface PedidoDeTelemetria {
  /** URL do coletor, já validada (https, ou http só em loopback). */
  readonly endpoint: string;
  /** Nome da variável de ambiente com o valor do cabeçalho `Authorization`; o núcleo nunca vê o valor. */
  readonly tokenVariable?: string;
  readonly corpo: string;
}

/** Única porta de rede do núcleo. Só o comando `export` a usa, e só com `telemetria` ligada na configuração. */
export interface EnviadorDeTelemetria {
  enviar(pedido: PedidoDeTelemetria): Promise<{ readonly status: number }>;
}

/** Leitura de arquivos da branch base do PR, não da cópia de trabalho (ADR-0028). `undefined` = o arquivo não existe lá. */
export interface LeitorDaBase {
  read(caminho: string): Promise<string | undefined>;
}

/** Fatos do PR e do CI vindos do provedor Git (GitHub). Só leitura; usado só pelo job de servidor (ADR-0028). */
export interface ProvedorDoPr {
  /** `undefined` = o commit não pertence a nenhum PR (push direto). */
  data(times?: readonly string[]): Promise<DadosDoPr | undefined>;
  checkRuns(sha: string): Promise<readonly CheckRun[]>;
}

/** Um trecho devolvido pelo índice de busca (C1). `pontuacao` maior = mais relevante. */
export interface TrechoDoIndice {
  readonly source: string;
  readonly file: string;
  readonly linhaInicio: number;
  readonly linhaFim: number;
  readonly pontuacao: number;
  readonly texto: string;
}

/**
 * Índice de texto da camada C1 (ADR-0021/0032), local e sem rede. A implementação com `node:sqlite` fica em
 * src/plataforma; sem ela (Node antigo) a CLI segue só com o mapa C0. A consulta já chega no formato seguro de
 * `consultaParaIndice`.
 */
export interface IndiceDeBusca {
  /** Troca todo o conteúdo do índice pelos chunks dados. */
  reconstruir(chunks: readonly Chunk[]): Promise<void>;
  /** Mais relevantes primeiro; índice nunca construído devolve lista vazia. */
  buscar(consulta: string, limite: number): Promise<readonly TrechoDoIndice[]>;
}
