// Plataforma: implementa as portas de src/core/portas com Node (node:fs, git via processo).
// Única camada que faz I/O em nome do núcleo (ADR-0015).
export { criarArquivos } from './arquivos.js';
export { criarVerificadorSigstore } from './assinatura.js';
export { criarGit } from './git.js';
export { criarIndiceSqlite } from './indice-sqlite.js';
export { API_DO_GHES, criarLeitorDaBase, criarProvedorDoPr } from './servidor.js';
export { criarIdentidade, relogioDoSistema } from './sistema.js';
export { criarEnviadorOtlp } from './telemetria.js';
export { criarHubNoServidor, criarHubS3 } from './hub-remoto.js';
export { apagarToken, guardarToken, lerToken, loginPorDispositivo, pastaDosTokens } from './oidc.js';
export type { ArquivoDaLicenca, ChamarServidorDeLicencas, RespostaDoServidorDeLicencas } from './licenca.js';
export {
  apagarArquivoDaLicenca,
  chamarServidorDeLicencas,
  enderecoDoServidor,
  gravarArquivoDaLicenca,
  identificadorDaMaquina,
  lerArquivoDaLicenca,
  pastaDoEzAi,
} from './licenca.js';
export { criarPaginaDeChave } from './pagina-de-chave.js';
export { iniciarServidorDoHub } from './servidor-do-hub.js';
export {
  ambienteDoHub,
  type ExecutorDoHub,
  executorDoHub,
  limparPacotesIncompletos,
  publicarNoHub,
  type Publicacao,
} from './git-do-hub.js';
export { cloneDentroDoProjeto, cloneForaDoProjeto } from './git-do-hub.js';
