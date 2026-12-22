import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // .tmp/ guarda worktrees e rascunhos fora do projeto; os testes deles não rodam aqui.
    exclude: [...configDefaults.exclude, '.tmp/**'],
    // Testes de CLI e E2E sobem processos e estouravam 5 s com a suíte inteira e cobertura (achado do uso, Sprint 23).
    testTimeout: 20_000,
    // Estado do ezproof fora do projeto (login, envio automático, atualização) nunca vai para a pasta da pessoa nos testes.
    env: { EZPROOF_HOME: join(tmpdir(), `ezproof-testes-${process.pid}`) },
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      // Ponto de entrada da CLI: roda em processo filho (testes E2E), que o V8 deste processo não mede.
      exclude: ['src/cli/index.ts'],
      reporter: ['text'],
      thresholds: { lines: 80 },
    },
  },
});
