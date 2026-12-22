# Princípios do projeto EZProof

> Status: Vivo · Atualizado: 2026-12-21 · Relacionados: [ADR-0055](../docs/adr/0055-sdd-com-principios-analise-e-mais-ambientes.md), [AGENTS.md](../AGENTS.md)

Regras do projeto que valem para todo item, conferíveis no diff. O revisor confere cada uma e o CI recusa este arquivo se estiver inválido (`ezproof workflow principles`). Uma spec ou um plano pode citar `P-n` para dizer qual regra o item toca.

- P-1: Código que mexe com arquivos abre o handle uma vez e usa `fstat` ou leitura nele; nunca checa o caminho e depois usa o mesmo caminho.
- P-2: Nenhuma chave, token ou segredo é gravado no repositório, no log de auditoria ou em mensagem de erro.
- P-3: Aprovação humana (G1 e G3) nunca é registrada por agente; só por pessoa, no terminal ou por clique na IDE.
- P-4: O núcleo em `src/core/` não faz entrada e saída; arquivos, git e rede passam por portas implementadas em `src/plataforma/`.
- P-5: Todo comportamento novo tem teste positivo e teste negativo (o caso que deve ser recusado), e o nome do teste cita o critério `AC-n`.
- P-6: Todo commit feito com ajuda de IA termina com `Co-Authored-By` do modelo usado, e mensagens seguem Conventional Commits.
- P-7: Texto de interface para o Eduardo explica sigla e termo técnico na primeira vez que aparece, com uma legenda curta entre parênteses.
