// Página local da chave externa (ADR-0051): um servidor HTTP de uso único em 127.0.0.1, com caminho aleatório, que
// mostra o que vai ser assinado e chama o WebAuthn do navegador (chave física, ou o celular pelo QR code do próprio
// navegador). Só conversa com http://localhost:<porta>; recusa outro Host (rebinding de DNS) e outra origem. O que volta
// é conferido no núcleo: esta página não decide nada.
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage } from 'node:http';
import type { PedidoDeChave, PedirChaveExterna } from '../core/index.js';

export interface OpcoesDaPagina {
  /** Mostra à pessoa o endereço para abrir no navegador. */
  readonly mostrarEndereco: (url: string) => void;
  readonly prazoMs?: number;
}

const BYTES_MAXIMOS = 64 * 1024;

function lerCorpo(req: IncomingMessage): Promise<string> {
  return new Promise((resolver, rejeitar) => {
    let total = 0;
    const partes: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > BYTES_MAXIMOS) {
        rejeitar(new Error('resposta do navegador grande demais'));
        req.destroy();
        return;
      }
      partes.push(c);
    });
    req.on('end', () => resolver(Buffer.concat(partes).toString('utf8')));
    req.on('error', rejeitar);
  });
}

/** JSON seguro dentro de <script>: sem "<" literal, que poderia fechar a tag. */
const jsonNaPagina = (v: unknown): string => JSON.stringify(v).replace(/</g, '\\u003c');

export function paginaDaChave(p: PedidoDeChave, nonce: string, rota: string): string {
  const dados = jsonNaPagina({ ...p, rota });
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ez-ai: chave de aprovação</title>
<style nonce="${nonce}">
body{font-family:system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 16px;color:#0b2545}
h1{font-size:1.3rem;color:#1565c0}button{font-size:1.1rem;padding:12px 20px;border:0;border-radius:8px;background:#1565c0;color:#fff;cursor:pointer}
#estado{margin-top:16px;font-weight:600}li{margin:4px 0}
</style></head><body>
<h1 id="titulo"></h1><ul id="linhas"></ul>
<button id="usar" type="button">Usar a chave</button>
<p id="estado"></p>
<script type="application/json" id="dados">${dados}</script>
<script nonce="${nonce}">
const d = JSON.parse(document.getElementById('dados').textContent);
document.getElementById('titulo').textContent = d.titulo;
for (const l of d.linhas) { const li = document.createElement('li'); li.textContent = l; document.getElementById('linhas').appendChild(li); }
const bin = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
const estado = (t) => { document.getElementById('estado').textContent = t; };
async function enviar(corpo) {
  const r = await fetch(d.rota, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  estado(r.ok ? 'Pronto. Pode fechar esta aba e voltar ao terminal.' : 'O ez-ai recusou a resposta; veja o terminal.');
}
document.getElementById('usar').addEventListener('click', async () => {
  document.getElementById('usar').disabled = true;
  estado('Aguardando a chave (toque nela ou confirme no celular)...');
  try {
    if (d.tipo === 'cadastrar') {
      const c = await navigator.credentials.create({ publicKey: {
        rp: { id: 'localhost', name: 'ez-ai' },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: d.usuario, displayName: d.usuario },
        challenge: bin(d.challenge),
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { userVerification: 'required', residentKey: 'discouraged' },
        attestation: 'none', timeout: 120000 } });
      await enviar({ credentialId: c.id, publicKey: b64(c.response.getPublicKey()), algorithm: c.response.getPublicKeyAlgorithm(),
        clientDataJSON: b64(c.response.clientDataJSON), authenticatorData: b64(c.response.getAuthenticatorData()) });
    } else {
      const c = await navigator.credentials.get({ publicKey: {
        challenge: bin(d.challenge), rpId: 'localhost', userVerification: 'required', timeout: 120000,
        allowCredentials: d.credenciais.map((id) => ({ type: 'public-key', id: bin(id) })) } });
      await enviar({ credentialId: c.id, authenticatorData: b64(c.response.authenticatorData),
        clientDataJSON: b64(c.response.clientDataJSON), signature: b64(c.response.signature) });
    }
  } catch (e) {
    estado('Não concluído: ' + e.message);
    await fetch(d.rota, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: String(e.message).slice(0, 200) }) });
  }
});
</script></body></html>`;
}

export function criarPaginaDeChave(o: OpcoesDaPagina): PedirChaveExterna {
  return (pedido) =>
    new Promise((resolver, rejeitar) => {
      const caminho = `/${randomBytes(18).toString('base64url')}`;
      const rotaDaResposta = `${caminho}/resposta`;
      let porta = 0;
      let terminou = false;
      const servidor = createServer(async (req, res) => {
        const nonce = randomBytes(16).toString('base64');
        res.setHeader('cache-control', 'no-store');
        res.setHeader('x-content-type-options', 'nosniff');
        res.setHeader('referrer-policy', 'no-referrer');
        // Rebinding de DNS: só o host exato da página local.
        if (req.headers.host !== `localhost:${porta}`) {
          res.writeHead(421).end();
          return;
        }
        if (req.method === 'GET' && req.url === caminho) {
          res.setHeader(
            'content-security-policy',
            `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`,
          );
          res
            .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
            .end(paginaDaChave(pedido, nonce, rotaDaResposta));
          return;
        }
        if (req.method === 'POST' && req.url === rotaDaResposta && !terminou) {
          if (req.headers.origin !== `http://localhost:${porta}`) {
            res.writeHead(403).end();
            return;
          }
          try {
            const corpo: unknown = JSON.parse(await lerCorpo(req));
            terminou = true;
            res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' }).end('ok');
            fechar();
            const erro = (corpo as { error?: unknown })?.error;
            if (typeof erro === 'string') rejeitar(new Error(`o navegador informou: ${erro.slice(0, 200)}`));
            else if (typeof corpo === 'object' && corpo !== null && !Array.isArray(corpo))
              // A origem exata desta página vai junto, posta aqui (não pelo navegador), para o núcleo conferir.
              resolver({ ...corpo, expectedOrigin: `http://localhost:${porta}` });
            else rejeitar(new Error('resposta do navegador não é um objeto'));
          } catch (e: unknown) {
            res.writeHead(400).end();
            terminou = true;
            fechar();
            rejeitar(e instanceof Error ? e : new Error(String(e)));
          }
          return;
        }
        res.writeHead(404).end();
      });
      const prazo = setTimeout(() => {
        if (terminou) return;
        terminou = true;
        fechar();
        rejeitar(new Error('o tempo para usar a chave acabou (5 minutos)'));
      }, o.prazoMs ?? 300_000);
      function fechar(): void {
        clearTimeout(prazo);
        servidor.close();
        servidor.closeAllConnections?.();
      }
      servidor.on('error', (e) => {
        if (!terminou) {
          terminou = true;
          fechar();
          rejeitar(e);
        }
      });
      servidor.listen(0, '127.0.0.1', () => {
        const a = servidor.address();
        porta = typeof a === 'object' && a !== null ? a.port : 0;
        o.mostrarEndereco(`http://localhost:${porta}${caminho}`);
      });
    });
}
