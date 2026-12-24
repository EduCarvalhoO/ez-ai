// Gera docs/matriz-publica.md a partir dos adapters compilados (ADR-0047). Roda depois do build: `npm run matrix`.
// O teste test/core/workspace/workspace.test.ts falha se o arquivo versionado não for exatamente esta saída.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

if (process.argv.includes('--help')) {
  console.log(
    'uso: npm run matrix\nGera docs/matriz-publica.md a partir dos adapters do dist (rode o build antes; "npm run matrix" já faz). Saída: 0 ok; qualquer erro lança e sai com 1.',
  );
  process.exit(0);
}

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
/** @param {string} caminho */
const carregar = (caminho) => import(pathToFileURL(join(raiz, 'dist', caminho)).href);
const { adapterClaudeCode } = await carregar('adapters/claude-code/index.js');
const { adapterCopilot } = await carregar('adapters/copilot/index.js');
const { adapterAgentsMd } = await carregar('adapters/agents-md/index.js');
const { adapterGeminiCli } = await carregar('adapters/gemini-cli/index.js');
const { adapterCursor } = await carregar('adapters/cursor/index.js');
const { gerarMatrizPublica } = await carregar('core/index.js');

const texto = `${gerarMatrizPublica([adapterClaudeCode, adapterCopilot, adapterAgentsMd, adapterGeminiCli, adapterCursor]).trimEnd()}\n`;
writeFileSync(join(raiz, 'docs', 'matriz-publica.md'), texto, 'utf8');
console.log('docs/matriz-publica.md atualizado');
