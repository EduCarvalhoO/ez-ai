# ADR-0072: Pacotes de norma para LGPD e Banco Central (policy-lgpd e policy-bacen)

> Status: Aceito · Data: 2026-12-24 · Relacionados: [ADR-0020](0020-policy-declarativa-so-restritiva-com-precedencia.md), [ADR-0053](0053-licenca-e-pacote-de-empresa.md), [ADR-0061](0061-regras-iso-e-soc2-por-espelho-no-servidor-de-licencas.md)

## Contexto
Clientes brasileiros de saúde e do setor financeiro precisam mostrar que o uso de IA no desenvolvimento respeita a LGPD (Lei 13.709/2018) e a política de segurança cibernética exigida pelo Banco Central (Resolução CMN 4.893/2021 para bancos e Resolução BCB 85/2021 para instituições de pagamento, corretoras, distribuidoras, câmbio e ativos virtuais). O Eduardo aprovou criar os pacotes em 2026-12-24, com o Fable no papel de especialista, e escolheu dois pacotes num cartão de decisão.

## Decisão
| # | Decisão | Impacto | Outras formas e por que não |
|---|---|---|---|
| D1 | **Recomendado e adotado:** dois pacotes privados, `policy-lgpd` e `policy-bacen`, no mesmo molde de `policy-iso27001` e `policy-soc2`. | Cada cliente instala só o que o setor exige; a citação de cada regra fica limpa. | (a) Um pacote "Brasil": a clínica receberia regras citando o Banco Central. (b) Três pacotes (CMN e BCB separados): as duas resoluções têm a mesma numeração no art. 3º, seria manutenção em dobro. |
| D2 | As regras são as oito que o motor de policy já sabe aplicar (leitura sensível, conteúdo com achado de scan, escrita em executável, rede, segredo, execução, hook e MCP). Muda a citação: cada `reason` traz o artigo, o parágrafo e o inciso. | Nenhuma mudança no motor; o relatório de evidência mostra o dispositivo em cada decisão. | Criar categorias novas (por exemplo, detectar dado pessoal no código): exigiria motor novo e daria falsa sensação de cobertura. |
| D3 | Entrega pelo espelho do servidor de licenças (ADR-0061), com o recurso `pacotes-de-conformidade`. `setup --with policy-lgpd,policy-bacen` usa o espelho, e as duas URLs entram em `ORIGENS_OFICIAIS`. Não há URL pública do GitHub na lista, porque esses repositórios nunca foram públicos. | O cliente usa o mesmo comando dos outros pacotes de norma. | Listar no catálogo público: aponta para repositório privado (mesmo motivo do ADR-0061 D4). |
| D5 | O relatório de evidência (`ezproof evidence`) ganha as seções "LGPD" e "Banco Central" no mapa de controles e conta as regras `lgpd-*` e `bacen-*` como pacote de norma. | O auditor vê, por norma, qual seção do relatório apoia qual dispositivo. As duas seções aparecem em todo relatório, como já acontece com ISO, SOC 2 e OWASP. | Mostrar só a norma instalada: muda o formato do relatório e a conferência offline; fica para depois se alguém pedir. |
| D4 | O texto diz **"apoia o controle"**, nunca "garante conformidade". Cada README tem uma seção "O que NÃO cobre" e a data em que o texto oficial foi conferido. | O cliente e o auditor sabem o limite; reduz risco de promessa indevida. | Prometer conformidade: só um profissional habilitado pode atestar. |

## Mapa das regras
| Regra | LGPD | CMN 4.893 e BCB 85 (art. 3º) |
|---|---|---|
| Pacote não lê segredos nem credenciais | art. 46 | § 2º, IX (controles de acesso) |
| Variável secreta exige aprovação | art. 46 | § 2º, I (autenticação) |
| Pacote com achado de scan não entra | art. 6º, VIII | § 2º, V (softwares maliciosos) |
| Acesso de rede exige aprovação | art. 6º, VII | § 2º, IV (vazamento de informações) |
| Execução de programa exige aprovação | art. 46, § 2º | § 2º, X (configuração segura) |
| Pacote não altera executável ou build | art. 49 | § 3º, I (desenvolvimento seguro) |
| Hook e servidor MCP de terceiro exigem aprovação | art. 47 | § 6º (sistema de terceiro) |

## Fontes conferidas em 2026-12-24
- Lei 13.709/2018 em planalto.gov.br; resoluções do CD/ANPD em gov.br/anpd (nº 2/2022, 15/2024, 18/2024 e 19/2024 vigentes; nenhuma fixa padrão técnico mínimo de segurança do art. 46, § 1º).
- Resolução CMN 4.893 em bcb.gov.br, versão vigente atualizada em 19/12/2025 (Resolução CMN 5.274, de 18/12/2025, reescreveu o art. 3º, § 2º, em 14 incisos e incluiu os §§ 6º a 12 e os arts. 3º-A, 22-A e 22-B).
- Resolução BCB 85 em bcb.gov.br, versão vigente atualizada em 4/3/2026 (Resolução BCB 538, de 18/12/2025, com as mesmas mudanças; Resolução BCB 552, de 3/3/2026, incluiu as prestadoras de serviços de ativos virtuais).

## Consequências e riscos
- As regras restringem o que um pacote de IA faz no projeto. Não enxergam dados pessoais e não cobrem base legal, direitos do titular, encarregado, aviso de incidente, teste de intrusão anual, Pix, STR nem contratação de nuvem.
- Norma muda: quando a ANPD ou o Banco Central alterar o texto, a citação precisa ser conferida de novo e o pacote ganha versão nova.
- Achado antigo da revisão, fora deste ADR: a rota `/npm/` do servidor de licenças entrega o pacote `@ezproof/empresa` (que traz `packs/`) a qualquer licença ativa, sem conferir o recurso `pacotes-de-conformidade`. Sem efeito hoje, porque só existe o plano `empresa`; conferir antes de criar um plano sem esse recurso.
- A revisão por advogado ou auditor continua pendente; este ADR não afirma conformidade.
- No servidor, o token de leitura do espelho precisa incluir os dois repositórios novos e a lista `espelhos` precisa citá-los (runbook do repositório privado, seção 10).

## Verificação
`test/core/configuracao/pacotes-de-norma.test.ts` (as cinco origens vêm do espelho e são oficiais), `test/cli/automacao.test.ts` (os dois pacotes novos: instala assinado, recusa sem assinatura e com assinatura de outro repositório) e `test/core/evidencia/evidencia.test.ts` (relatório conta e mostra as duas normas). No repositório privado: `test/packs.test.ts` (manifesto e policy válidos, ids únicos, aviso no README).
