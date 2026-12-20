// Comandos da aprovação com chave externa (ADR-0051): `approver enroll` cadastra a chave física ou passkey do celular
// de uma pessoa; `workflow step ... --with-key` pede a assinatura dela para um G1/G3; `audit approvals` reconfere
// offline cada gate do log. O navegador é falado por uma porta (a página local), então tudo aqui é testável.
import { randomBytes } from 'node:crypto';
import {
  CAMINHO_DAS_CHAVES,
  type ChavesDeAprovadores,
  conferirAssinaturaDoGate,
  conferirCadastro,
  desafioDoGate,
  type RespostaDaAssinatura,
  type RespostaDoCadastro,
  reconferirGate,
  serializarChaves,
  validarChaves,
} from '../aprovacao/chave-externa.js';
import type { DadosDeEtapa } from '../auditoria/evento.js';
import { lerAuditoria } from '../auditoria/registro.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { estadoDoItem } from '../workflow/motor.js';
import { RECUSA_DE_AGENTE } from './auditoria.js';
import { type Contexto, formatarErros, lerSeExiste, passoAPasso, type ResultadoDoComando } from './base.js';
import { carregarConfiguracaoDoWorkflow, type OpcoesDeEtapa, registrarEtapa } from './workflow.js';

/** O que a página local pede ao navegador. A resposta volta crua (JSON do navegador) e é conferida aqui. */
export type PedidoDeChave =
  | {
      readonly tipo: 'cadastrar';
      readonly challenge: string;
      readonly usuario: string;
      readonly titulo: string;
      readonly linhas: readonly string[];
    }
  | {
      readonly tipo: 'assinar';
      readonly challenge: string;
      readonly credenciais: readonly string[];
      readonly titulo: string;
      readonly linhas: readonly string[];
    };

/** Porta: abre a página local, espera a pessoa usar a chave e devolve o JSON enviado pelo navegador. */
export type PedirChaveExterna = (p: PedidoDeChave) => Promise<unknown>;

const falha = (...erros: string[]): ResultadoDoComando => ({ code: 1, output: [], erros });
const t = escaparInvisiveis;
const motivo = (e: unknown): string => t(e instanceof Error ? e.message : String(e));

async function carregarChaves(
  ctx: Contexto,
): Promise<{ ok: true; chaves: ChavesDeAprovadores; existia: boolean } | { ok: false; erros: string[] }> {
  const texto = await lerSeExiste(ctx.arquivos, CAMINHO_DAS_CHAVES);
  if (texto === undefined) return { ok: true, chaves: { keysVersion: 0, keys: [] }, existia: false };
  const r = validarChaves(texto);
  return r.ok
    ? { ok: true, chaves: r.valor, existia: true }
    : { ok: false, erros: formatarErros(CAMINHO_DAS_CHAVES, r.erros) };
}

export interface OpcoesDoCadastro {
  readonly id: string;
  readonly owner: string;
  readonly dryRun: boolean;
}

export async function cadastrarChave(
  ctx: Contexto,
  o: OpcoesDoCadastro,
  pedir: PedirChaveExterna | undefined,
): Promise<ResultadoDoComando> {
  if (ctx.tipoDeAtor === 'agent') return falha(RECUSA_DE_AGENTE);
  const atual = await carregarChaves(ctx);
  if (!atual.ok) return falha(...atual.erros);
  if (atual.chaves.keys.some((k) => k.id === o.id)) return falha(`já existe uma chave com o id "${t(o.id)}"`);
  if (o.dryRun) return { code: 0, output: [`dry-run: cadastraria a chave "${t(o.id)}" de ${t(o.owner)}.`], erros: [] };
  if (pedir === undefined) return falha('o cadastro precisa de um navegador nesta máquina; nada foi gravado.');
  const desafio = randomBytes(32).toString('base64url');
  let chave: ReturnType<typeof conferirCadastro>;
  try {
    const resposta = (await pedir({
      tipo: 'cadastrar',
      challenge: desafio,
      usuario: o.owner,
      titulo: `Cadastrar chave de aprovador: ${o.id}`,
      linhas: [`Pessoa: ${o.owner}`, 'Use a chave física ou o celular. O ez-ai guarda só a chave pública.'],
    })) as RespostaDoCadastro;
    chave = conferirCadastro(resposta, desafio, o.id, o.owner, ctx.relogio.agora());
  } catch (e: unknown) {
    return falha(`cadastro não concluído: ${motivo(e)}; nada foi gravado.`);
  }
  if (atual.chaves.keys.some((k) => k.credentialId === chave.credentialId))
    return falha('esta chave já está cadastrada com outro id.');
  const novo: ChavesDeAprovadores = { keysVersion: 0, keys: [...atual.chaves.keys, chave] };
  await ctx.arquivos.gravar(CAMINHO_DAS_CHAVES, serializarChaves(novo));
  return {
    code: 0,
    output: [
      `Chave "${t(chave.id)}" de ${t(chave.owner)} cadastrada em ${CAMINHO_DAS_CHAVES} (${novo.keys.length} no total).`,
      passoAPasso(
        ctx.arquivos.raiz,
        [
          `git add ${CAMINHO_DAS_CHAVES}`,
          `git commit -m "chore(approval): cadastra a chave ${chave.id}"`,
          'git push e abra o PR',
        ],
        'um aprovador revisa o PR (o job de servidor exige review para mudança neste arquivo); depois do merge, a chave vale',
      ),
    ],
    erros: [],
  };
}

const SIGNIFICADO: Record<string, string> = {
  G1: 'aprovar o PLANO (libera a implementação)',
  G3: 'aprovar a ENTREGA final (libera o encerramento)',
};

/** `workflow step <item> G1|G3 <resultado> --with-key`: grava o gate só com a assinatura da chave da pessoa. */
export async function aprovarComChave(
  ctx: Contexto,
  o: OpcoesDeEtapa,
  pedir: PedirChaveExterna | undefined,
): Promise<ResultadoDoComando> {
  if (o.step !== 'G1' && o.step !== 'G3') return falha('--with-key vale só para G1 e G3.');
  if (o.result === 'requested') return falha('--with-key assina a decisão; o pedido (requested) não precisa de chave.');
  const chaves = await carregarChaves(ctx);
  if (!chaves.ok) return falha(...chaves.erros);
  if (chaves.chaves.keys.length === 0) {
    return falha(
      `nenhuma chave de aprovador cadastrada em ${CAMINHO_DAS_CHAVES}.\n${passoAPasso(ctx.arquivos.raiz, ['ez-ai approver enroll --id <seu-id> --owner <seu-e-mail>'], 'o navegador pede a chave física ou o celular; depois faça o PR do arquivo')}`,
    );
  }
  const cfg = await carregarConfiguracaoDoWorkflow(ctx);
  if (!cfg.ok) return falha(...cfg.erros);
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return falha(t(lido.mensagem));
  const estado = estadoDoItem(lido.eventos, o.item, cfg.cfg);
  if (!estado.permitidas.includes(o.step as never)) {
    return falha(
      `${t(o.item)}: ${o.step} não é a próxima etapa (agora cabe: ${estado.permitidas.join(' ou ') || 'nenhuma'}).`,
    );
  }
  if (pedir === undefined)
    return falha('a aprovação com chave precisa de um navegador nesta máquina; nada foi gravado.');
  const cabeca = lido.eventos.at(-1)?.hash ?? lido.ancora?.hash ?? null;
  const desafio = desafioDoGate(cabeca, o.item, o.step, o.result);
  let assinatura: ReturnType<typeof conferirAssinaturaDoGate>;
  try {
    const resposta = (await pedir({
      tipo: 'assinar',
      challenge: desafio,
      credenciais: chaves.chaves.keys.map((k) => k.credentialId),
      titulo: `${o.step} ${o.result}: ${o.item}`,
      linhas: [
        `Isto é ${SIGNIFICADO[o.step]}.`,
        `Projeto: ${ctx.arquivos.raiz}`,
        `Último evento do log: ${cabeca?.slice(0, 12) ?? 'nenhum'}. Modo: ${estado.modo}.`,
        'Use a chave só se foi você quem pediu esta aprovação.',
      ],
    })) as RespostaDaAssinatura;
    assinatura = conferirAssinaturaDoGate(resposta, desafio, chaves.chaves);
  } catch (e: unknown) {
    return falha(`a assinatura não foi aceita: ${motivo(e)}; nada foi gravado.`);
  }
  const r = await registrarEtapa(
    { ...ctx, tipoDeAtor: 'human' },
    { ...o, canal: 'webauthn', assinatura: { dados: assinatura, cabeca } },
  );
  return r.code === 0
    ? { ...r, output: [`assinado com a chave "${t(assinatura.keyId)}" de ${t(assinatura.owner)}`, ...r.output] }
    : r;
}

/** `audit approvals`: lista cada G1/G3 do log com o canal e reconfere offline as assinaturas de chave. */
export async function conferirAprovacoes(ctx: Contexto, chavesConfiaveis?: string): Promise<ResultadoDoComando> {
  // Com --keys (por exemplo o approver-keys.json do hub), confere contra chaves fora do alcance do agente; sem ele,
  // usa o arquivo do projeto, que na máquina do dev é autodeclarado até o merge.
  let chaves: Awaited<ReturnType<typeof carregarChaves>>;
  if (chavesConfiaveis !== undefined) {
    const r = validarChaves(chavesConfiaveis);
    chaves = r.ok
      ? { ok: true, chaves: r.valor, existia: true }
      : { ok: false, erros: formatarErros('--keys', r.erros) };
  } else chaves = await carregarChaves(ctx);
  if (!chaves.ok) return falha(...chaves.erros);
  const lido = await lerAuditoria(ctx.arquivos);
  if (!lido.ok) return falha(t(lido.mensagem));
  const cfg = await carregarConfiguracaoDoWorkflow(ctx);
  const exige = cfg.ok && cfg.cfg.approval?.requireKey === true;
  const linhas: string[] = [];
  const problemas: string[] = [];
  let total = 0;
  for (const e of lido.eventos) {
    if (e.type !== 'step') continue;
    const d = e.data as unknown as DadosDeEtapa;
    if ((d.step !== 'G1' && d.step !== 'G3') || e.result === 'requested') continue;
    total++;
    const canal = d.channel ?? 'sem-canal';
    let situacao = '';
    if (canal === 'webauthn') {
      const r = reconferirGate(d, e.previous, e.result, chaves.chaves);
      situacao = r.ok
        ? `assinatura confere (chave ${t(r.keyId)} de ${t(r.owner)})`
        : `ASSINATURA NÃO CONFERE: ${t(r.motivo)}`;
      if (!r.ok) problemas.push(`seq ${e.seq} (${t(d.item)} ${d.step}): ${t(r.motivo)}`);
    } else situacao = 'sem chave externa';
    linhas.push(
      `seq ${e.seq} ${e.at} ${t(d.item)} ${d.step} ${e.result} por ${t(e.actor.id)} via ${canal}: ${situacao}`,
    );
  }
  if (total === 0) linhas.push('nenhuma decisão de G1/G3 no log.');
  if (exige) linhas.push('approval.requireKey ligado: G1/G3 novos só entram com chave externa.');
  if (chavesConfiaveis === undefined && total > 0)
    linhas.push(
      `conferido contra ${CAMINHO_DAS_CHAVES} desta pasta; para a conferência que vale, use --keys com o approver-keys.json do hub (ou "ez-ai hub verify" no hub).`,
    );
  return {
    code: problemas.length > 0 ? 1 : 0,
    output: linhas,
    erros:
      problemas.length > 0 ? ['Aprovações com assinatura que não confere:', ...problemas.map((p) => `  - ${p}`)] : [],
  };
}
