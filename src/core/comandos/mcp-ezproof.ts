// Ferramentas MCP do ezproof para uso em linguagem natural na IDE (roadmap, Sprint 23, opção 1).
// Cada ferramenta só chama o MESMO comando da CLI: nenhuma regra de gate nasce aqui. O ator é sempre `agent`, então
// aprovações humanas continuam impossíveis para o agente. Comandos que instalam, removem ou enviam dados
// (add, remove, apply, update, export, import, audit repair) e a decisão humana depois de uma escala ficam só na CLI.
// G1/G3 só por `ez_aprovar`, que pede o clique da pessoa ao cliente (elicitation, ADR-0045); o agente nunca grava G1/G3.

import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { avaliarComponentes } from './qualidade.js';
import { aprovarPorClique, type SessaoMcp } from './aprovacao-humana.js';
import { relatarBenchmark } from './benchmark.js';
import type { Contexto, ResultadoDoComando } from './base.js';
import { relatarCusto } from './custo.js';
import { diagnosticar, listar, planejar, validar } from './leitura.js';
import { conferirFichaDoProjeto, gerarFicha } from './perfil.js';
import { perguntasDoBoard, salvarPadraoDoBoard, statusDoBoard } from './board.js';
import { adicionarAoPacote, conferirPacote, mostrarGuia, novoPacote } from './pacote.js';
import { escanear } from './scan.js';
import { analisarItem, clarificarSpec, rastrearSpec, verificarPrincipios } from './spec.js';
import {
  motivoDeSoPessoa,
  registrarEtapa,
  retomarWorkflow,
  statusDoWorkflow,
  sugerirModoDoWorkflow,
  verificarDocumento,
} from './workflow.js';

/** Etapas que só uma pessoa decide (G1 e G3): o MCP as recusa antes de chegar ao motor. */
export const ETAPAS_SO_HUMANAS: readonly string[] = ['G1', 'G3'];

const ehObjetoSimples = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const texto = { type: 'string' } as const;
const objeto = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  ...(required.length > 0 ? { required } : {}),
});

export const FERRAMENTAS_DO_EZPROOF = [
  {
    name: 'ez_ajuda',
    description:
      'Mostra como pedidos em português viram comandos do ezproof (ex.: "execute a tarefa X" = ez_etapa/ez_status). Chame quando não souber qual ferramenta usar.',
    inputSchema: objeto({}),
  },
  {
    name: 'ez_status',
    description:
      'Estado do item no workflow (etapa atual, próximas etapas aceitas, ciclos). Equivale a "ezproof workflow status <item>".',
    inputSchema: objeto({ item: texto }, ['item']),
  },
  {
    name: 'ez_sugerir_modo',
    description:
      'Analisa o pedido e sugere o modo do workflow (light, medium ou complex) com o porquê. Não grava nada; a pessoa decide o modo. Equivale a "ezproof workflow suggest".',
    inputSchema: objeto({ request: texto }, ['request']),
  },
  {
    name: 'ez_retomar',
    description: 'Lista itens abertos ou parados do workflow. Equivale a "ezproof workflow resume".',
    inputSchema: objeto({}),
  },
  {
    name: 'ez_etapa',
    description:
      'Registra o resultado de uma etapa do workflow (E0..E5, G0, G2). G1 e G3 são recusados aqui: use ez_aprovar, que pede o clique da pessoa. Equivale a "ezproof workflow step".',
    inputSchema: objeto(
      {
        item: texto,
        step: texto,
        result: { enum: ['requested', 'executed', 'verified', 'failed', 'skipped'] },
        agent: texto,
        usage: texto,
        document: texto,
        evidence: texto,
        mode: { enum: ['light', 'medium', 'complex'] },
        suggestedMode: { enum: ['light', 'medium', 'complex'] },
      },
      ['item', 'step', 'result', 'agent'],
    ),
  },
  {
    name: 'ez_aprovar',
    description:
      'Pede à PESSOA, por um diálogo no cliente, para aprovar G1 (plano) ou G3 (entrega) do item. Só grava se ela clicar em aprovar; recusa e cancelamento não gravam nada. Use quando a próxima etapa for G1 ou G3 e a pessoa pedir para aprovar.',
    inputSchema: objeto({ item: texto, step: { enum: ['G1', 'G3'] } }, ['item', 'step']),
  },
  {
    name: 'ez_documento',
    description: 'Confere a completude de uma ficha, spec ou ADR. Equivale a "ezproof workflow docs <arquivo>".',
    inputSchema: objeto({ file: texto }, ['file']),
  },
  {
    name: 'ez_clarificar',
    description:
      'Dá a nota (0 a 100) da spec specs/<item>/spec.md e devolve perguntas para a pessoa enquanto a nota estiver abaixo do mínimo do modo. Faça as perguntas à pessoa, atualize a spec e chame de novo até ficar satisfatória. Equivale a "ezproof workflow clarify".',
    inputSchema: objeto({ item: texto, round: { type: 'integer' }, domain: { type: 'boolean' } }, ['item']),
  },
  {
    name: 'ez_rastrear',
    description:
      'Confere se cada critério AC-n da spec tem plano técnico, tarefa e teste. Equivale a "ezproof workflow trace".',
    inputSchema: objeto({ item: texto }, ['item']),
  },
  {
    name: 'ez_analisar',
    description:
      'Cruza a spec, o plano e as tarefas do item com os arquivos que mudaram no git: aponta plano que promete arquivo que não mudou, código fora do plano, arquivo declarado fora de escopo tocado, critério com código mudado e sem teste, tarefa feita sem mudança e princípio citado que não existe. Rode antes do G2. Equivale a "ezproof workflow analyze".',
    inputSchema: objeto({ item: texto, base: texto }, ['item']),
  },
  {
    name: 'ez_principios',
    description:
      'Valida specs/principios.md (regras da empresa, P-n) e lista os princípios que o revisor deve conferir no diff. Equivale a "ezproof workflow principles".',
    inputSchema: objeto({}),
  },
  {
    name: 'ez_plano',
    description: 'Mostra o que o apply faria, sem gravar. Equivale a "ezproof plan".',
    inputSchema: objeto({}),
  },
  {
    name: 'ez_diagnostico',
    description: 'Diagnóstico do projeto. Equivale a "ezproof doctor".',
    inputSchema: objeto({}),
  },
  {
    name: 'ez_validar',
    description: 'Valida configuração, lockfile e policy. Equivale a "ezproof validate".',
    inputSchema: objeto({}),
  },
  {
    name: 'ez_listar',
    description: 'Lista pacotes e componentes instalados. Equivale a "ezproof list".',
    inputSchema: objeto({}),
  },
  { name: 'ez_custo', description: 'Tokens e custo por agente. Equivale a "ezproof cost".', inputSchema: objeto({}) },
  {
    name: 'ez_benchmark',
    description: 'Pontua as tarefas de referência. Equivale a "ezproof benchmark".',
    inputSchema: objeto({}),
  },
  {
    name: 'ez_qualidade',
    description: 'Confere agentes, skills e scripts contra o checklist. Equivale a "ezproof quality".',
    inputSchema: objeto({ target: texto }),
  },
  {
    name: 'ez_perfil',
    description:
      'Ficha do projeto (stacks, comandos de teste/lint/build, módulos): mode "generate" grava .harness/project-profile.json, "check" confere. Equivale a "ezproof profile [check]".',
    inputSchema: objeto({ mode: { enum: ['generate', 'check'] } }),
  },
  {
    name: 'ez_scan',
    description: 'Varre o conteúdo de pacotes atrás de risco. Equivale a "ezproof scan".',
    inputSchema: objeto({ target: texto }),
  },
  {
    name: 'ez_pacote_guia',
    description:
      'Ajuda sobre pacotes da empresa: criar, publicar, allowedSources, assinatura, raízes de confiança, GitHub Enterprise/espelho, catálogo. Chame quando a pessoa perguntar como configurar ou publicar pacotes. Tópicos: overview, publish, sources, signing, trust-roots, hosts, catalog, components. Equivale a "ezproof package guide".',
    inputSchema: objeto({ topic: texto }),
  },
  {
    name: 'ez_pacote_criar',
    description:
      'Cria o esqueleto de um pacote da empresa numa pasta do projeto (manifesto, README e workflow de assinatura). Use quando a pessoa quiser compartilhar skills/agentes com a empresa e ainda não houver pacote. Equivale a "ezproof package new".',
    inputSchema: objeto({ folder: texto, name: texto, repository: texto, trustRoot: texto, description: texto }, [
      'folder',
      'name',
      'repository',
    ]),
  },
  {
    name: 'ez_pacote_adicionar',
    description:
      'Copia uma skill (pasta com SKILL.md), um agente ou uma instrução para o pacote e registra no manifesto. Use quando a pessoa disser "criei a skill X e quero pôr nos pacotes da empresa". Depois chame ez_pacote_conferir. Equivale a "ezproof package add".',
    inputSchema: objeto({ folder: texto, source: texto, type: texto, id: texto }, ['folder', 'source']),
  },
  {
    name: 'ez_pacote_conferir',
    description:
      'Laudo "pronto para publicar?" de um pacote: manifesto, componentes, scan, qualidade, assinatura e origem. Cada erro vem com o conserto. Equivale a "ezproof package check".',
    inputSchema: objeto({ folder: texto }, ['folder']),
  },
  {
    name: 'ez_board_status',
    description:
      'Mostra o board conectado (Azure DevOps ou Jira), se o servidor MCP está no projeto e quantos rascunhos de padrão existem. Só lê. Equivale a "ezproof board status".',
    inputSchema: objeto({}),
  },
  {
    name: 'ez_board_padrao_perguntas',
    description:
      'Perguntas que você faz à pessoa na primeira conexão para aprender o padrão de preenchimento da empresa. Faça-as uma a uma; leia 1 ou 2 itens de exemplo do board (só leitura). Equivale a "ezproof board pattern questions".',
    inputSchema: objeto({}),
  },
  {
    name: 'ez_board_padrao_salvar',
    description:
      'Salva o padrão da empresa reunido com a pessoa como RASCUNHO de pacote (SKILL.md + padrao.json em .harness/board/rascunho). Não publica nem aprova nada: quem publica é o Gestor. Nunca inclua token, senha ou dado de cliente. Equivale a "ezproof board pattern save".',
    inputSchema: objeto({ pattern: { type: 'object' } }, ['pattern']),
  },
] as const;

const AJUDA = [
  'Pedido em português -> ferramenta (mesmo efeito do comando da CLI):',
  '- "como está a tarefa X?" / "em que etapa estamos?" -> ez_status { item: X }',
  '- "qual modo usar?" / antes de começar uma tarefa -> ez_sugerir_modo { request: pedido }; mostre a sugestão e o porquê, a pessoa decide, e o modo vai em ez_etapa (mode) no primeiro passo do item',

  '- "execute a tarefa X" / "avance a etapa" -> ez_status para ver as etapas aceitas, faça o trabalho da etapa e registre com ez_etapa',
  '- "a spec está clara?" / "faltou perguntar algo do negócio?" -> ez_clarificar { item, domain: true }: além da nota, devolve perguntas de domínio (opcionais, não mudam a nota); faça-as à pessoa e acrescente as do negócio dela',
  '- "o código bate com o plano?" / antes do G2 -> ez_analisar { item }; "quais são as regras da empresa?" -> ez_principios',
  '- "retome de onde parou" -> ez_retomar',
  '- "essa ficha está completa?" -> ez_documento',
  '- "o que vai mudar se eu aplicar?" -> ez_plano',
  '- "quanto gastamos?" -> ez_custo',
  '- "criei a skill X e quero pôr nos pacotes da empresa" -> ez_pacote_adicionar (ou ez_pacote_criar se não houver pacote), depois ez_pacote_conferir, depois mostre ez_pacote_guia { topic: publish }',
  '- "como configuro/publico pacotes, assinatura, GitHub Enterprise?" -> ez_pacote_guia',
  '- "aprenda o padrão do board" / "preencha a tarefa no padrão da empresa" -> ez_board_status (há board conectado?), ez_board_padrao_perguntas, faça as perguntas à pessoa, leia 1 ou 2 itens de exemplo do board (só leitura) e salve com ez_board_padrao_salvar (rascunho; quem publica é o Gestor). Conectar o board é só da pessoa: `ezproof board connect`',
  '- "aprove o plano" / "aprove a entrega" -> ez_aprovar { item, step: G1 ou G3 }: a pessoa vê um diálogo e clica; sem clique nada é gravado',
  'Só na CLI (exigem pessoa): add, remove, apply, update, export, import, audit repair e a decisão depois de uma escala.',
  'Os portões continuam valendo: a ferramenta recusa o que o comando recusaria.',
];

const cadeia = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

function comoTexto(r: ResultadoDoComando) {
  const linhas = [...r.output, ...r.erros].map((l) => escaparInvisiveis(l));
  return { content: [{ type: 'text', text: linhas.join('\n') }], ...(r.code !== 0 ? { isError: true } : {}) };
}
const recusa = (m: string) => comoTexto({ code: 1, output: [], erros: [m] });

/** Chama o comando da CLI equivalente. `undefined` quando o nome não é desta lista. */
export async function chamarFerramentaDoEzProof(
  ctxOriginal: Contexto,
  nome: string,
  a: Record<string, unknown>,
  sessao?: SessaoMcp,
) {
  const ctx: Contexto = { ...ctxOriginal, tipoDeAtor: 'agent' };
  switch (nome) {
    case 'ez_ajuda':
      return comoTexto({ code: 0, output: AJUDA, erros: [] });
    case 'ez_aprovar': {
      const [item, step] = [a.item, a.step].map(cadeia);
      if (!item || !step) return recusa('"item" e "step" são obrigatórios.');
      return comoTexto(await aprovarPorClique(ctxOriginal, item, step, sessao));
    }
    case 'ez_status': {
      const item = cadeia(a.item);
      return item ? comoTexto(await statusDoWorkflow(ctx, item)) : recusa('"item" é obrigatório.');
    }
    case 'ez_sugerir_modo': {
      const pedido = cadeia(a.request);
      return pedido ? comoTexto(sugerirModoDoWorkflow(pedido)) : recusa('"request" é obrigatório.');
    }
    case 'ez_retomar':
      return comoTexto(await retomarWorkflow(ctx));
    case 'ez_etapa': {
      const [item, step, result, agent] = [a.item, a.step, a.result, a.agent].map(cadeia);
      if (!item || !step || !result || !agent) return recusa('"item", "step", "result" e "agent" são obrigatórios.');
      if (ETAPAS_SO_HUMANAS.includes(step)) {
        return recusa(
          `${step} é aprovação humana: use a ferramenta ez_aprovar (a pessoa confirma num diálogo) ou peça à pessoa que aprove no terminal dela.`,
        );
      }
      const soPessoa = await motivoDeSoPessoa(ctx, item);
      if (soPessoa)
        return recusa(
          `${soPessoa}. Rode na CLI, como pessoa: ezproof workflow step ${item} <etapa> <resultado> --agent <id>`,
        );
      return comoTexto(
        await registrarEtapa(ctx, {
          item,
          step,
          result,
          agent,
          ...(cadeia(a.usage) ? { consumoArquivo: cadeia(a.usage) as string } : {}),
          ...(cadeia(a.document) ? { document: cadeia(a.document) as string } : {}),
          ...(cadeia(a.evidence) ? { evidence: cadeia(a.evidence) as string } : {}),
          ...(cadeia(a.mode) ? { mode: cadeia(a.mode) as string } : {}),
          ...(cadeia(a.suggestedMode) ? { suggestedMode: cadeia(a.suggestedMode) as string } : {}),
        }),
      );
    }
    case 'ez_documento': {
      const f = cadeia(a.file);
      return f ? comoTexto(await verificarDocumento(ctx, f)) : recusa('"file" é obrigatório.');
    }
    case 'ez_clarificar': {
      const item = cadeia(a.item);
      if (!item) return recusa('"item" é obrigatório.');
      return comoTexto(
        await clarificarSpec(ctx, item, typeof a.round === 'number' ? a.round : undefined, a.domain === true),
      );
    }
    case 'ez_analisar': {
      const item = cadeia(a.item);
      if (!item) return recusa('"item" é obrigatório.');
      if (ctx.arquivosAlterados === undefined)
        return recusa('este ambiente não lê o git; use a CLI: ezproof workflow analyze.');
      try {
        return comoTexto(await analisarItem(ctx, item, await ctx.arquivosAlterados(cadeia(a.base))));
      } catch (erro: unknown) {
        return recusa(erro instanceof Error ? erro.message : String(erro));
      }
    }
    case 'ez_principios':
      return comoTexto(await verificarPrincipios(ctx));
    case 'ez_rastrear': {
      const item = cadeia(a.item);
      return item ? comoTexto(await rastrearSpec(ctx, item)) : recusa('"item" é obrigatório.');
    }
    case 'ez_plano':
      return comoTexto(await planejar(ctx, {}));
    case 'ez_diagnostico':
      return comoTexto(await diagnosticar(ctx));
    case 'ez_validar':
      return comoTexto(await validar(ctx, {}));
    case 'ez_listar':
      return comoTexto(await listar(ctx));
    case 'ez_custo':
      return comoTexto(await relatarCusto(ctx));
    case 'ez_benchmark':
      return comoTexto(await relatarBenchmark(ctx, { export: false }));
    case 'ez_qualidade':
      return comoTexto(
        await avaliarComponentes(ctx, {
          ...(cadeia(a.target) ? { alvo: cadeia(a.target) as string } : {}),
          strict: false,
          json: false,
        }),
      );
    case 'ez_perfil':
      return comoTexto(
        a.mode === 'check' ? await conferirFichaDoProjeto(ctx) : await gerarFicha(ctx, { dryRun: false }),
      );
    case 'ez_scan':
      return comoTexto(await escanear(ctx, cadeia(a.target) ? { alvo: cadeia(a.target) as string } : {}));
    case 'ez_pacote_guia':
      return comoTexto(mostrarGuia(cadeia(a.topic)));
    case 'ez_pacote_criar': {
      const [pasta, nome, repositorio] = [a.folder, a.name, a.repository].map(cadeia);
      if (!pasta || !nome || !repositorio) return recusa('"folder", "name" e "repository" são obrigatórios.');
      const raiz = cadeia(a.trustRoot);
      const descricao = cadeia(a.description);
      return comoTexto(
        await novoPacote(ctx, {
          pasta,
          name: nome,
          repository: repositorio,
          dryRun: false,
          ...(raiz ? { trustRoot: raiz } : {}),
          ...(descricao ? { description: descricao } : {}),
        }),
      );
    }
    case 'ez_pacote_adicionar': {
      const [pasta, origem] = [a.folder, a.source].map(cadeia);
      if (!pasta || !origem) return recusa('"folder" e "source" são obrigatórios.');
      const tipo = cadeia(a.type);
      const id = cadeia(a.id);
      return comoTexto(
        await adicionarAoPacote(ctx, {
          pasta,
          origem,
          dryRun: false,
          ...(tipo ? { type: tipo } : {}),
          ...(id ? { id } : {}),
        }),
      );
    }
    case 'ez_board_status':
      return comoTexto(await statusDoBoard(ctx));
    case 'ez_board_padrao_perguntas':
      return comoTexto(await perguntasDoBoard(ctx));
    case 'ez_board_padrao_salvar':
      return ehObjetoSimples(a.pattern)
        ? comoTexto(await salvarPadraoDoBoard(ctx, JSON.stringify(a.pattern), false))
        : recusa('"pattern" é obrigatório e deve ser um objeto.');
    case 'ez_pacote_conferir': {
      const pasta = cadeia(a.folder);
      return pasta ? comoTexto(await conferirPacote(ctx, pasta)) : recusa('"folder" é obrigatório.');
    }
    default:
      return undefined;
  }
}
