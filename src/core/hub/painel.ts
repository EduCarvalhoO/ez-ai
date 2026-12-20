// Painel da empresa (ADR-0051): uma página HTML única, sem JavaScript e sem recurso externo, gerada do hub de
// auditoria já conferido. Mostra o que a liderança e o auditor perguntam primeiro: quem fez o quê, em qual
// repositório, quem aprovou e por qual canal, o que a policy barrou, quanto custou, e se o hub está íntegro.
// Puro: recebe as correntes lidas e devolve o texto. Todo texto vindo do hub é escapado (entrada não confiável).
import type { DadosDeEtapa, EventoDeAuditoria } from '../auditoria/evento.js';
import { formatarUsd, resumirConsumoPorAgente } from '../telemetria/consumo.js';
import { montarEvidenciaDaEmpresa } from './evidencia-da-empresa.js';
import type { CorrenteDoHub, Hub } from './hub.js';

export interface ReciboDoServidor {
  readonly repository: string;
  readonly chain: string;
  readonly package: string;
  readonly identity: { readonly method: string; readonly subject: string; readonly email?: string };
}

export interface EntradaDoPainel {
  readonly hub: Hub;
  readonly correntes: readonly CorrenteDoHub[];
  readonly problemas: readonly string[];
  readonly avisos: readonly string[];
  readonly geradoEm: string;
  readonly harness: string;
  /** Recibos do servidor do hub (quem enviou, atestado por OIDC ou token); ausente no hub em Git ou S3. */
  readonly recibos?: readonly ReciboDoServidor[];
  /** Gates assinados conferidos contra as chaves do hub, por `repo/corrente/seq`; ausente = não conferidos. */
  readonly gatesAssinados?: ReadonlyMap<string, boolean>;
}

export interface ResumoDoPainel {
  readonly repositorios: number;
  readonly correntes: number;
  readonly eventos: number;
  readonly pessoas: number;
  readonly gates: { readonly total: number; readonly porCanal: Readonly<Record<string, number>> };
  readonly bloqueios: number;
  readonly custoMicroUsd: number;
  readonly integro: boolean;
}

const esc = (v: unknown): string =>
  String(v).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

const inteiro = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.trunc(v) : 0);

function tabela(
  cabecalho: readonly string[],
  linhas: readonly (readonly unknown[])[],
  vazio = 'nada no período',
): string {
  if (linhas.length === 0) return `<p class="vazio">${esc(vazio)}</p>`;
  return `<table><thead><tr>${cabecalho.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${linhas
    .map((l) => `<tr>${l.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

const CSS = `
:root{--azul:#1565c0;--azul-claro:#e3f2fd;--texto:#0b2545;--borda:#cfd8e3;--erro:#b71c1c;--ok:#1b5e20}
*{box-sizing:border-box}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;color:var(--texto);background:#f7fafd}
header{background:linear-gradient(120deg,#0d47a1,#42a5f5);color:#fff;padding:24px 32px}
header h1{margin:0 0 4px;font-size:1.5rem}header p{margin:0;opacity:.9}
main{max-width:1200px;margin:0 auto;padding:24px 32px}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:24px}
.kpi{background:#fff;border:1px solid var(--borda);border-radius:10px;padding:14px}
.kpi b{display:block;font-size:1.6rem;color:var(--azul)}.kpi span{font-size:.85rem}
section{background:#fff;border:1px solid var(--borda);border-radius:10px;padding:16px 20px;margin-bottom:20px}
h2{font-size:1.1rem;margin:0 0 12px;color:var(--azul)}
table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--borda)}
th{background:var(--azul-claro)}.vazio{color:#607d8b;margin:0}
.alerta{border-color:var(--erro);background:#ffebee}.alerta h2{color:var(--erro)}.ok{color:var(--ok);font-weight:600}
footer{font-size:.8rem;color:#607d8b;padding:0 32px 32px;max-width:1200px;margin:0 auto}
`;

/** Monta o painel. Devolve o HTML e o resumo (o mesmo que a página mostra no topo). */
export function montarPainel(e: EntradaDoPainel): { readonly html: string; readonly resumo: ResumoDoPainel } {
  const eventos: { repo: string; chain: string; ev: EventoDeAuditoria }[] = e.correntes.flatMap((c) =>
    c.pacotes.flatMap((p) => p.eventos.map((ev) => ({ repo: c.repository, chain: c.chain, ev }))),
  );
  const { relatorio } = montarEvidenciaDaEmpresa({
    hub: e.hub,
    correntes: e.correntes,
    geradoEm: e.geradoEm,
    harness: e.harness,
  });
  // Pessoas: atores humanos; agentes e CI aparecem só no custo e nas etapas.
  const porPessoa = new Map<string, { eventos: number; gates: number; repos: Set<string>; ultimo: string }>();
  const gates: {
    at: string;
    repo: string;
    item: string;
    step: string;
    result: string;
    ator: string;
    canal: string;
    dono: string;
    chave: string;
  }[] = [];
  const porCanal: Record<string, number> = {};
  const porMes = new Map<string, { custo: number; entrada: number; saida: number; etapas: number }>();
  for (const { repo, chain, ev } of eventos) {
    if (ev.actor.type === 'human') {
      const p = porPessoa.get(ev.actor.id) ?? { eventos: 0, gates: 0, repos: new Set<string>(), ultimo: '' };
      p.eventos++;
      p.repos.add(repo);
      if (ev.at > p.ultimo) p.ultimo = ev.at;
      porPessoa.set(ev.actor.id, p);
    }
    if (ev.type !== 'step') continue;
    const d = ev.data as unknown as DadosDeEtapa;
    if ((d.step === 'G1' || d.step === 'G3') && ev.result !== 'requested') {
      const canal = d.channel ?? 'sem-canal';
      porCanal[canal] = (porCanal[canal] ?? 0) + 1;
      const p = porPessoa.get(ev.actor.id);
      if (p) p.gates++;
      gates.push({
        at: ev.at,
        repo,
        item: d.item,
        step: d.step,
        result: ev.result,
        ator: ev.actor.id,
        canal,
        dono: d.keyApproval?.owner ?? '',
        // O dono da chave só vale depois de conferido contra as chaves do hub (fora da máquina do dev).
        chave:
          canal !== 'webauthn'
            ? '-'
            : e.gatesAssinados?.get(`${repo}/${chain}/${ev.seq}`) === true
              ? 'confere'
              : e.gatesAssinados?.get(`${repo}/${chain}/${ev.seq}`) === false
                ? 'NÃO CONFERE'
                : 'não conferida (hub sem approver-keys.json)',
      });
    }
    const u = d.usage as Record<string, unknown> | undefined;
    const mes = ev.at.slice(0, 7);
    const m = porMes.get(mes) ?? { custo: 0, entrada: 0, saida: 0, etapas: 0 };
    m.etapas++;
    if (u && u.source !== 'unavailable') {
      m.custo += inteiro(u.costMicroUsd);
      m.entrada += inteiro(u.inputTokens);
      m.saida += inteiro(u.outputTokens);
    }
    porMes.set(mes, m);
  }
  const agentes = resumirConsumoPorAgente(eventos.map((x) => x.ev));
  const custo = agentes.reduce((s, a) => s + a.costMicroUsd, 0);
  const resumo: ResumoDoPainel = {
    repositorios: e.hub.repositories.length,
    correntes: e.correntes.length,
    eventos: eventos.length,
    pessoas: porPessoa.size,
    gates: { total: gates.length, porCanal },
    bloqueios: relatorio.totals.blocked,
    custoMicroUsd: custo,
    integro: e.problemas.length === 0,
  };
  const recibosPorPacote = new Map((e.recibos ?? []).map((r) => [`${r.repository}/${r.chain}/${r.package}`, r]));
  const linhasDasCorrentes = e.correntes.map((c) => {
    const ultimo = c.pacotes.at(-1);
    const recibo = ultimo ? recibosPorPacote.get(`${c.repository}/${c.chain}/${ultimo.pasta}`) : undefined;
    return [
      c.repository,
      c.chain,
      c.pacotes.length,
      c.pacotes.reduce((s, p) => s + p.eventos.length, 0),
      ultimo?.manifesto.shippedAt ?? '-',
      recibo
        ? `${recibo.identity.email ?? recibo.identity.subject} (${recibo.identity.method})`
        : `${ultimo?.manifesto.shippedBy.id ?? '-'} (autodeclarado)`,
      c.problemas.length === 0 ? 'íntegra' : 'COM PROBLEMA',
    ];
  });
  const canais = Object.entries(porCanal)
    .sort()
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');
  const kpi = (valor: unknown, rotulo: string) =>
    `<div class="kpi"><b>${esc(valor)}</b><span>${esc(rotulo)}</span></div>`;
  const integridade =
    e.problemas.length === 0
      ? `<section><h2>Integridade do hub</h2><p class="ok">Todos os pacotes conferem: hashes e continuidade de cada corrente.</p>${
          e.avisos.length > 0 ? `<ul>${e.avisos.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''
        }</section>`
      : `<section class="alerta"><h2>O hub NÃO confere</h2><p>Os números abaixo cobrem só o que foi lido até o problema. Investigue antes de usar como evidência.</p><ul>${e.problemas
          .map((p) => `<li>${esc(p)}</li>`)
          .join('')}</ul></section>`;
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>ez-ai: painel da empresa ${esc(e.hub.name)}</title><style>${CSS}</style></head><body>
<header><h1>Painel de governança de IA: ${esc(e.hub.name)}</h1><p>Gerado em ${esc(e.geradoEm)} pelo ez-ai ${esc(e.harness)} a partir do hub de auditoria.</p></header>
<main>
<div class="kpis">${kpi(resumo.repositorios, 'repositórios cadastrados')}${kpi(resumo.correntes, 'correntes (dev × repositório)')}${kpi(resumo.eventos, 'eventos de auditoria')}${kpi(resumo.pessoas, 'pessoas')}${kpi(resumo.gates.total, 'decisões G1/G3')}${kpi(resumo.bloqueios, 'bloqueios da policy')}${kpi(formatarUsd(custo), 'custo medido de IA')}</div>
${integridade}
<section><h2>Repositórios e correntes</h2>${tabela(['Repositório', 'Corrente', 'Pacotes', 'Eventos', 'Último envio', 'Enviado por', 'Situação'], linhasDasCorrentes, 'nenhum pacote enviado ainda')}
${relatorio.withoutEvents.length > 0 ? `<p>Sem nenhum evento: ${esc(relatorio.withoutEvents.join(', '))}</p>` : ''}</section>
<section><h2>Pessoas</h2>${tabela(
    ['Pessoa', 'Eventos', 'Decisões G1/G3', 'Repositórios', 'Última atividade'],
    [...porPessoa.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, p]) => [id, p.eventos, p.gates, [...p.repos].sort().join(', '), p.ultimo]),
  )}</section>
<section><h2>Aprovações G1 e G3</h2><p>Por canal: ${esc(canais || 'nenhuma')}. "webauthn" = assinada com chave física ou celular; a coluna "Assinatura no hub" confere contra o approver-keys.json do hub.</p>${tabela(
    ['Quando', 'Repositório', 'Item', 'Gate', 'Resultado', 'Quem', 'Canal', 'Dono da chave', 'Assinatura no hub'],
    [...gates]
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 100)
      .map((g) => [g.at, g.repo, g.item, g.step, g.result, g.ator, g.canal, g.dono || '-', g.chave]),
  )}</section>
<section><h2>Custo de IA por mês</h2>${tabela(
    ['Mês', 'Etapas', 'Tokens de entrada', 'Tokens de saída', 'Custo'],
    [...porMes.entries()].sort().map(([mes, m]) => [mes, m.etapas, m.entrada, m.saida, formatarUsd(m.custo)]),
  )}</section>
<section><h2>Custo de IA por agente</h2>${tabela(
    ['Agente', 'Etapas', 'Com medida', 'Entrada', 'Saída', 'Custo', 'Modelos'],
    agentes.map((a) => [
      a.agent,
      a.etapas,
      a.etapasComMedida,
      a.inputTokens,
      a.outputTokens,
      formatarUsd(a.costMicroUsd),
      a.modelos.join(', '),
    ]),
  )}<p>Só entra no custo o que o ambiente mediu; etapa sem medida conta como zero e aparece em "Com medida".</p></section>
</main>
<footer>${esc(relatorio.disclaimer)}</footer>
</body></html>
`;
  return { html, resumo };
}
