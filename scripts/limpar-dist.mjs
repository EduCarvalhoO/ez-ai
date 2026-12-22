#!/usr/bin/env node
// Apaga dist/ antes do build: sobra de arquivo de um build antigo (código já movido para @ezproof/empresa) iria no tarball
// do npm e continuaria importável por ezproof/interno/* (ADR-0054).
import { rmSync } from 'node:fs';

if (process.argv.includes('--help')) {
  console.log('uso: node scripts/limpar-dist.mjs\nApaga a pasta dist/ antes do build. Saída: sempre 0.');
} else {
  rmSync(new URL('../dist', import.meta.url), { recursive: true, force: true });
}
