#!/usr/bin/env node
// Servidor de licenças do ez-ai (ADR-0053): `serve` sobe o servidor; os demais comandos são o painel de admin local
// (sem API de admin na rede: quem tem acesso ao servidor e ao arquivo de dados administra).
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Armazem } from './armazem.js';
import { type ConfigDoServidor, lerConfiguracao } from './config.js';
import { publicarTarball } from './registro.js';
import { type Emissor, gerarCodigo, hashDoCodigo, novoCliente } from './regras.js';
import { criarServidorDeLicencas } from './servidor.js';

export interface Saidas {
  readonly stdout: (t: string) => void;
  readonly stderr: (t: string) => void;
}

const USO = [
  'uso: ez-ai-license-server <comando> --config <servidor.json>',
  '  serve                                         sobe o servidor (porta, chave e dados vêm da configuração)',
  '  cliente criar --nome <nome> [--plano <p>] [--email <e>]   cria a conta e mostra o código UMA vez',
  '  cliente listar',
  '  cliente cobranca <id> --txid <txid> [--valor <reais>]      registra o Pix esperado (o webhook da Efí confirma)',
  '  cliente pagar <id> [--dias <n>]                            marca um período como pago à mão (ex.: pagou fora)',
  '  cliente suspender <id> | reativar <id>                     suspende/reativa a conta',
  '  cliente liberar-vaga <id> --maquina <prefixo-da-impressão>  tira uma máquina da conta',
  '  cliente novo-codigo <id>                                   troca o código da conta (o antigo deixa de valer)',
  '  pacote publicar <arquivo.tgz>                              publica uma versão do pacote privado no registro',
];

function opcao(args: readonly string[], nome: string): string | undefined {
  const i = args.indexOf(`--${nome}`);
  const v = i >= 0 ? args[i + 1] : undefined;
  return v === undefined || v.startsWith('--') ? undefined : v;
}

export async function carregarConfiguracao(caminho: string): Promise<{ config: ConfigDoServidor; base: string }> {
  const base = resolve(caminho, '..');
  const bruta = lerConfiguracao(await readFile(caminho, 'utf8'));
  // Caminhos relativos valem a partir da pasta do arquivo de configuração, não de onde o comando foi chamado.
  return {
    base,
    config: { ...bruta, dados: resolve(base, bruta.dados), chavePrivada: resolve(base, bruta.chavePrivada) },
  };
}

export async function principal(
  args: readonly string[],
  saidas: Saidas,
  agora: () => Date = () => new Date(),
): Promise<number> {
  const [comando, sub, alvo] = args;
  const caminho = opcao(args, 'config');
  if (comando === undefined || caminho === undefined) {
    saidas.stderr(`${USO.join('\n')}\n`);
    return 2;
  }
  try {
    const { config } = await carregarConfiguracao(caminho);
    const armazem = new Armazem(join(config.dados, 'licencas.json'), agora);
    const chavePrivadaPem = await readFile(config.chavePrivada, 'utf8');
    const emissor: Emissor = { chavePrivadaPem, config, agora };
    if (comando === 'serve') {
      const servidor = criarServidorDeLicencas({ armazem, config, chavePrivadaPem, agora });
      await new Promise<void>((ok, falha) => {
        servidor.once('error', falha);
        servidor.listen(config.porta, config.endereco, ok);
      });
      saidas.stderr(
        `servidor de licenças em http://${config.endereco}:${config.porta} (público: ${config.urlPublica})\n`,
      );
      await new Promise<void>((ok) => {
        for (const sinal of ['SIGINT', 'SIGTERM'] as const) process.once(sinal, () => servidor.close(() => ok()));
      });
      return 0;
    }
    if (comando === 'pacote' && sub === 'publicar' && alvo) {
      const versao = await publicarTarball(join(config.dados, 'pacotes'), config.pacote, resolve(alvo));
      saidas.stdout(`publicado ${config.pacote}@${versao}\n`);
      return 0;
    }
    if (comando !== 'cliente' || sub === undefined) {
      saidas.stderr(`${USO.join('\n')}\n`);
      return 2;
    }
    return await armazem.transacao((dados) => {
      if (sub === 'criar') {
        const nome = opcao(args, 'nome');
        if (!nome) throw new Error('--nome é obrigatório');
        const { cliente, codigo } = novoCliente(armazem, dados, emissor, {
          nome,
          plano: opcao(args, 'plano') ?? Object.keys(config.planos)[0] ?? 'empresa',
          ...(opcao(args, 'email') ? { email: opcao(args, 'email') as string } : {}),
        });
        saidas.stdout(`cliente ${cliente.id} criado (plano ${cliente.plano}).\n`);
        saidas.stdout(`código da conta (aparece só agora; entregue por canal seguro): ${codigo}\n`);
        saidas.stdout('a conta só ativa depois de um pagamento confirmado (webhook da Efí ou "cliente pagar").\n');
        return 0;
      }
      if (sub === 'listar') {
        for (const c of Object.values(dados.clientes)) {
          saidas.stdout(
            `${c.id}  ${c.nome}  plano=${c.plano}  pagoAte=${c.pagoAte?.slice(0, 10) ?? '-'}  ${c.suspenso ? 'SUSPENSO  ' : ''}máquinas=${Object.keys(c.ativacoes).length}\n`,
          );
        }
        return 0;
      }
      const cliente = alvo === undefined ? undefined : dados.clientes[alvo];
      if (cliente === undefined) throw new Error(`cliente "${alvo ?? ''}" não existe (veja "cliente listar")`);
      if (sub === 'cobranca') {
        const txid = opcao(args, 'txid');
        const valor = opcao(args, 'valor');
        if (valor !== undefined && !/^\d+(\.\d{1,2})?$/.test(valor))
          throw new Error('--valor precisa ser em reais com ponto, ex.: 49.90');
        if (txid && Object.hasOwn(cliente.cobrancas, txid))
          throw new Error('esse txid já foi registrado; use um txid novo para cada cobrança');
        if (!txid || !/^[A-Za-z0-9]{26,35}$/.test(txid))
          throw new Error('--txid precisa ter 26 a 35 letras e números (padrão do Pix)');
        cliente.cobrancas[txid] = {
          criadaEm: agora().toISOString(),
          ...(opcao(args, 'valor') ? { valor: opcao(args, 'valor') as string } : {}),
        };
        armazem.registrar(dados, 'cobranca-registrada', cliente.id, txid);
        saidas.stdout(`cobrança ${txid} registrada para ${cliente.nome}.\n`);
      } else if (sub === 'pagar') {
        const dias = Number(opcao(args, 'dias') ?? config.efi.periodoDias);
        if (!Number.isInteger(dias) || dias < 1 || dias > 366)
          throw new Error('--dias precisa ser um inteiro de 1 a 366');
        const base = Math.max(agora().getTime(), cliente.pagoAte === null ? 0 : Date.parse(cliente.pagoAte));
        cliente.pagoAte = new Date(base + dias * 86_400_000).toISOString();
        armazem.registrar(dados, 'pagamento-manual', cliente.id, `${dias} dias`);
        saidas.stdout(`${cliente.nome} pago até ${cliente.pagoAte.slice(0, 10)}.\n`);
      } else if (sub === 'suspender' || sub === 'reativar') {
        cliente.suspenso = sub === 'suspender';
        armazem.registrar(dados, sub, cliente.id);
        saidas.stdout(
          `${cliente.nome}: ${sub === 'suspender' ? 'suspenso (as licenças deixam de renovar)' : 'reativado'}.\n`,
        );
      } else if (sub === 'liberar-vaga') {
        const prefixo = opcao(args, 'maquina');
        const achadas = Object.keys(cliente.ativacoes).filter(
          (m) => prefixo !== undefined && prefixo.length >= 6 && m.startsWith(prefixo),
        );
        if (achadas.length !== 1)
          throw new Error('--maquina precisa de um prefixo (6+ caracteres) que ache exatamente uma máquina');
        delete cliente.ativacoes[achadas[0] as string];
        armazem.registrar(dados, 'vaga-liberada', cliente.id);
        saidas.stdout('vaga liberada.\n');
      } else if (sub === 'novo-codigo') {
        const codigo = gerarCodigo();
        cliente.chaveHash = hashDoCodigo(codigo);
        armazem.registrar(dados, 'novo-codigo', cliente.id);
        saidas.stdout(`novo código da conta (aparece só agora): ${codigo}\n`);
      } else {
        saidas.stderr(`${USO.join('\n')}\n`);
        return 2;
      }
      return 0;
    });
  } catch (e: unknown) {
    saidas.stderr(`ez-ai-license-server: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await principal(process.argv.slice(2), {
    stdout: (t) => process.stdout.write(t),
    stderr: (t) => process.stderr.write(t),
  });
}
