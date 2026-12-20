// Gera o par de chaves Ed25519 das licenças do ez-ai (ADR-0053; runbook em docs/guias/runbook-servidor-de-licencas.md).
// A privada fica só no servidor de licenças (arquivo com acesso do dono); a pública vai embutida na CLI.
// Uso: node scripts/gerar-chave-de-licenca.mjs <arquivo-da-chave-privada> [kid] [--aplicar]
//   --aplicar  grava a chave pública em src/core/licenca/licenca.ts (só se a lista ainda estiver vazia)
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const aplicar = args.includes('--aplicar');
const [destino, kid = 'k1'] = args.filter((a) => a !== '--aplicar');
if (!destino || destino === '--help') {
  console.error('uso: node scripts/gerar-chave-de-licenca.mjs <arquivo-da-chave-privada> [kid] [--aplicar]');
  process.exit(destino === '--help' ? 0 : 2);
}
const caminho = resolve(destino);
const alvo = resolve('src/core/licenca/licenca.ts');
const VAZIA = 'export const CHAVES_PUBLICAS_DA_LICENCA: readonly ChavePublicaDaLicenca[] = [];';
if (aplicar && !readFileSync(alvo, 'utf8').includes(VAZIA)) {
  console.error('a lista de chaves públicas em licenca.ts não está vazia: edite à mão para fazer rotação (kid novo).');
  process.exit(1);
}
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const pem = publicKey.export({ type: 'spki', format: 'pem' }).toString().trim();
const bloco = `{\n    kid: '${kid}',\n    pem: \`${pem}\`,\n  }`;
try {
  // 'wx': cria só se não existir (nunca sobrescreve uma chave), numa operação só.
  writeFileSync(caminho, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
} catch (e) {
  if (/** @type {NodeJS.ErrnoException} */ (e).code !== 'EEXIST') throw e;
  console.error(`${caminho} já existe: não vou sobrescrever uma chave (troque o nome ou apague de propósito).`);
  process.exit(1);
}
console.log(`chave privada gravada em ${caminho} (guarde uma cópia segura; quem a tiver emite licenças).`);
if (aplicar) {
  const texto = readFileSync(alvo, 'utf8');
  writeFileSync(
    alvo,
    texto.replace(
      VAZIA,
      () => `export const CHAVES_PUBLICAS_DA_LICENCA: readonly ChavePublicaDaLicenca[] = [\n  ${bloco},\n];`,
    ),
  );
  console.log('chave pública gravada em src/core/licenca/licenca.ts. Rode "npm run format" e faça o commit.');
} else {
  console.log(`\nCole em src/core/licenca/licenca.ts, na lista CHAVES_PUBLICAS_DA_LICENCA:\n\n  ${bloco},`);
}
