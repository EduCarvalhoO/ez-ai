// Ajuda por camadas (sem I/O): resumo curto, ajuda de um comando e sugestão para comando digitado errado.
import { escaparInvisiveis } from '../core/seguranca/caminhos.js';
import { COMANDOS, USO } from './args.js';

/** Comandos que o USO completo só cita numa linha corrida; aqui ganham descrição própria. */
const DESCRICAO_BASE: Readonly<Record<string, string>> = {
  init: '  init [--environments claude-code,copilot]   cria a configuração do harness no projeto (o `setup` faz isso e mais)',
  list: '  list                                        mostra o que está instalado e travado',
  plan: '  plan [--details]                            mostra o que o apply faria, sem gravar nada',
  doctor: '  doctor                                      confere a saúde do projeto e diz o que fazer',
  explain:
    '  explain gates                               explica as etapas E0-E5 e os portões G0-G3 (quem aprova o quê)',
  validate:
    '  validate [--ci | --server ...]               confere a configuração; --ci recalcula policy e aprovações; --server é o job de CI',
};

/** Palavras que outras ferramentas usam e o comando equivalente daqui. */
const SINONIMOS: Readonly<Record<string, string>> = {
  uninstall: 'remove',
  delete: 'remove',
  rm: 'remove',
  status: 'state',
  hel: 'help',
  upgrade: 'update',
  check: 'doctor',
};

export const AJUDA_CURTA = [
  'ezproof: governança de agentes de IA no seu projeto.',
  '',
  'Uso: ezproof <comando> [--project <pasta>] [--dry-run]',
  '',
  'Comece por aqui:',
  '  setup                 instala tudo de uma vez no projeto atual (init, catálogo oficial, workflow e apply)',
  '  doctor                confere se o projeto está saudável e diz o que fazer se algo faltar',
  '  list                  mostra o que está instalado',
  '  plan                  mostra o que o apply faria, sem gravar nada',
  '  apply                 instala o que a configuração pede',
  '',
  'Trabalho do dia a dia:',
  '  workflow suggest "<pedido>"        sugere o modo do trabalho (light, medium, complex)',
  '  workflow status <item>             onde o item está e qual é o próximo passo',
  '  state                              visão legível de itens, etapas e pendências',
  '  cost                               tokens e custo por agente',
  '',
  'Pacotes, auditoria e empresa:',
  '  add / remove / update / rollback   gerenciam pacotes     validate / scan / quality   conferem conteúdo',
  '  evidence / audit                   trilha para auditor    license / hub / login       recursos de empresa',
  '',
  'Mais ajuda:',
  '  ezproof <comando> --help           explica um comando (ex.: ezproof workflow --help)',
  '  ezproof help --all                 lista completa de comandos e opções',
  '  ezproof --version                  versão instalada',
  '',
].join('\n');

/** Blocos do USO completo, por primeira palavra do comando (linha com 2 espaços + continuações bem indentadas). */
function blocosDoUso(): Map<string, string[]> {
  const blocos = new Map<string, string[]>();
  let atual: string[] | undefined;
  for (const linha of USO.split('\n')) {
    const m = /^ {2}(\S+)/.exec(linha);
    if (m?.[1] !== undefined && !linha.startsWith('   ') && (COMANDOS as readonly string[]).includes(m[1])) {
      atual = blocos.get(m[1]) ?? [];
      blocos.set(m[1], atual);
      atual.push(linha);
    } else if (/^ {20,}\S/.test(linha) && atual !== undefined) {
      atual.push(linha);
    } else {
      atual = undefined;
    }
  }
  return blocos;
}

/** Ajuda de um comando, ou `undefined` se não for um comando conhecido. */
export function ajudaDoComando(comando: string): string | undefined {
  if (!(COMANDOS as readonly string[]).includes(comando)) return undefined;
  const bloco = blocosDoUso().get(comando);
  const corpo =
    DESCRICAO_BASE[comando] ?? bloco?.join('\n') ?? `  ${comando}   (veja a lista completa: ezproof help --all)`;
  return `Uso do comando "${comando}":\n${corpo}\n\nOpção geral: --project <pasta> (raiz do projeto). Opções de cada comando: ezproof help --all\n`;
}

function distancia(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length]![b.length]!;
}

/** Comando mais parecido com o digitado (distância curta ou prefixo), ou `undefined`. */
export function sugerirComando(digitado: string): string | undefined {
  const d = digitado.toLowerCase().slice(0, 40);
  const sinonimo = SINONIMOS[d];
  if (sinonimo !== undefined) return sinonimo;
  if (d.length < 2 || d.startsWith('-')) return undefined;
  let melhor: string | undefined;
  let menor = Number.POSITIVE_INFINITY;
  for (const c of COMANDOS) {
    const n = c.startsWith(d) ? 0 : distancia(d, c);
    if (n < menor) {
      menor = n;
      melhor = c;
    }
  }
  return menor <= Math.max(1, Math.ceil(d.length / 3)) ? melhor : undefined;
}

/** Mensagem para comando inexistente: curta, com sugestão e o caminho para a ajuda. */
export function mensagemComandoDesconhecido(digitado: string): string {
  const s = sugerirComando(digitado);
  const dica = s === undefined ? '' : ` Você quis dizer "ezproof ${s}"?`;
  return `ezproof: comando "${escaparInvisiveis(digitado.slice(0, 60))}" não reconhecido.${dica}\nVeja os comandos com: ezproof --help   (lista completa: ezproof help --all)\n`;
}
