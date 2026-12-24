# Matriz pública: o que cada ambiente bloqueia

> Status: Estável · Atualizado: 2026-12-20 · Relacionados: [ADR-0016](adr/0016-governanca-por-nivel-de-enforcement.md), [ADR-0047](adr/0047-evidencia-conformidade-e-workspace.md), [guia](guias/relatorio-de-evidencia.md)

Gerado por `ezproof matrix` (não edite à mão; um teste confere).

Dados dos ambientes lidos na documentação dos fornecedores em **2026-10-24**. Prova manual no próprio ambiente: Claude Code **pendente**, GitHub Copilot (VS Code) **pendente** (roteiro em [prova-manual-claude-code-e-copilot.md](guias/prova-manual-claude-code-e-copilot.md)). Enquanto a prova estiver pendente, trate "bloqueia" como o que a documentação promete, não como o que foi medido.

## 1. O que o ambiente bloqueia por conta própria

| Mecanismo | Claude Code | Copilot (VS Code) | Copilot (cloud agent e CLI) |
|---|---|---|---|
| Instruções do projeto (CLAUDE.md, copilot-instructions) | **não bloqueia**: só pedem ao modelo; nada garante o cumprimento | **não bloqueia**: só pedem ao modelo; aditivas, sem precedência definida | **não bloqueia**: só pedem ao modelo |
| Agentes com lista de ferramentas | **bloqueia**: `tools`, `disallowedTools` e `permissionMode`; contexto isolado | **parcial**: `tools` e `handoffs`; sem `permissionMode` nem isolamento documentado | **parcial**: `mcp-servers` só no cloud agent; `handoffs` ignorado |
| Hooks antes da ferramenta | **bloqueia**: PreToolUse bloqueia com saída 2 ou `deny`; outra falha não bloqueia, salvo `onFailure: "block"` | **parcial**: prévia (Preview); `preToolUse` nega com `deny`, mas timeout cai no fluxo normal e a ação pode passar | **parcial**: cloud agent trata `ask` como `deny`; só lê hooks do próprio repositório |
| Servidores MCP (permitir e negar) | **bloqueia**: allow/deny e `managed-mcp.json`; aprovação por servidor | **parcial**: allow/deny por política de dispositivo; depende de gestão do dispositivo (GPO, MDM) | **parcial**: configurado nas settings do repositório; sem aprovação interativa |
| Permissões de leitura, escrita e execução | **bloqueia**: `deny` vence; regras de Bash não são fronteira de segurança sem o sandbox do sistema (que não existe no Windows nativo) | **parcial**: auto-approve `false` só pede aprovação, não bloqueia; "não é fronteira de segurança"; sandbox em prévia | **parcial**: cloud agent com firewall que pode ser desligado e não cobre MCP |
| Políticas gerenciadas pela organização | **bloqueia**: managed > CLI > local > projeto > usuário; chaves só gerenciadas | **parcial**: via GPO, MDM ou arquivo de política; o harness Local não impõe regras só de execução | **parcial**: políticas da organização no GitHub; hooks de política no CLI |

## 2. O que o ezproof projeta em cada ambiente

Gerado das declarações dos adapters. "Projeta" = o ezproof escreve o componente no ambiente; "interno" = o próprio ezproof o consome.

| Componente | Claude Code | GitHub Copilot (VS Code) | AGENTS.md (Codex, Cursor e outros) | Gemini CLI (GEMINI.md) | Cursor (guarda de ferramentas) |
|---|---|---|---|---|---|
| instruction | nativo, projeta | nativo, projeta | nativo, projeta | nativo, projeta | ausente, não projeta (aviso) |
| agent | nativo, projeta | parcial, projeta | ausente, não projeta (aviso) | ausente, não projeta (aviso) | ausente, não projeta (aviso) |
| skill | nativo, projeta | nativo, projeta | ausente, não projeta (aviso) | ausente, não projeta (aviso) | ausente, não projeta (aviso) |
| hook | nativo, projeta | parcial, não projeta (aviso) | ausente, não projeta (aviso) | ausente, não projeta (aviso) | ausente, não projeta (aviso) |
| mcp | nativo, projeta | nativo, não projeta (aviso) | ausente, não projeta (aviso) | nativo, não projeta (aviso) | ausente, não projeta (aviso) |
| policy | ausente, interno | ausente, interno | ausente, interno | ausente, interno | ausente, interno |

## 2.1. Guarda de ferramentas nativas (comandos, leitura e edição de arquivos) por IA

Cada recusa vira o evento `tool-denied` no log encadeado, com a IA de origem e sem o valor dos parâmetros ([ADR-0073](adr/0073-guarda-de-ferramentas-no-copilot-cursor-e-gemini.md)).

| IA | Nível | Como | Limites |
|---|---|---|---|
| Claude Code | **bloqueia** | hook PreToolUse (saída 2 = barra), mais permissions.deny; falha fechada | a pessoa pode apagar o hook local; MCP de terceiros não passa pelo hook; prova manual pendente |
| GitHub Copilot | **só orienta** | hook preToolUse em .github/hooks/ezproof.json (CLI e cloud agent); implementado, sem teste real | formato conferido só na documentação; a pessoa pode apagar o arquivo local; vale como bloqueio só após o spike |
| Cursor | **só orienta** | hooks beforeShellExecution, beforeReadFile e preToolUse em .cursor/hooks.json, com failClosed; implementado, sem teste real | ferramentas internas do Cursor que não passam pelos hooks ficam sem evento; vale como bloqueio só após o spike |
| Gemini CLI | **só orienta** | hook BeforeTool em .gemini/settings.json (saída 2 = barra); implementado, sem teste real | o Gemini deixa passar se o processo do hook falha por outro motivo que não a saída 2 (falha aberta); vale como bloqueio só após o spike |

## 3. Garantia de uma regra de policy

O `ezproof plan` diz, por regra e por ambiente, se a garantia é `imposta-pelo-ambiente`, `imposta-por-validador` ou `so-aviso` ([ADR-0016](adr/0016-governanca-por-nivel-de-enforcement.md)). Uma regra só conta como imposta pelo ambiente quando o mecanismo bloqueia em todos os sistemas do projeto, falha fechado com teste e tem os arquivos de enforcement protegidos. Sem a prova manual da seção acima, a garantia padrão é `so-aviso`; `validate --server` no CI é o validador externo.

## Avisos por ambiente

- **Claude Code:** Claude Code: instruções são carregadas pelo ambiente mas só "pedem" ao modelo; o bloqueio vem de hooks e permissões (ADR-0016).
- **GitHub Copilot (VS Code):** Copilot (VS Code, harness Local): regras de permissão e sandbox só de runtime não são aplicadas pelo ambiente; instruções e agentes não são impostos. Regra crítica precisa de validador no CI (ADR-0016, lacunas 1 a 4 da matriz).
- **AGENTS.md (Codex, Cursor e outros):** AGENTS.md: recebe só as instruções do pacote, em blocos delimitados por "<!-- ezproof:inicio ... -->"; agentes, skills, hooks e MCP não têm equivalente. Instrução só "pede" ao modelo, não bloqueia (ADR-0016).
- **Gemini CLI (GEMINI.md):** GEMINI.md: recebe só as instruções do pacote, em blocos delimitados por "<!-- ezproof:inicio ... -->"; agentes, skills, hooks e MCP não têm equivalente neste adapter. Instrução só "pede" ao modelo, não bloqueia (ADR-0016).
- **Cursor (guarda de ferramentas):** Cursor: o ezproof só instala a guarda de ferramentas (.cursor/hooks.json); instruções vão pelo AGENTS.md. Sem teste real no Cursor, o nível é "só orienta" (ADR-0073, ADR-0016); ferramentas internas do Cursor que não passam pelos hooks ficam sem evento.
