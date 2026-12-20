// Regras do servidor de licenças (ADR-0053): ativar, renovar, desativar, confirmar Pix e liberar o registro.
// Funções sobre os dados em memória; quem grava é o armazém.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { assinarLicenca, chavePublicaDe, type DadosDaLicenca, lerLicenca } from '../core/licenca/licenca.js';
import type { Armazem, Cliente, Dados } from './armazem.js';
import type { ConfigDoServidor, Plano } from './config.js';

const UM_DIA = 86_400_000;
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface Emissor {
  readonly chavePrivadaPem: string;
  readonly config: ConfigDoServidor;
  readonly agora: () => Date;
}

export type Resultado<T> =
  | { readonly ok: true; readonly valor: T }
  | { readonly ok: false; readonly status: number; readonly erro: string };

const recusa = (status: number, erro: string): { ok: false; status: number; erro: string } => ({
  ok: false,
  status,
  erro,
});

export function hashDoCodigo(codigo: string): string {
  return createHash('sha256').update(`ez-ai-account-v1:${codigo.trim()}`).digest('hex');
}

/** Código da conta: 24 letras e números sem ambiguidade (~120 bits), em grupos para ler e digitar. */
export function gerarCodigo(): string {
  const bytes = randomBytes(24);
  const letras = Array.from(bytes, (b) => ALFABETO[b % ALFABETO.length]).join('');
  return `EZ-${letras.match(/.{1,6}/g)?.join('-')}`;
}

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

function planoDe(config: ConfigDoServidor, cliente: Cliente): Plano | undefined {
  return config.planos[cliente.plano];
}

function pagoEm(cliente: Cliente, instante: number): boolean {
  return cliente.pagoAte !== null && Date.parse(cliente.pagoAte) > instante;
}

function ehMaquina(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
}

/** Emite a licença assinada de uma ativação: vale até o fim do período pago, no máximo `validadeDias`. */
function emitir(e: Emissor, cliente: Cliente, plano: Plano, maquina: string, id: string): string {
  const agora = e.agora();
  const teto = agora.getTime() + plano.validadeDias * UM_DIA;
  const expira = Math.min(teto, Date.parse(cliente.pagoAte ?? '0'));
  const dados: DadosDaLicenca = {
    v: 1,
    id,
    cliente: cliente.id,
    plano: cliente.plano,
    recursos: plano.recursos,
    maquina,
    emitidaEm: agora.toISOString(),
    expiraEm: new Date(expira).toISOString(),
    toleranciaDias: plano.toleranciaDias,
    kid: e.config.kid,
  };
  return assinarLicenca(dados, e.chavePrivadaPem);
}

function acharPorCodigo(dados: Dados, codigo: string): Cliente | undefined {
  const h = hashDoCodigo(codigo);
  let achado: Cliente | undefined;
  // Percorre todos (sem sair no primeiro) para o tempo não revelar a posição do cliente.
  for (const c of Object.values(dados.clientes)) if (iguais(c.chaveHash, h)) achado = c;
  return achado;
}

export function ativar(
  armazem: Armazem,
  dados: Dados,
  e: Emissor,
  pedido: { codigo: unknown; maquina: unknown; nome: unknown },
): Resultado<{ licenca: string }> {
  if (
    typeof pedido.codigo !== 'string' ||
    pedido.codigo.length < 8 ||
    pedido.codigo.length > 100 ||
    !ehMaquina(pedido.maquina)
  ) {
    return recusa(400, 'pedido de ativação inválido');
  }
  const cliente = acharPorCodigo(dados, pedido.codigo);
  if (cliente === undefined) {
    armazem.registrar(dados, 'ativacao-recusada', undefined, 'código desconhecido');
    return recusa(403, 'código da conta inválido');
  }
  const plano = planoDe(e.config, cliente);
  if (plano === undefined) return recusa(500, 'plano do cliente não existe na configuração do servidor');
  if (cliente.suspenso) return recusa(402, 'conta suspensa; fale com o suporte');
  if (!pagoEm(cliente, e.agora().getTime())) {
    return recusa(402, 'pagamento pendente: a licença só é emitida com o período pago');
  }
  const existente = cliente.ativacoes[pedido.maquina];
  if (existente === undefined && Object.keys(cliente.ativacoes).length >= plano.maxAtivacoes) {
    armazem.registrar(dados, 'ativacao-recusada', cliente.id, 'limite de máquinas');
    return recusa(
      409,
      `limite de ${plano.maxAtivacoes} máquina(s) do plano; desative uma antes (ez-ai license deactivate) ou peça ao suporte`,
    );
  }
  const agora = e.agora().toISOString();
  const nome = typeof pedido.nome === 'string' ? pedido.nome.slice(0, 100) : '';
  const id = existente?.id ?? randomUUID();
  cliente.ativacoes[pedido.maquina] = { id, nome, ativadaEm: existente?.ativadaEm ?? agora, renovadaEm: agora };
  armazem.registrar(dados, existente ? 'reativacao' : 'ativacao', cliente.id, nome);
  return { ok: true, valor: { licenca: emitir(e, cliente, plano, pedido.maquina, id) } };
}

const publicas = new WeakMap<Emissor, string>();
function chavesDoEmissor(e: Emissor): { kid: string; pem: string }[] {
  let pem = publicas.get(e);
  if (pem === undefined) {
    pem = chavePublicaDe(e.chavePrivadaPem);
    publicas.set(e, pem);
  }
  return [{ kid: e.config.kid, pem }];
}

interface Localizada {
  readonly cliente: Cliente;
  readonly plano: Plano;
  readonly dados: DadosDaLicenca;
}

/** Assinatura, ativação ainda existente e plano: o que vale para qualquer pedido com uma licença. */
function localizar(dados: Dados, e: Emissor, licenca: unknown): Resultado<Localizada> {
  if (typeof licenca !== 'string') return recusa(400, 'licença ausente');
  const lida = lerLicenca(licenca, chavesDoEmissor(e));
  if (!lida.ok) return recusa(403, 'licença inválida');
  const cliente = dados.clientes[lida.dados.cliente];
  const ativacao = cliente?.ativacoes[lida.dados.maquina];
  if (cliente === undefined || ativacao === undefined || ativacao.id !== lida.dados.id) {
    return recusa(403, 'esta licença não está mais ativa (foi desativada ou substituída)');
  }
  const plano = planoDe(e.config, cliente);
  if (plano === undefined) return recusa(500, 'plano do cliente não existe na configuração do servidor');
  return { ok: true, valor: { cliente, plano, dados: lida.dados } };
}

/** A licença já passou do vencimento mais a tolerância: papel dela como senha (registro, desativação) acabou. */
function vencidaDeVez(l: Localizada, e: Emissor): boolean {
  return Date.parse(l.dados.expiraEm) + l.dados.toleranciaDias * UM_DIA < e.agora().getTime();
}

/** Confere uma licença emitida por este servidor e o pagamento. `tolerancia`: aceita até o fim da tolerância. */
function conferir(dados: Dados, e: Emissor, licenca: unknown, tolerancia: boolean): Resultado<Localizada> {
  const l = localizar(dados, e, licenca);
  if (!l.ok) return l;
  const { cliente, plano } = l.valor;
  if (cliente.suspenso) return recusa(402, 'conta suspensa; fale com o suporte');
  const agora = e.agora().getTime();
  const folga = tolerancia ? plano.toleranciaDias * UM_DIA : 0;
  if (cliente.pagoAte === null || Date.parse(cliente.pagoAte) + folga <= agora) {
    return recusa(402, 'pagamento pendente: pague o próximo período e a licença volta a renovar sozinha');
  }
  if (tolerancia && vencidaDeVez(l.valor, e)) return recusa(403, 'licença vencida: renove ou ative de novo');
  return l;
}

export function renovar(armazem: Armazem, dados: Dados, e: Emissor, licenca: unknown): Resultado<{ licenca: string }> {
  // Renovar exige o período pago de verdade (sem tolerância): a tolerância é do lado de quem está sem internet.
  const c = conferir(dados, e, licenca, false);
  if (!c.ok) return c;
  const { cliente, plano, dados: antiga } = c.valor;
  const ativacao = cliente.ativacoes[antiga.maquina];
  if (ativacao) ativacao.renovadaEm = e.agora().toISOString();
  armazem.registrar(dados, 'renovacao', cliente.id);
  return { ok: true, valor: { licenca: emitir(e, cliente, plano, antiga.maquina, antiga.id) } };
}

/** Devolver a vaga vale mesmo sem pagamento em dia, mas não com uma licença vencida de vez (vazada num log, por exemplo). */
export function desativar(armazem: Armazem, dados: Dados, e: Emissor, licenca: unknown): Resultado<{ ok: true }> {
  const l = localizar(dados, e, licenca);
  if (!l.ok) return l;
  if (vencidaDeVez(l.valor, e)) return recusa(403, 'licença vencida: peça ao suporte para liberar a vaga');
  delete l.valor.cliente.ativacoes[l.valor.dados.maquina];
  armazem.registrar(dados, 'desativacao', l.valor.cliente.id);
  return { ok: true, valor: { ok: true } };
}

export interface PixConfirmado {
  readonly txid: string;
  readonly endToEndId: string;
  readonly valor?: string;
}

/** Soma o período a cada Pix de uma cobrança esperada; repetição (mesmo endToEndId) e txid desconhecido não fazem nada. */
export function confirmarPix(
  armazem: Armazem,
  dados: Dados,
  e: Emissor,
  pix: readonly PixConfirmado[],
): { readonly confirmados: number; readonly ignorados: number } {
  let confirmados = 0;
  let ignorados = 0;
  const agora = e.agora();
  for (const p of pix) {
    const cliente = Object.values(dados.clientes).find((c) => Object.hasOwn(c.cobrancas, p.txid));
    const cobranca = cliente?.cobrancas[p.txid];
    if (cliente === undefined || cobranca === undefined) {
      armazem.registrar(dados, 'pix-desconhecido', undefined, p.txid);
      ignorados++;
      continue;
    }
    if (cobranca.pagaEm !== undefined) {
      ignorados++;
      continue;
    }
    if (
      cobranca.valor !== undefined &&
      (p.valor === undefined || !Number.isFinite(Number(p.valor)) || Number(p.valor) < Number(cobranca.valor))
    ) {
      armazem.registrar(dados, 'pix-valor-menor', cliente.id, p.txid);
      ignorados++;
      continue;
    }
    cobranca.pagaEm = agora.toISOString();
    cobranca.endToEndId = p.endToEndId;
    const base = Math.max(agora.getTime(), cliente.pagoAte === null ? 0 : Date.parse(cliente.pagoAte));
    cliente.pagoAte = new Date(base + e.config.efi.periodoDias * UM_DIA).toISOString();
    armazem.registrar(dados, 'pagamento', cliente.id, p.txid);
    confirmados++;
  }
  return { confirmados, ignorados };
}

/** Acesso ao registro de pacotes: a licença do cliente, ainda ativa e paga (com a tolerância do plano). */
export function autorizarRegistro(dados: Dados, e: Emissor, licenca: string): Resultado<Cliente> {
  const c = conferir(dados, e, licenca, true);
  return c.ok ? { ok: true, valor: c.valor.cliente } : c;
}

export function novoCliente(
  armazem: Armazem,
  dados: Dados,
  e: Emissor,
  o: { nome: string; plano: string; email?: string },
): { cliente: Cliente; codigo: string } {
  if (e.config.planos[o.plano] === undefined) throw new Error(`plano "${o.plano}" não existe na configuração`);
  const codigo = gerarCodigo();
  const id = `c_${randomBytes(6).toString('hex')}`;
  const cliente: Cliente = {
    id,
    nome: o.nome,
    ...(o.email ? { email: o.email } : {}),
    plano: o.plano,
    chaveHash: hashDoCodigo(codigo),
    criadoEm: e.agora().toISOString(),
    pagoAte: null,
    suspenso: false,
    ativacoes: {},
    cobrancas: {},
  };
  dados.clientes[id] = cliente;
  armazem.registrar(dados, 'cliente-criado', id, o.nome);
  return { cliente, codigo };
}
