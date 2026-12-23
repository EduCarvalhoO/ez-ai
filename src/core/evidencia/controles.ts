// Mapa RASCUNHO "esta evidência apoia o controle X" (ADR-0047). Não foi revisado por auditor: o texto do relatório diz
// "apoia", nunca "garante conformidade". Só números de controle e uma descrição curta em palavras próprias; o texto
// das normas ISO e do SOC 2 é protegido por direitos autorais e não é copiado. Referências conferidas nas versões
// ISO/IEC 27001:2022 (Anexo A), AICPA Trust Services Criteria 2017 (rev. 2022) e OWASP Agentic Skills Top 10 1.0-2026.

export const FRAMEWORKS = ['iso27001', 'soc2', 'owasp-ast'] as const;
export type Framework = (typeof FRAMEWORKS)[number];

export const NOME_DO_FRAMEWORK: Readonly<Record<Framework, string>> = {
  iso27001: 'ISO/IEC 27001:2022 (Anexo A)',
  soc2: 'SOC 2 (Trust Services Criteria)',
  'owasp-ast': 'OWASP Agentic Skills Top 10 (1.0-2026)',
};

/** Seções do relatório que servem de evidência. */
export const SECOES = [
  'installed',
  'approvals',
  'policy',
  'blocked',
  'verifications',
  'audit-log',
  'apm',
  'changes',
] as const;
export type Secao = (typeof SECOES)[number];

export interface Controle {
  readonly framework: Framework;
  readonly control: string;
  /** Descrição curta em palavras próprias. */
  readonly label: string;
  readonly secao: Secao;
}

export const CONTROLES: readonly Controle[] = [
  { framework: 'iso27001', control: 'A.5.21', label: 'cadeia de suprimento de TIC', secao: 'installed' },
  { framework: 'iso27001', control: 'A.8.9', label: 'gestão de configuração', secao: 'installed' },
  { framework: 'soc2', control: 'CC9.2', label: 'risco de fornecedores e parceiros', secao: 'installed' },
  { framework: 'owasp-ast', control: 'AST02', label: 'comprometimento da cadeia de suprimento', secao: 'installed' },
  { framework: 'owasp-ast', control: 'AST07', label: 'deriva de atualização', secao: 'installed' },
  { framework: 'iso27001', control: 'A.8.32', label: 'gestão de mudanças', secao: 'approvals' },
  { framework: 'soc2', control: 'CC8.1', label: 'mudanças autorizadas e rastreadas', secao: 'approvals' },
  { framework: 'owasp-ast', control: 'AST09', label: 'governança (quem aprovou o quê)', secao: 'approvals' },
  { framework: 'iso27001', control: 'A.8.32', label: 'gestão de mudanças (fichas de mudança)', secao: 'changes' },
  {
    framework: 'soc2',
    control: 'CC8.1',
    label: 'mudanças autorizadas, testadas e rastreadas (fichas)',
    secao: 'changes',
  },
  { framework: 'iso27001', control: 'A.5.36', label: 'conformidade com políticas e regras', secao: 'policy' },
  { framework: 'iso27001', control: 'A.8.3', label: 'restrição de acesso à informação', secao: 'policy' },
  { framework: 'soc2', control: 'CC6.1', label: 'controle de acesso lógico', secao: 'policy' },
  { framework: 'owasp-ast', control: 'AST03', label: 'skills com privilégio excessivo', secao: 'policy' },
  { framework: 'owasp-ast', control: 'AST06', label: 'isolamento fraco', secao: 'policy' },
  { framework: 'iso27001', control: 'A.8.7', label: 'proteção contra código malicioso', secao: 'blocked' },
  { framework: 'soc2', control: 'CC6.8', label: 'prevenção de software não autorizado ou malicioso', secao: 'blocked' },
  { framework: 'soc2', control: 'CC7.2', label: 'monitoramento de anomalias', secao: 'blocked' },
  { framework: 'owasp-ast', control: 'AST01', label: 'skills maliciosas', secao: 'blocked' },
  { framework: 'owasp-ast', control: 'AST08', label: 'varredura insuficiente', secao: 'blocked' },
  { framework: 'iso27001', control: 'A.8.29', label: 'testes de segurança no desenvolvimento', secao: 'verifications' },
  { framework: 'soc2', control: 'CC7.1', label: 'detecção de vulnerabilidades e mudanças', secao: 'verifications' },
  { framework: 'iso27001', control: 'A.8.15', label: 'registro de eventos (logs)', secao: 'audit-log' },
  { framework: 'soc2', control: 'CC7.2', label: 'monitoramento e trilha de eventos', secao: 'audit-log' },
  { framework: 'owasp-ast', control: 'AST09', label: 'governança (trilha de auditoria)', secao: 'audit-log' },
  { framework: 'iso27001', control: 'A.5.21', label: 'cadeia de suprimento de TIC (dependências APM)', secao: 'apm' },
  { framework: 'soc2', control: 'CC9.2', label: 'risco de fornecedores (dependências APM)', secao: 'apm' },
  { framework: 'owasp-ast', control: 'AST10', label: 'reuso entre plataformas', secao: 'apm' },
];

/** Aviso fixo do relatório. Não reescrever como promessa de conformidade. */
export const AVISO_DO_MAPA =
  'Mapeamento rascunho, não revisado por auditor. A evidência "apoia" o controle; ela não prova nem garante conformidade com nenhuma norma.';
