import { describe, expect, it } from 'vitest';
import { PACOTES_DE_NORMA } from '../../../src/core/comandos/setup.js';
import { HOST_DO_ESPELHO_OFICIAL } from '../../../src/core/configuracao/hosts.js';
import { ORIGENS_OFICIAIS } from '../../../src/core/configuracao/origem.js';

describe('pacotes de norma pagos (ADR-0061)', () => {
  it('OWASP, ISO 27001, SOC 2, LGPD e Banco Central vêm do espelho oficial e são origens oficiais', () => {
    for (const nome of ['policy-owasp-agentic', 'policy-iso27001', 'policy-soc2', 'policy-lgpd', 'policy-bacen']) {
      const url = PACOTES_DE_NORMA[nome];
      expect(url).toBe(`https://${HOST_DO_ESPELHO_OFICIAL}/educarvalhoo/${nome}`);
      expect(ORIGENS_OFICIAIS).toContain(url);
    }
  });
});
