// Comando `profile` (Sprint 23, passo 3): gera e confere a ficha do projeto em `.harness/project-profile.json`.
// Não é auditado (não altera pacotes nem policy). Só grava esse arquivo; respostas humanas já escritas são mantidas.
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { conferirFicha, type FichaDoProjeto, montarFicha } from '../perfil/ficha.js';
import { detectarStacks } from '../perfil/stacks.js';
import { type Contexto, lerSeExiste, passoAPasso, type ResultadoDoComando } from './base.js';

export const CAMINHO_DA_FICHA = '.harness/project-profile.json';

async function modulosDe(ctx: Contexto): Promise<string[]> {
  try {
    const nomes = new Set<string>();
    for (const arquivo of await ctx.arquivos.listar('src')) {
      const partes = arquivo.split('/');
      if (partes.length > 2) nomes.add(`src/${partes[1]}`);
    }
    return [...nomes].sort();
  } catch {
    return [];
  }
}

const EXEMPLOS: Readonly<Record<string, string>> = {
  'nonFunctional.scale': 'até 1.000 usuários por dia',
  'nonFunctional.performance': 'respostas em até 300 ms',
  'nonFunctional.availability': '99% ao mês, sem plantão',
  'architecture.summary': 'monolito em camadas com banco SQLite',
};

function passosDaFicha(pendentes: readonly string[], raiz: string): string[] {
  if (pendentes.length === 0) return [];
  return [
    '',
    'O código não responde estas perguntas; uma pessoa precisa preencher (leva 2 a 3 minutos):',
    `  1. Abra no seu editor o arquivo ${CAMINHO_DA_FICHA} (pasta do projeto: ${raiz}).`,
    ...pendentes.map(
      (p, i) => `  ${i + 2}. Troque o null de "${p}" por um texto curto (ex.: "${EXEMPLOS[p] ?? 'uma frase'}").`,
    ),
    `  ${pendentes.length + 2}. Salve. No terminal, dentro da pasta do projeto, rode: ezproof profile check`,
    '  Esperado: "ficha completa". Se aparecer "ficha incompleta", a mensagem lista o que ainda falta.',
  ];
}

export async function gerarFicha(ctx: Contexto, o: { readonly dryRun: boolean }): Promise<ResultadoDoComando> {
  const stacks = await detectarStacks((c) => lerSeExiste(ctx.arquivos, c));
  let nova: FichaDoProjeto = montarFicha(stacks, await modulosDe(ctx), undefined);
  const existente = await lerSeExiste(ctx.arquivos, CAMINHO_DA_FICHA);
  if (existente !== undefined) {
    try {
      const antiga = JSON.parse(existente) as Partial<FichaDoProjeto>;
      nova = {
        ...nova,
        features: antiga.features ?? nova.features,
        reusables: antiga.reusables ?? nova.reusables,
        nonFunctional: antiga.nonFunctional ?? nova.nonFunctional,
        architecture: antiga.architecture ?? nova.architecture,
      };
    } catch {
      return {
        code: 1,
        output: [],
        erros: [`${CAMINHO_DA_FICHA} existe mas não é JSON válido; corrija ou apague o arquivo.`],
      };
    }
  }
  const texto = `${JSON.stringify(nova, null, 2)}\n`;
  if (!o.dryRun) await ctx.arquivos.gravar(CAMINHO_DA_FICHA, texto);
  const { pendentes } = conferirFicha(texto);
  const resumo = nova.stacks.map(
    (s) => `${s.id} em ${escaparInvisiveis(s.root)} (fonte ${escaparInvisiveis(s.source)})`,
  );
  return {
    code: 0,
    output: [
      o.dryRun ? 'dry-run: nada foi gravado.' : `ficha gravada em ${CAMINHO_DA_FICHA}`,
      `stacks: ${resumo.length > 0 ? resumo.join('; ') : 'nenhuma detectada'}`,
      `módulos: ${nova.modules.length}`,
      ...passosDaFicha(pendentes, ctx.arquivos.raiz),
    ],
    erros: [],
  };
}

export async function conferirFichaDoProjeto(ctx: Contexto): Promise<ResultadoDoComando> {
  const texto = await lerSeExiste(ctx.arquivos, CAMINHO_DA_FICHA);
  if (texto === undefined) {
    return {
      code: 1,
      output: [],
      erros: [
        `${CAMINHO_DA_FICHA} não existe. Na pasta do projeto, rode "ezproof profile" para gerar a ficha.\n${passoAPasso(ctx.arquivos.raiz, ['ezproof profile'], 'a ficha do projeto criada em ' + CAMINHO_DA_FICHA + '; revise e rode o comando anterior de novo')}`,
      ],
    };
  }
  const { erros, pendentes } = conferirFicha(texto);
  if (erros.length > 0) return { code: 1, output: [], erros: erros.map((e) => `${CAMINHO_DA_FICHA}: ${e}`) };
  if (pendentes.length > 0) {
    return {
      code: 1,
      output: [],
      erros: [`ficha incompleta: faltam ${pendentes.join(', ')}`, ...passosDaFicha(pendentes, ctx.arquivos.raiz)],
    };
  }
  return { code: 0, output: ['ficha completa'], erros: [] };
}
