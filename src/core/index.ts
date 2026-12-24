// Núcleo do ezproof: lógica pura, sem dependência dos adapters (ADR-0010).

export type { ModeloDeConfiguracao } from './adaptadores/configuracao.js';
export { mesclarFragmentos } from './adaptadores/configuracao.js';
export type {
  Adapter,
  ArquivoProjetado,
  AvisoDeProjecao,
  CapacidadeDoAdapter,
  CapacidadesDoAdapter,
  EntradaDeProjecao,
  FragmentoDeConfig,
  Projecao,
  Suporte,
} from './adaptadores/contrato.js';
export type { Frontmatter, ModeloDeAmbiente } from './adaptadores/projecao.js';
export {
  chavesDoFrontmatter,
  chavesProibidas,
  criarAdapter,
  nomeProjetado,
  projetarComModelo,
} from './adaptadores/projecao.js';
export type {
  IdentidadeAssinante,
  PedidoDeVerificacao,
  ResultadoDaAssinatura,
  VerificadorDeAssinatura,
} from './assinatura/assinatura.js';
export {
  ARQUIVO_DA_ASSINATURA,
  conferirAssinatura,
  identidadeDoRepositorio,
} from './assinatura/assinatura.js';
export type { EntradaDeAprovacao, EntradaParaAprovacao } from './auditoria/aprovacoes.js';
export { idDeItem, itensDeAprovacaoPropria, pendentesDeAprovacao, problemaNoId } from './auditoria/aprovacoes.js';
export type { CabecaDaCorrente, ResultadoDaCadeia } from './auditoria/cadeia.js';
export { encadear, hashDoEvento, verificarCadeia } from './auditoria/cadeia.js';
export { hashCanonico } from './auditoria/canonico.js';
export type { Consumo, EventoDeAuditoria, EventoSemCorrente, TipoDeEvento } from './auditoria/evento.js';
export { validarEvento } from './auditoria/evento.js';
export type { ResumoDeEvidencias, VerificacaoResumida } from './auditoria/evidencias.js';
export { resumirEvidencias } from './auditoria/evidencias.js';
export type { ContextoDeAuditoria, PedidoDeEvento } from './auditoria/registro.js';
export type { AncoraDoLog } from './auditoria/ancora.js';
export { validarAncora } from './auditoria/ancora.js';
export {
  BYTES_POR_ARQUIVO_DO_LOG,
  CAMINHO_DA_ANCORA,
  lerAuditoria,
  PASTA_DA_AUDITORIA,
  registrarEvento,
} from './auditoria/registro.js';
export type {
  AvaliacaoDaLicenca,
  ChavePublicaDaLicenca,
  ContextoDaAvaliacao,
  DadosDaLicenca,
  DecisaoDoPortao,
  EstadoDaLicenca,
  Recurso,
  ResultadoDaLeitura,
} from './licenca/licenca.js';
export {
  assinarLicenca,
  avaliarLicenca,
  CHAVES_PUBLICAS_DA_LICENCA,
  chavePublicaDe,
  decidirPortao,
  impressaoDaMaquina,
  lerLicenca,
  RECURSOS,
} from './licenca/licenca.js';
export { LIMITES_DA_AUDITORIA, SCHEMA_DO_EVENTO } from './auditoria/schema.js';
export { pareceSegredo, redigirSegredos } from './auditoria/segredos.js';
export { hashDoPacote } from './comandos/assinatura.js';
export { repararLog } from './comandos/auditoria.js';
export type { Contexto, PacoteParaConferir, ResultadoDoComando } from './comandos/base.js';
export { relatarBenchmark } from './comandos/benchmark.js';
export type { OpcoesDeSearch } from './comandos/catalogo.js';
export { procurarPacotes } from './comandos/catalogo.js';
export {
  avaliarBase,
  buscarNaBase,
  catalogarMemoria,
  gerarPerguntasModelo,
  indexarBase,
  comMapaEmCache,
  mapaDaBase,
} from './comandos/conhecimento.js';
export { decidirProposta, proporAprendizado } from './comandos/aprendizado.js';
export { curarTraces } from './comandos/curadoria.js';
export { relatarCusto } from './comandos/custo.js';
export type { OpcoesDeAdd, OpcoesDeInstalacao, OpcoesDeRemove } from './comandos/escrita.js';
export {
  adicionar,
  aplicar,
  atualizar,
  PASTA_DOS_PACOTES,
  PASTA_LOCAL,
  pastaDoPacote,
  pastaLocalDoPacote,
  remover,
  restaurar,
  serializarConfiguracao,
  serializarLockfile,
} from './comandos/escrita.js';
export type { OpcoesDeImport } from './comandos/importar.js';
export { importar } from './comandos/importar.js';
export { init } from './comandos/init.js';
export {
  conferirPacotes,
  garantirPacotes,
  migrar,
  voltarVersao,
} from './comandos/pacotes-fora-do-git.js';
export { desinstalar } from './comandos/desinstalar.js';
export { manterArranque, manterGitignore } from './comandos/arranque-do-projeto.js';
export { executarGuarda, LIMITE_DA_ENTRADA_DA_GUARDA } from './comandos/guarda.js';
export type { AmbienteDaGuarda } from './policy/guarda-por-ambiente.js';
export { AMBIENTES_DA_GUARDA, ambienteDaGuarda } from './policy/guarda-por-ambiente.js';
export {
  ARQUIVOS_PROTEGIDOS,
  decidirFerramentaNativa,
  FERRAMENTAS_DA_GUARDA,
  permissoesParaNegar,
} from './policy/guarda-de-ferramentas.js';
export { notasDeVersao } from './comandos/notas-de-versao.js';
export {
  atualizarOficiais,
  CATALOGO_OFICIAL,
  configurarProjeto,
  INTERVALO_DOS_OFICIAIS,
  nomesOficiais,
  type OpcoesDoSetup,
  PACOTE_PRINCIPAL,
  PACOTES_DE_NORMA,
} from './comandos/setup.js';
export { consumoDasSessoes, PASTA_DO_CONSUMO_DAS_SESSOES } from './comandos/custo.js';
export { diagnosticar, listar, planejar, validar } from './comandos/leitura.js';
export { conferirFichaDoProjeto, gerarFicha } from './comandos/perfil.js';
export { responderMcp, servirMcp } from './comandos/mcp.js';
export type { OpcoesDeQualidade } from './comandos/qualidade.js';
export { avaliarComponentes } from './comandos/qualidade.js';
export type { OpcoesDeScan } from './comandos/scan.js';
export { escanear } from './comandos/scan.js';
export type { OpcoesDoServidor } from './comandos/servidor.js';
export { validarNoServidor } from './comandos/servidor.js';
export type { OpcoesDeExportacao } from './comandos/telemetria.js';
export { exportarTelemetria } from './comandos/telemetria.js';
export { analisarItem, clarificarSpec, rastrearSpec, verificarPrincipios } from './comandos/spec.js';
export { fichaAutomaticaAtiva, gravarFicha, type OpcoesDaFicha } from './comandos/ficha.js';
export type { CommitDaPrincipal, DadosDaFicha, LeitorDeGit, MudancaDoGit } from './auditoria/ficha.js';
export { analisarCoerencia } from './workflow/analise.js';
export type { AchadoDeAnalise, LaudoDaAnalise } from './workflow/analise.js';
export { perguntasDeDominio } from './workflow/dominio.js';
export { lerPrincipios, principiosCitados } from './workflow/principios.js';
export type { OpcoesDeEtapa } from './comandos/workflow.js';
export {
  gravarEstado,
  motivoDeSoPessoa,
  normalizarResultado,
  registrarEtapa,
  registrarEtapaPelaCli,
  type PerguntarNoTerminal,
  retomarWorkflow,
  aguardandoVoce,
  statusDoWorkflow,
  sugerirModoDoWorkflow,
  verificarDocumento,
} from './comandos/workflow.js';
export type { FatosDeConfianca, NivelDeConfianca } from './configuracao/confianca.js';
export { atendeConfiancaMinima, NIVEIS_DE_CONFIANCA, nivelDeConfianca } from './configuracao/confianca.js';
export type {
  Configuracao,
  LimiteAjustavel,
  Limites,
  PacoteDaConfiguracao,
} from './configuracao/configuracao.js';
export { limitesEfetivos, origemPermitida, validarConfiguracao } from './configuracao/configuracao.js';
export type { Origem } from './configuracao/origem.js';
export { ORIGENS_OFICIAIS } from './configuracao/origem.js';
export { SCHEMA_DA_CONFIGURACAO } from './configuracao/schema.js';
export type { MetricasDaBase, PerguntaDeReferencia, ResultadoDaBusca } from './conhecimento/metricas.js';
export { calcularMetricasDaBase } from './conhecimento/metricas.js';
export type { ErroDeContrato, Resultado } from './contratos/resultado.js';
export type { ArquivoDoPacote } from './lockfile/hash.js';
export { hashDoConteudo } from './lockfile/hash.js';
export type { DiferencaDeConfiguracao, EstadoDoPacote, ResultadoDeIntegridade } from './lockfile/integridade.js';
export {
  arquivosParaHash,
  conferirManifesto,
  diferencaDeConfiguracao,
  verificarIntegridade,
} from './lockfile/integridade.js';
export type { Lockfile, PacoteTravado } from './lockfile/lockfile.js';
export { validarLockfile } from './lockfile/lockfile.js';
export { SCHEMA_DO_LOCKFILE } from './lockfile/schema.js';
export type {
  Ambiente,
  ArquivoDeAmbiente,
  Comando,
  Componente,
  EventoDeHook,
  Manifesto,
  Permissoes,
  TipoDeComponente,
} from './manifesto/manifesto.js';
export { validarManifesto } from './manifesto/manifesto.js';
export type { Aumento, ComComponentes, MarcaDeEscrita, MarcaDeLeitura } from './manifesto/permissoes.js';
export { diferencaDePermissoes, marcarEscrita, marcarLeitura, permissoesDoPacote } from './manifesto/permissoes.js';
export { LIMITES, LIMITES_AJUSTAVEIS, SCHEMA_DO_MANIFESTO } from './manifesto/schema.js';
export type { Papeis, Papel } from './papeis/papeis.js';
export { aprovadoresDosPapeis, CAMINHO_DOS_PAPEIS, papelDe, validarPapeis } from './papeis/papeis.js';
export { diffDeLinhas, diffDoPacote } from './plano/diff.js';
export type { Afrouxamento } from './policy/afrouxamentos.js';
export { afrouxamentosDePolicy, conferirPacoteDaOrganizacao } from './policy/afrouxamentos.js';
export type {
  Capacidades,
  CelulaDeCapacidade,
  DecisaoDoPacote,
  FonteDePolicy,
  FontesDePolicy,
  Garantia,
  GarantiaEmExecucao,
  ItemDecidido,
  OpcoesDeAvaliacao,
  RegraAplicada,
  SistemaOperacional,
} from './policy/avaliar.js';
export { avaliarPacote, garantiaEmExecucao } from './policy/avaliar.js';
export type { ItemDeclarado } from './policy/casamento.js';
export { itensDoComponente, programasEfetivos } from './policy/casamento.js';
export { carregarPolicyDoCodigo, POLICY_DO_NUCLEO, REGRAS_DO_NUCLEO } from './policy/nucleo.js';
export type { CategoriaDePolicy, Efeito, Marca, NivelDePolicy, Policy, Regra } from './policy/policy.js';
export { NIVEIS, validarPolicy } from './policy/policy.js';
export { LIMITES_DA_POLICY, SCHEMA_DA_POLICY } from './policy/schema.js';
export type {
  EnviadorDeTelemetria,
  Evento,
  Git,
  Identidade,
  JanelaDeConsumo,
  LeitorDaBase,
  LeitorDeConsumo,
  PedidoDeTelemetria,
  ProvedorDoPr,
  Relogio,
  SistemaDeArquivos,
} from './portas/index.js';
export { intervaloDe, lerVersao, resolverVersao } from './resolucao/semver.js';
export { escaparInvisiveis, exigirCaminhoDoProjeto, problemaNoCaminhoDoProjeto } from './seguranca/caminhos.js';
export type {
  CheckRun,
  DadosDoPr,
  EntradaDoServidor,
  ProtecaoDaBase,
  ResultadoDoServidor,
  ReviewDoPr,
} from './servidor/conferir.js';
export { aprovadoresValidos, conferirNoServidor, minimoDeAprovadores } from './servidor/conferir.js';
export type { ConsumoDoAgente } from './telemetria/consumo.js';
export { formatarUsd, resumirConsumoPorAgente } from './telemetria/consumo.js';
export { problemaNoEndpoint } from './telemetria/endpoint.js';
export type { PayloadOtlp, SpanOtlp } from './telemetria/otlp.js';
export { eventoParaSpan, montarPayloadOtlp } from './telemetria/otlp.js';
export type { Pontuacao, TarefaDeReferencia } from './workflow/benchmark.js';
export { pontuarExecucao, relatorioComparativo, validarTarefas } from './workflow/benchmark.js';
export type { ProblemaDeDocumento, TipoDeDocumento } from './workflow/completude.js';
export { tipoPeloCaminho, verificarCompletude } from './workflow/completude.js';
export { CAMINHO_DO_WORKFLOW, validarConfiguracaoDoWorkflow } from './workflow/configuracao.js';
export type {
  ConfiguracaoDoWorkflow,
  EstadoDoWorkflow,
  Etapa,
  Transicao,
} from './workflow/motor.js';
export { aplicarEvento, avancar, estadoDoItem, estadoInicial, WORKFLOW_PADRAO } from './workflow/motor.js';
export type {
  JanelaDeControle,
  OrcamentoDoWorkflow,
  ProtecaoContraLaco,
  SaidaExigida,
} from './workflow/protecao.js';
export { causaDeParada, PROTECAO_PADRAO, repeticaoNaTrilha } from './workflow/protecao.js';
export {
  aplicarModo,
  DEFINICAO_DOS_MODOS,
  ehModo,
  MODO_PADRAO,
  type ModoDeWorkflow,
  sugerirModo,
} from './workflow/modos.js';
export {
  CAMINHO_DA_POLICY_DE_MCP,
  decidirChamadaDeMcp,
  explicarDecisaoDeMcp,
  globCasa,
  normalizarValor,
  validarPolicyDeMcp,
} from './policy/mcp-parametros.js';
export type { OpcoesDeEvidencia } from './comandos/evidencia.js';
export { gerarEvidencia, verificarEvidencia } from './comandos/evidencia.js';
export { assinarComChave, TIPOS_DE_CHAVE } from './assinatura/chave.js';
export { matrizPublica } from './comandos/matriz.js';
export type { EnvioDePacote, OpcoesDoEnvio, ResultadoDoEnvio } from './comandos/pacote-envio.js';
export { montarEnvioDePacote } from './comandos/pacote-envio.js';
export {
  adicionarAoPacote,
  assinarPacote,
  conferirPacote,
  mostrarGuia,
  novoPacote,
  VARIAVEL_DA_CHAVE,
} from './comandos/pacote.js';
export {
  conectarBoard,
  perguntasDoBoard,
  salvarPadraoDoBoard,
  statusDoBoard,
  USO_DO_BOARD,
} from './comandos/board.js';
export type { ContextoDe, OpcoesDeInclusao } from './comandos/workspace.js';
export {
  contextoDoWorkspace,
  evidenciaDoWorkspace,
  incluirNoWorkspace,
  iniciarWorkspace,
  listarWorkspace,
  statusDoWorkspace,
  validarWorkspaceInteiro,
} from './comandos/workspace.js';
export { lerLockfileApm } from './apm/lockfile-apm.js';
export { gerarMatrizPublica } from './matriz/matriz.js';

export { explicar } from './comandos/explicar.js';
export {
  type CorrenteDeEventos,
  type FichaDeCorrente,
  type FichaNoRelatorio,
  juntarCorrentes,
  montarMudancas,
  type SecaoDeMudancas,
  type SecaoDeMudancasDeCorrentes,
} from './evidencia/mudancas.js';
export { RefInexistente } from './auditoria/ficha.js';
