// `validate --server` (ADR-0028): o gate do job de CI. Roda o `validate --ci` e compara com a branch base:
// aprovadores, policy do projeto, config e lockfile mudados exigem review de aprovador da BASE; os checks do CI
// são conferidos na API do provedor em vez do log local (que o agente escreve).

import { CAMINHO_DO_DESTINO_DO_HUB } from '../auditoria/ficha.js';
import { assinanteEstavel } from '../assinatura/assinatura.js';
import { NIVEIS_DE_CONFIANCA } from '../configuracao/confianca.js';
import { validarConfiguracao } from '../configuracao/configuracao.js';
import { validarLockfile } from '../lockfile/lockfile.js';
import { aprovadoresDosPapeis, CAMINHO_DOS_PAPEIS, validarPapeis } from '../papeis/papeis.js';
import type { LeitorDaBase, ProvedorDoPr } from '../portas/index.js';
import { escaparInvisiveis } from '../seguranca/caminhos.js';
import { conferirNoServidor } from '../servidor/conferir.js';
import { CAMINHO_DA_POLICY_DE_MCP } from '../policy/mcp-parametros.js';
import { afrouxamentosDoWorkflow } from '../workflow/afrouxamento.js';
import { CAMINHO_DO_WORKFLOW, validarConfiguracaoDoWorkflow } from '../workflow/configuracao.js';
import { WORKFLOW_PADRAO } from '../workflow/motor.js';
import {
  CAMINHO_DA_CONFIGURACAO,
  CAMINHO_DO_LOCKFILE,
  type Contexto,
  carregarConfiguracao,
  carregarLockfile,
  type ResultadoDoComando,
} from './base.js';
import { validar } from './leitura.js';

const e = escaparInvisiveis;
export const CAMINHO_DA_POLICY_DO_PROJETO = '.harness/policy.json';

/**
 * Quem controla o próprio job e os gates: mudar um deles no PR exige review de aprovador (T4, ADR-0028). O workflow
 * (`.harness/workflow.json`) liga e desliga etapas e saídas exigidas; a policy de MCP restringe parâmetros. Qualquer
 * mudança neles conta (M1, ADR-0048), salvo o workflow legível dos dois lados, comparado pelo significado: só afrouxar
 * exige review (ADR-0050).
 */
// Caminhos dos arquivos dos recursos de empresa (o código que os lê vive em @ezproof/empresa, ADR-0054).
const CAMINHO_DAS_CHAVES = '.harness/approver-keys.json';

export const ARQUIVOS_DE_ENFORCEMENT = [
  '.github/workflows/aprovacao.yml',
  '.github/CODEOWNERS',
  CAMINHO_DO_WORKFLOW,
  CAMINHO_DA_POLICY_DE_MCP,
  // ADR-0051: para onde a auditoria vai e quais chaves aprovam G1/G3; mudar qualquer um exige review.
  CAMINHO_DO_DESTINO_DO_HUB,
  CAMINHO_DAS_CHAVES,
] as const;

/** Uma leitura só (AGENTS.md: sem checar e depois usar); ausente = `undefined`. */
const lerOuUndefined = (ctx: Contexto, caminho: string): Promise<string | undefined> =>
  ctx.arquivos.read(caminho).catch(() => undefined);

/** `undefined` = sem arquivo (nada a somar); `null` = arquivo inválido (já registrado em `problemas`). */
async function aprovadoresPorPapeis(
  texto: string | undefined,
  de: 'head' | 'base',
  problemas: string[],
): Promise<string[] | null> {
  if (texto === undefined) return [];
  const r = validarPapeis(texto);
  if (r.ok) return aprovadoresDosPapeis(r.valor);
  problemas.push(
    `${CAMINHO_DOS_PAPEIS} da ${de} é inválido (${r.erros[0]?.mensagem ?? 'formato'}); o job falha fechado.`,
  );
  return null;
}

export interface OpcoesDoServidor {
  readonly base: LeitorDaBase;
  readonly pr: ProvedorDoPr;
  readonly requireEvidence: boolean;
  /** Nomes dos check runs do CI que precisam ter terminado com sucesso no SHA da head. */
  readonly checksExigidos: readonly string[];
}

export async function validarNoServidor(ctx: Contexto, opcoes: OpcoesDoServidor): Promise<ResultadoDoComando> {
  const local = await validar(ctx, { ci: true, server: true });
  const problemas = [...local.erros];
  const saida = [...local.output];
  const config = await carregarConfiguracao(ctx.arquivos);
  const lock = await carregarLockfile(ctx.arquivos);
  if (!config.ok || !lock.ok) return { code: 1, output: saida, erros: problemas };

  const textoConfigBase = await opcoes.base.read(CAMINHO_DA_CONFIGURACAO);
  const textoLockBase = await opcoes.base.read(CAMINHO_DO_LOCKFILE);
  const configBase = textoConfigBase === undefined ? undefined : validarConfiguracao(textoConfigBase);
  const lockBase = textoLockBase === undefined ? undefined : validarLockfile(textoLockBase);
  // Base ilegível falha fechado: sem ela o job não sabe o que mudou.
  if (configBase && !configBase.ok)
    problemas.push(`${CAMINHO_DA_CONFIGURACAO} da base é inválido; o job falha fechado.`);
  if (lockBase && !lockBase.ok) problemas.push(`${CAMINHO_DO_LOCKFILE} da base é inválido; o job falha fechado.`);
  if ((configBase && !configBase.ok) || (lockBase && !lockBase.ok)) return { code: 1, output: saida, erros: problemas };
  const cBase = configBase?.ok ? configBase.valor : undefined;
  // Papéis (ADR-0035): mantenedor e aprovador valem como `aprovadores`. A base manda; arquivo ilegível falha fechado.
  const papeisHead = await aprovadoresPorPapeis(await lerOuUndefined(ctx, CAMINHO_DOS_PAPEIS), 'head', problemas);
  const papeisBase = await aprovadoresPorPapeis(await opcoes.base.read(CAMINHO_DOS_PAPEIS), 'base', problemas);
  if (papeisHead === null || papeisBase === null) return { code: 1, output: saida, erros: problemas };
  const aprovadoresHead = [...new Set([...config.valor.approvers, ...papeisHead])];
  const aprovadoresBase = [...new Set([...(cBase?.approvers ?? []), ...papeisBase])];
  const lBase = lockBase?.ok ? lockBase.valor : undefined;

  const motivosDaConfig: string[] = [];
  if (cBase) {
    for (const o of config.valor.allowedSources) {
      if (!cBase.allowedSources.includes(o)) motivosDaConfig.push(`origem permitida acrescentada: ${o}`);
    }
    if (JSON.stringify([...cBase.environments].sort()) !== JSON.stringify([...config.valor.environments].sort())) {
      motivosDaConfig.push('ambientes alterados em relação à base');
    }
    const piso = (n: string | undefined) => (n === undefined ? -1 : NIVEIS_DE_CONFIANCA.indexOf(n as never));
    if (piso(config.valor.minTrust) < piso(cBase.minTrust)) {
      motivosDaConfig.push('minTrust removida ou reduzida em relação à base');
    }
    if (cBase.organizationPolicy !== config.valor.organizationPolicy) {
      motivosDaConfig.push('organizationPolicy alterada ou removida em relação à base');
    }
    // Hosts e raízes de confiança (ADR-0050): acrescentar ou mudar amplia quem pode publicar ou assinar.
    for (const h of config.valor.trustedHosts) {
      if (!cBase.trustedHosts.some((b) => JSON.stringify(b) === JSON.stringify(h))) {
        motivosDaConfig.push(`host confiável acrescentado ou alterado: ${h.host}`);
      }
    }
    for (const r of config.valor.trustRoots) {
      const antes = cBase.trustRoots.find((b) => b.name === r.name);
      const conteudo = await lerOuUndefined(ctx, r.file);
      if (!antes || JSON.stringify(antes) !== JSON.stringify(r) || (await opcoes.base.read(r.file)) !== conteudo) {
        motivosDaConfig.push(`raiz de confiança acrescentada ou alterada: ${r.name}`);
      }
    }
    if (config.valor.publicSigstore && !cBase.publicSigstore) {
      motivosDaConfig.push('Sigstore público religado em relação à base');
    }
    if (JSON.stringify(config.valor.catalog ?? null) !== JSON.stringify(cBase.catalog ?? null)) {
      motivosDaConfig.push('catálogo alterado em relação à base');
    }
  }
  // Assinatura travada na base que some ou muda na head afrouxa a proteção contra downgrade (ADR-0035).
  for (const antes of lBase?.packages ?? []) {
    if (!antes.signature) continue;
    const agora = lock.valor.packages.find((p) => p.name === antes.name);
    if (agora && (!agora.signature || assinanteEstavel(agora.signature) !== assinanteEstavel(antes.signature))) {
      motivosDaConfig.push(`${antes.name}: assinatura travada na base removida ou trocada`);
    }
  }
  const pr = await opcoes.pr.data(aprovadoresBase.filter((a) => a.startsWith('@')));
  const checkRuns = opcoes.requireEvidence && pr ? await opcoes.pr.checkRuns(pr.shaDaHead) : [];
  const enforcementHead: Record<string, string | undefined> = Object.fromEntries(
    await Promise.all(ARQUIVOS_DE_ENFORCEMENT.map(async (c) => [c, await lerOuUndefined(ctx, c)] as const)),
  );
  const enforcementBase: Record<string, string | undefined> = Object.fromEntries(
    await Promise.all(ARQUIVOS_DE_ENFORCEMENT.map(async (c) => [c, await opcoes.base.read(c)] as const)),
  );
  // workflow.json pelo significado (ADR-0050): endurecer passa; afrouxar exige review, com o motivo campo a campo.
  // Se um dos lados não é legível, continua valendo a regra do ADR-0048 (qualquer mudança exige review).
  const wfHead = enforcementHead[CAMINHO_DO_WORKFLOW];
  const wfBase = enforcementBase[CAMINHO_DO_WORKFLOW];
  if (wfHead !== wfBase) {
    const lerWf = (t: string | undefined) =>
      t === undefined ? { ok: true as const, valor: WORKFLOW_PADRAO } : validarConfiguracaoDoWorkflow(t);
    const h = lerWf(wfHead);
    const b = lerWf(wfBase);
    if (h.ok && b.ok) {
      const afrouxou = afrouxamentosDoWorkflow(b.valor, h.valor);
      for (const motivo of afrouxou) motivosDaConfig.push(`${CAMINHO_DO_WORKFLOW} afrouxado: ${motivo}`);
      if (afrouxou.length === 0)
        saida.push(`${CAMINHO_DO_WORKFLOW} mudou sem afrouxar (igual ou mais rígido): não exige review.`);
      enforcementBase[CAMINHO_DO_WORKFLOW] = wfHead;
    }
  }
  const r = conferirNoServidor({
    aprovadoresHead,
    aprovadoresBase,
    aprovacoesHead: lock.valor.packages.flatMap((p) => p.ownApprovals),
    aprovacoesBase: lBase?.packages.flatMap((p) => p.ownApprovals) ?? [],
    policyHead: await lerOuUndefined(ctx, CAMINHO_DA_POLICY_DO_PROJETO),
    policyBase: await opcoes.base.read(CAMINHO_DA_POLICY_DO_PROJETO),
    arquivosDeEnforcementHead: enforcementHead,
    arquivosDeEnforcementBase: enforcementBase,
    motivosDaConfig,
    baseExiste: cBase !== undefined,
    pr,
    requireEvidence: opcoes.requireEvidence,
    checksExigidos: opcoes.checksExigidos,
    checkRuns,
  });
  if (opcoes.requireEvidence && !pr)
    problemas.push('evidências: sem PR associado, não há SHA da head para conferir o CI.');
  problemas.push(...r.problemas);
  saida.push(...r.informacoes, ...r.avisos.map((a) => `aviso: ${e(a)}`));
  return { code: problemas.length > 0 ? 1 : 0, output: saida, erros: problemas };
}
