// Plataforma: implementa as portas de src/core/portas com Node (node:fs, git via processo).
// Única camada que faz I/O em nome do núcleo (ADR-0015).
export { criarArquivos } from './arquivos.js';
export { criarVerificadorSigstore } from './assinatura.js';
export { criarGit } from './git.js';
export { criarArquivosAlterados, criarLeitorDeGit } from './diff-local.js';
export { criarIndiceSqlite } from './indice-sqlite.js';
export { API_DO_GHES, criarLeitorDaBase, criarProvedorDoPr } from './servidor.js';
export { criarIdentidade, relogioDoSistema } from './sistema.js';
export { criarEnviadorOtlp } from './telemetria.js';
export type { ArquivoDaLicenca, ChamarServidorDeLicencas, RespostaDoServidorDeLicencas } from './licenca.js';
export {
  apagarArquivoDaLicenca,
  chamarServidorDeLicencas,
  enderecoDoServidor,
  gravarArquivoDaLicenca,
  identificadorDaMaquina,
  lerArquivoDaLicenca,
  pastaDoEzProof,
} from './licenca.js';
