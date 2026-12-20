#!/usr/bin/env node
// Hook de sessão do workflow-feature (ADR-0052 do ez-ai): acha o ez-ai instalado (no projeto ou global) e chama
// `ez-ai hook <evento>` com a mesma entrada. Sem shell e sem rede própria. Nunca trava a sessão: sai sempre com 0.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

const AJUDA = `uso: node sessao.mjs session-start|session-end
Chamado pelo Claude Code no início e no fim da sessão (veja hooks/sessao.md).
Se nada acontece, instale o ez-ai no projeto (npm install --save-dev ez-ai) ou global (npm install -g ez-ai).`;

const evento = process.argv[2];
if (evento === '--help' || evento === '-h') {
  console.log(AJUDA);
  process.exit(0);
}
if (evento !== 'session-start' && evento !== 'session-end') process.exit(0);

const raiz = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const relativo = join('node_modules', 'ez-ai', 'dist', 'cli', 'index.js');
const candidatos = [join(raiz, relativo)];
// Só entradas absolutas do PATH: `.` ou `node_modules/.bin` relativos apontariam para a pasta do projeto.
for (const pasta of (process.env.PATH || '').split(delimiter).filter((p) => p && isAbsolute(p))) {
  candidatos.push(join(pasta, relativo), join(pasta, '..', 'lib', relativo));
}
const cli = candidatos.find((c) => existsSync(c));
if (!cli) {
  console.error('ez-ai: hook de sessão sem efeito (ez-ai não encontrado). Rode com --help para ver como instalar.');
  process.exit(0);
}
let entrada = '';
try {
  entrada = readFileSync(0, 'utf8').slice(0, 64 * 1024);
} catch {}
const r = spawnSync(process.execPath, [cli, 'hook', evento, '--project', raiz], {
  input: entrada,
  encoding: 'utf8',
  timeout: 110_000,
  windowsHide: true,
});
if (r.stdout) process.stdout.write(r.stdout);
if (r.stderr) process.stderr.write(r.stderr);
process.exit(0);
