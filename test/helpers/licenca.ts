// Portão de licença dos testes (ADR-0053): libera tudo, sem tocar em disco nem rede.
import type { PortaDeLicenca } from '../../src/cli/licenca.js';

export const LICENCA_LIBERADA: PortaDeLicenca = { exigir: async () => ({ ok: true }) };
