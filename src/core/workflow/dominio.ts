// Perguntas de domínio da clarificação (ADR-0055, opcionais). A nota da spec (`pontuarSpec`) mede a FORMA: seções,
// critérios verificáveis, termos vagos. Aqui se levantam lacunas de NEGÓCIO que uma spec bem escrita ainda pode ter
// (quem pode, o que acontece no vazio, falha e repetição). É uma lista fixa por assunto, determinística e fora da nota:
// pedir perguntas de domínio nunca muda o veredito de `clarificar`. O agente usa a lista como ponto de partida e
// acrescenta as perguntas próprias do negócio da pessoa.
import { blocos, semAcento } from './spec.js';

interface Assunto {
  readonly id: string;
  readonly gatilho: RegExp;
  readonly perguntas: readonly string[];
}

// Gatilhos sobre texto sem acento e em minúsculas.
const ASSUNTOS: readonly Assunto[] = [
  {
    id: 'permissao',
    gatilho: /\b(usuario|perfil|permiss|papel|admin|acesso|login|autentic|autoriz|aprovador|gerente)/,
    perguntas: [
      'Quem pode executar esta ação e quem não pode? O que a pessoa sem permissão vê?',
      'A ação precisa ficar registrada (quem fez, quando)? Por quanto tempo?',
    ],
  },
  {
    id: 'dinheiro',
    gatilho: /\b(preco|valor|pagamento|pix|boleto|fatura|cobranc|desconto|imposto|moeda|reembolso|saldo)/,
    perguntas: [
      'Qual a moeda e a regra de arredondamento? Quantas casas decimais?',
      'O que acontece em estorno, pagamento duplicado ou pagamento parcial?',
    ],
  },
  {
    id: 'tempo',
    gatilho: /\b(data|prazo|hora|vencimento|expira|agend|diari|semanal|mensal|fuso|timeout|validade)/,
    perguntas: [
      'Em qual fuso horário a data é calculada e exibida? Como tratar horário de verão e virada de mês ou ano?',
      'O que acontece quando o prazo vence no meio da operação?',
    ],
  },
  {
    id: 'arquivo',
    gatilho: /\b(arquivo|exporta|importa|upload|download|csv|pdf|planilha|anexo)/,
    perguntas: [
      'Qual o formato, a codificação e o tamanho máximo? O que acontece com arquivo vazio ou corrompido?',
      'O arquivo pode ter dado pessoal ou sigiloso? Onde fica guardado e por quanto tempo?',
    ],
  },
  {
    id: 'remocao',
    gatilho: /\b(apag|remov|exclu|delet|cancel|desativ|arquiv)/,
    perguntas: [
      'A remoção é definitiva ou dá para desfazer? Quem pode desfazer e até quando?',
      'O que acontece com o que depende do item removido (histórico, relatórios, vínculos)?',
    ],
  },
  {
    id: 'notificacao',
    gatilho: /\b(email|e-mail|notific|aviso|alerta|mensagem|sms|whatsapp|push)/,
    perguntas: [
      'Quem recebe, por qual canal e com que frequência máxima? Dá para a pessoa desligar?',
      'Se o envio falhar, tenta de novo? Quantas vezes e a quem avisa no fim?',
    ],
  },
  {
    id: 'lista',
    gatilho: /\b(lista|busca|pesquis|filtro|ordena|relatorio|tabela|paginac)/,
    perguntas: [
      'O que aparece quando não há resultado? Qual a ordem padrão e o tamanho máximo da página?',
      'Com milhares de itens, o resultado continua utilizável (limite, paginação, tempo)?',
    ],
  },
  {
    id: 'integracao',
    gatilho: /\b(api|integra|webhook|servico externo|terceiro|sincroniz|fila)/,
    perguntas: [
      'O que acontece quando o sistema externo está fora do ar, lento ou devolve dado inesperado?',
      'Repetir o mesmo pedido duas vezes causa efeito duplicado? Como evitar?',
    ],
  },
  {
    id: 'dado-pessoal',
    gatilho: /\b(cpf|cnpj|endereco|telefone|dado pessoal|lgpd|cliente|paciente|funcionario)/,
    perguntas: [
      'Quais dados pessoais entram, por quê e por quanto tempo? Há pedido de exclusão ou exportação do titular?',
    ],
  },
];

const SECAO_DE_REGRAS = /regras? de negocio|casos? de borda|cenarios? de erro|excecoes|comportamento em erro/;
const LIMITE_DE_PERGUNTAS = 12;

export interface PerguntasDeDominio {
  /** Assuntos que a spec toca (ids fixos), na ordem da tabela. */
  readonly assuntos: readonly string[];
  readonly perguntas: readonly string[];
}

/** Perguntas de negócio sugeridas pelos assuntos que a spec toca. Não entram na nota nem no veredito. */
export function perguntasDeDominio(textoDaSpec: string): PerguntasDeDominio {
  const bs = blocos(textoDaSpec);
  const corpo = semAcento(
    bs
      .filter((b) => !/^(em aberto|duvidas|perguntas)/.test(b.nome))
      .flatMap((b) => [b.nome, ...b.linhas])
      .join('\n'),
  );
  const tocados = ASSUNTOS.filter((a) => a.gatilho.test(corpo));
  const perguntas = tocados.flatMap((a) => a.perguntas);
  if (!bs.some((b) => b.nivel > 1 && SECAO_DE_REGRAS.test(b.nome))) {
    perguntas.unshift(
      'A spec não tem seção de regras de negócio ou casos de borda. Quais são as exceções e os erros que o negócio precisa tratar?',
    );
  }
  return { assuntos: tocados.map((a) => a.id), perguntas: perguntas.slice(0, LIMITE_DE_PERGUNTAS) };
}
