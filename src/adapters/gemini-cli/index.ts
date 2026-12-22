// Adapter para o Gemini CLI (ADR-0055): lê `GEMINI.md` na raiz do projeto como contexto de instruções. Como o
// adapter do AGENTS.md (ADR-0038), só instruções têm equivalente; elas entram em blocos delimitados dentro do
// GEMINI.md, sem tocar no resto do arquivo. Pode depender do núcleo; o núcleo não depende dele. Puro: quem grava é o
// núcleo.
import { type Adapter, criarAdapter } from '../../core/index.js';

export const adapterGeminiCli: Adapter = criarAdapter({
  environment: 'gemini-cli',
  capacidades: {
    instruction: { suporte: 'nativo', projeta: true },
    agent: { suporte: 'ausente', projeta: false },
    skill: { suporte: 'ausente', projeta: false },
    hook: { suporte: 'ausente', projeta: false },
    mcp: { suporte: 'nativo', projeta: false },
    policy: { suporte: 'ausente', projeta: false, interno: true },
  },
  avisosGerais: [
    'GEMINI.md: recebe só as instruções do pacote, em blocos delimitados por "<!-- ezproof:inicio ... -->"; agentes, skills, hooks e MCP não têm equivalente neste adapter. Instrução só "pede" ao modelo, não bloqueia (ADR-0016).',
  ],
  caminhoDaInstrucao: () => 'GEMINI.md',
  caminhoDoAgente: () => 'GEMINI.md',
  pastaDaSkill: () => 'GEMINI.md',
  blocoDeInstrucoes: { file: 'GEMINI.md' },
});
