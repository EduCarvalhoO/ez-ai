// Adapter para o Cursor (ADR-0073). O Cursor lê o AGENTS.md (adapter `agents-md`, que o apelido `cursor` também liga);
// este adapter só existe para o ezproof saber que o Cursor está ligado e instalar a guarda de ferramentas dele
// (`.cursor/hooks.json`, `ezproof hook guard cursor`), então não projeta componentes. Pode depender do núcleo; o núcleo
// não depende dele. Puro: quem grava é o núcleo.
import { type Adapter, criarAdapter } from '../../core/index.js';

export const adapterCursor: Adapter = criarAdapter({
  environment: 'cursor',
  capacidades: {
    instruction: { suporte: 'ausente', projeta: false },
    agent: { suporte: 'ausente', projeta: false },
    skill: { suporte: 'ausente', projeta: false },
    hook: { suporte: 'ausente', projeta: false },
    mcp: { suporte: 'ausente', projeta: false },
    policy: { suporte: 'ausente', projeta: false, interno: true },
  },
  avisosGerais: [
    'Cursor: o ezproof só instala a guarda de ferramentas (.cursor/hooks.json); instruções vão pelo AGENTS.md. Sem teste real no Cursor, o nível é "só orienta" (ADR-0073, ADR-0016); ferramentas internas do Cursor que não passam pelos hooks ficam sem evento.',
  ],
  caminhoDaInstrucao: () => 'AGENTS.md',
  caminhoDoAgente: () => 'AGENTS.md',
  pastaDaSkill: () => 'AGENTS.md',
});
