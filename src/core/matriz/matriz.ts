// Matriz pública "o que cada ambiente bloqueia" (ADR-0047). Duas partes: (1) o que o ezproof projeta em cada ambiente,
// gerado das declarações dos adapters (não pode divergir do código); (2) o que o próprio ambiente bloqueia, em dados
// com fonte, data de leitura e se já houve prova manual. Fonte dos dados da parte 2: docs/arquitetura/matriz-de-capacidades.md.
import type { Adapter } from '../adaptadores/contrato.js';
import { TIPOS_DE_COMPONENTE } from '../manifesto/schema.js';

export type Bloqueia = 'sim' | 'parcial' | 'nao';

export interface LinhaDeBloqueio {
  readonly mecanismo: string;
  readonly claudeCode: { readonly bloqueia: Bloqueia; readonly nota: string };
  readonly copilotVsCode: { readonly bloqueia: Bloqueia; readonly nota: string };
  readonly copilotCloudCli: { readonly bloqueia: Bloqueia; readonly nota: string };
}

/** Quando a documentação dos fornecedores foi lida. Refazer a cada release do ezproof (ver guia de release). */
export const DADOS_LIDOS_EM = '2026-10-24';

/** Data da última geração do documento público; atualize junto com `npm run matrix`. */
export const ATUALIZADA_EM = '2026-12-20';

/** Prova manual no próprio ambiente (roteiro em docs/guias/prova-manual-claude-code-e-copilot.md). */
export const PROVA_MANUAL: Readonly<Record<string, 'pendente' | 'feita'>> = {
  'claude-code': 'pendente',
  copilot: 'pendente',
};

/**
 * Guarda de ferramentas nativas (`ezproof hook guard`, ADR-0062 e ADR-0073) por IA. O nível só sobe para "bloqueia"
 * depois do teste real da IA (spike); até lá, nas IAs sem teste, o hook existe mas a promessa é só "orienta".
 */
export interface LinhaDaGuarda {
  readonly ia: string;
  readonly nivel: 'bloqueia' | 'so-orienta';
  readonly como: string;
  readonly limites: string;
}
export const GUARDA_POR_IA: readonly LinhaDaGuarda[] = [
  {
    ia: 'Claude Code',
    nivel: 'bloqueia',
    como: 'hook PreToolUse (saída 2 = barra), mais permissions.deny; falha fechada',
    limites: 'a pessoa pode apagar o hook local; MCP de terceiros não passa pelo hook; prova manual pendente',
  },
  {
    ia: 'GitHub Copilot',
    nivel: 'so-orienta',
    como: 'hook preToolUse em .github/hooks/ezproof.json (CLI e cloud agent); implementado, sem teste real',
    limites:
      'formato conferido só na documentação; a pessoa pode apagar o arquivo local; vale como bloqueio só após o spike',
  },
  {
    ia: 'Cursor',
    nivel: 'so-orienta',
    como: 'hooks beforeShellExecution, beforeReadFile e preToolUse em .cursor/hooks.json, com failClosed; implementado, sem teste real',
    limites:
      'ferramentas internas do Cursor que não passam pelos hooks ficam sem evento; vale como bloqueio só após o spike',
  },
  {
    ia: 'Gemini CLI',
    nivel: 'so-orienta',
    como: 'hook BeforeTool em .gemini/settings.json (saída 2 = barra); implementado, sem teste real',
    limites:
      'o Gemini deixa passar se o processo do hook falha por outro motivo que não a saída 2 (falha aberta); vale como bloqueio só após o spike',
  },
];

export const BLOQUEIOS: readonly LinhaDeBloqueio[] = [
  {
    mecanismo: 'Instruções do projeto (CLAUDE.md, copilot-instructions)',
    claudeCode: { bloqueia: 'nao', nota: 'só pedem ao modelo; nada garante o cumprimento' },
    copilotVsCode: { bloqueia: 'nao', nota: 'só pedem ao modelo; aditivas, sem precedência definida' },
    copilotCloudCli: { bloqueia: 'nao', nota: 'só pedem ao modelo' },
  },
  {
    mecanismo: 'Agentes com lista de ferramentas',
    claudeCode: { bloqueia: 'sim', nota: '`tools`, `disallowedTools` e `permissionMode`; contexto isolado' },
    copilotVsCode: {
      bloqueia: 'parcial',
      nota: '`tools` e `handoffs`; sem `permissionMode` nem isolamento documentado',
    },
    copilotCloudCli: { bloqueia: 'parcial', nota: '`mcp-servers` só no cloud agent; `handoffs` ignorado' },
  },
  {
    mecanismo: 'Hooks antes da ferramenta',
    claudeCode: {
      bloqueia: 'sim',
      nota: 'PreToolUse bloqueia com saída 2 ou `deny`; outra falha não bloqueia, salvo `onFailure: "block"`',
    },
    copilotVsCode: {
      bloqueia: 'parcial',
      nota: 'prévia (Preview); `preToolUse` nega com `deny`, mas timeout cai no fluxo normal e a ação pode passar',
    },
    copilotCloudCli: {
      bloqueia: 'parcial',
      nota: 'cloud agent trata `ask` como `deny`; só lê hooks do próprio repositório',
    },
  },
  {
    mecanismo: 'Servidores MCP (permitir e negar)',
    claudeCode: { bloqueia: 'sim', nota: 'allow/deny e `managed-mcp.json`; aprovação por servidor' },
    copilotVsCode: {
      bloqueia: 'parcial',
      nota: 'allow/deny por política de dispositivo; depende de gestão do dispositivo (GPO, MDM)',
    },
    copilotCloudCli: { bloqueia: 'parcial', nota: 'configurado nas settings do repositório; sem aprovação interativa' },
  },
  {
    mecanismo: 'Permissões de leitura, escrita e execução',
    claudeCode: {
      bloqueia: 'sim',
      nota: '`deny` vence; regras de Bash não são fronteira de segurança sem o sandbox do sistema (que não existe no Windows nativo)',
    },
    copilotVsCode: {
      bloqueia: 'parcial',
      nota: 'auto-approve `false` só pede aprovação, não bloqueia; "não é fronteira de segurança"; sandbox em prévia',
    },
    copilotCloudCli: { bloqueia: 'parcial', nota: 'cloud agent com firewall que pode ser desligado e não cobre MCP' },
  },
  {
    mecanismo: 'Políticas gerenciadas pela organização',
    claudeCode: { bloqueia: 'sim', nota: 'managed > CLI > local > projeto > usuário; chaves só gerenciadas' },
    copilotVsCode: {
      bloqueia: 'parcial',
      nota: 'via GPO, MDM ou arquivo de política; o harness Local não impõe regras só de execução',
    },
    copilotCloudCli: { bloqueia: 'parcial', nota: 'políticas da organização no GitHub; hooks de política no CLI' },
  },
];

const ROTULO_DO_BLOQUEIO: Readonly<Record<Bloqueia, string>> = {
  sim: 'bloqueia',
  parcial: 'parcial',
  nao: 'não bloqueia',
};
const NOME_DO_AMBIENTE: Readonly<Record<string, string>> = {
  'claude-code': 'Claude Code',
  copilot: 'GitHub Copilot (VS Code)',
  'agents-md': 'AGENTS.md (Codex, Cursor e outros)',
  'gemini-cli': 'Gemini CLI (GEMINI.md)',
  cursor: 'Cursor (guarda de ferramentas)',
};

const celula = (c: { readonly bloqueia: Bloqueia; readonly nota: string }): string =>
  `**${ROTULO_DO_BLOQUEIO[c.bloqueia]}**: ${c.nota.replace(/\|/g, '·')}`;

export function gerarMatrizPublica(adapters: readonly Adapter[]): string {
  const L: string[] = [];
  L.push(
    '# Matriz pública: o que cada ambiente bloqueia',
    '',
    `> Status: Estável · Atualizado: ${ATUALIZADA_EM} · Relacionados: [ADR-0016](adr/0016-governanca-por-nivel-de-enforcement.md), [ADR-0047](adr/0047-evidencia-conformidade-e-workspace.md), [guia](guias/relatorio-de-evidencia.md)`,
    '',
    'Gerado por `ezproof matrix` (não edite à mão; um teste confere).',
    '',
    `Dados dos ambientes lidos na documentação dos fornecedores em **${DADOS_LIDOS_EM}**. Prova manual no próprio ambiente: ${Object.entries(
      PROVA_MANUAL,
    )
      .map(([k, v]) => `${NOME_DO_AMBIENTE[k] ?? k} **${v}**`)
      .join(
        ', ',
      )} (roteiro em [prova-manual-claude-code-e-copilot.md](guias/prova-manual-claude-code-e-copilot.md)). Enquanto a prova estiver pendente, trate "bloqueia" como o que a documentação promete, não como o que foi medido.`,
    '',
    '## 1. O que o ambiente bloqueia por conta própria',
    '',
    '| Mecanismo | Claude Code | Copilot (VS Code) | Copilot (cloud agent e CLI) |',
    '|---|---|---|---|',
    ...BLOQUEIOS.map(
      (b) => `| ${b.mecanismo} | ${celula(b.claudeCode)} | ${celula(b.copilotVsCode)} | ${celula(b.copilotCloudCli)} |`,
    ),
    '',
    '## 2. O que o ezproof projeta em cada ambiente',
    '',
    'Gerado das declarações dos adapters. "Projeta" = o ezproof escreve o componente no ambiente; "interno" = o próprio ezproof o consome.',
    '',
    `| Componente | ${adapters.map((a) => NOME_DO_AMBIENTE[a.environment] ?? a.environment).join(' | ')} |`,
    `|---|${adapters.map(() => '---').join('|')}|`,
    ...TIPOS_DE_COMPONENTE.map((tipo) => {
      const cols = adapters.map((a) => {
        const c = a.capacidades[tipo];
        return `${c.suporte}, ${c.interno ? 'interno' : c.projeta ? 'projeta' : 'não projeta (aviso)'}`;
      });
      return `| ${tipo} | ${cols.join(' | ')} |`;
    }),
    '',
    '## 2.1. Guarda de ferramentas nativas (comandos, leitura e edição de arquivos) por IA',
    '',
    'Cada recusa vira o evento `tool-denied` no log encadeado, com a IA de origem e sem o valor dos parâmetros ([ADR-0073](adr/0073-guarda-de-ferramentas-no-copilot-cursor-e-gemini.md)).',
    '',
    '| IA | Nível | Como | Limites |',
    '|---|---|---|---|',
    ...GUARDA_POR_IA.map(
      (g) => `| ${g.ia} | **${g.nivel === 'bloqueia' ? 'bloqueia' : 'só orienta'}** | ${g.como} | ${g.limites} |`,
    ),
    '',
    '## 3. Garantia de uma regra de policy',
    '',
    'O `ezproof plan` diz, por regra e por ambiente, se a garantia é `imposta-pelo-ambiente`, `imposta-por-validador` ou `so-aviso` ([ADR-0016](adr/0016-governanca-por-nivel-de-enforcement.md)). Uma regra só conta como imposta pelo ambiente quando o mecanismo bloqueia em todos os sistemas do projeto, falha fechado com teste e tem os arquivos de enforcement protegidos. Sem a prova manual da seção acima, a garantia padrão é `so-aviso`; `validate --server` no CI é o validador externo.',
    '',
    '## Avisos por ambiente',
    '',
    ...adapters.flatMap((a) =>
      a.avisosGerais.map((v) => `- **${NOME_DO_AMBIENTE[a.environment] ?? a.environment}:** ${v}`),
    ),
    '',
  );
  return L.join('\n');
}
