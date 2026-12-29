// Servidor Node do Luau: o mesmo código do Worker (worker/index.js) atrás de um servidor HTTP comum,
// para rodar em contêiner (Kubernetes/RKE2) atrás do BigIP e do Ingress.
//
// Variáveis de ambiente:
//   PORT                  porta (padrão 8080)
//   DATABASE_URL          libSQL: file:/dados/quiz.db (disco) ou libsql://... (Turso). Padrão: file:./dados/quiz.db
//   DATABASE_TOKEN        token do banco (só para libsql://)
//   QUIZ_ADMIN_PASSWORD, QUIZ_LED_PASSWORD, QUIZ_SESSION_SECRET (mínimo 32 caracteres)
//   QUIZ_TRUST_PROXY=1    confia em X-Forwarded-Proto/Host/For do BigIP/Ingress (cookie Secure, origem, IP do login)
//   QUIZ_PUBLIC_URL       endereço oficial do evento (https://...), usado no QR Code único. Sem ele, vale o da tela aberta
//   QUIZ_HOT              padrão 1: partida na memória. EXIGE UMA ÚNICA RÉPLICA. Use 0 para mais de uma.
//   QUIZ_MIGRATE          padrão 1: cria as tabelas que faltam ao iniciar (idempotente)
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { createClient } from '@libsql/client';
import worker, { flushHot, hotRead, HOT_HEADERS } from '../worker/index.js';
import { d1 } from '../vercel/d1.js';
import { SCHEMA } from '../vercel/schema.generated.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 8080);
const trustProxy = process.env.QUIZ_TRUST_PROXY === '1';
const hot = process.env.QUIZ_HOT !== '0';
const url = process.env.DATABASE_URL || 'file:./dados/quiz.db';
if (url.startsWith('file:') && !url.startsWith('file::memory')) mkdirSync(dirname(resolve(url.slice(5))), { recursive: true });

const client = createClient({ url, authToken: process.env.DATABASE_TOKEN || undefined });
if (process.env.QUIZ_MIGRATE !== '0') await client.batch(SCHEMA, 'write');
const DB = d1(client);
const env = {
  DB, QUIZ_HOT: hot ? '1' : '0',
  QUIZ_ADMIN_PASSWORD: process.env.QUIZ_ADMIN_PASSWORD,
  QUIZ_LED_PASSWORD: process.env.QUIZ_LED_PASSWORD,
  QUIZ_SESSION_SECRET: process.env.QUIZ_SESSION_SECRET,
  QUIZ_PUBLIC_URL: process.env.QUIZ_PUBLIC_URL,
};

// Endereço que o navegador usou: atrás do BigIP o servidor só vê http e o nome interno.
function publicOrigin(req) {
  const first = value => String(value || '').split(',')[0].trim();
  const proto = trustProxy && first(req.headers['x-forwarded-proto']) || 'http';
  const host = trustProxy && first(req.headers['x-forwarded-host']) || req.headers.host || 'localhost';
  return proto + '://' + host;
}

// Lê o corpo inteiro (limite pouco acima do maior aceito pela API, 150 KB): celular que cai no meio não deixa stream aberto.
const BODY_LIMIT = 200_000;
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw Object.assign(new Error('Corpo grande demais.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function toRequest(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  // IP do cliente para o limite de tentativas de senha: nunca aceita o que o cliente mandou por conta própria.
  headers.delete('x-real-ip');
  headers.delete('cf-connecting-ip');
  const forwarded = trustProxy && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  headers.set('x-real-ip', forwarded || req.socket.remoteAddress || 'local');
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  return new Request(new URL(req.url, publicOrigin(req)), {
    method: req.method, headers,
    body: hasBody ? await readBody(req) : undefined,
  });
}

// Vídeo de abertura: arquivo em disco com pedidos por partes (Range), que o Safari exige.
// Lista fechada, lida ao iniciar: o nome pedido nunca vira caminho no disco.
const mediaDir = resolve(root, 'public/media');
const mediaFiles = new Map(readdirSync(mediaDir).map(name => ['/media/' + name, resolve(mediaDir, name)]).filter(([, file]) => statSync(file).isFile())
  .map(([path, file]) => [path, { file, size: statSync(file).size }]));
const send = (res, stream) => pipeline(stream, res, () => {});

function media(req, res, pathname) {
  const { file, size } = mediaFiles.get(pathname);
  const type = file.endsWith('.mp4') ? 'video/mp4' : file.endsWith('.webp') ? 'image/webp' : 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) { res.writeHead(416, { ...headers, 'Content-Range': 'bytes */' + size }).end(); return; }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') res.end(); else send(res, createReadStream(file, { start, end }));
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  if (req.method === 'HEAD') res.end(); else send(res, createReadStream(file));
}

// Texto pronto (dividido entre os celulares): o objeto guarda também a versão comprimida, feita uma vez só.
function sendReady(req, res, ready) {
  if (ready.text.length >= 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    ready.gzip ??= gzipSync(ready.text, { level: 1 });
    res.writeHead(200, { ...HOT_HEADERS, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': ready.gzip.length });
    res.end(ready.gzip);
    return;
  }
  res.writeHead(200, { ...HOT_HEADERS, Vary: 'Accept-Encoding', 'Content-Length': Buffer.byteLength(ready.text) });
  res.end(ready.text);
}

let closing = false;
const server = createServer(async (req, res) => {
  try {
    const { pathname, searchParams } = new URL(req.url, 'http://local');
    if (pathname === '/healthz') { res.writeHead(closing ? 503 : 200, { 'Content-Type': 'text/plain' }).end(closing ? 'encerrando' : 'ok'); return; }
    if (pathname === '/readyz') {
      try { await client.execute('SELECT 1'); res.writeHead(closing ? 503 : 200, { 'Content-Type': 'text/plain' }).end(closing ? 'encerrando' : 'pronto'); }
      catch { res.writeHead(503, { 'Content-Type': 'text/plain' }).end('banco indisponível'); }
      return;
    }
    if (mediaFiles.has(pathname) && ['GET', 'HEAD'].includes(req.method)) { media(req, res, pathname); return; }
    if (req.method === 'GET') {
      const ready = await hotRead(env, pathname, req.headers['x-quiz-player'] || '', searchParams.get('espera') || '').catch(() => null);
      if (res.destroyed) return;   // o celular desistiu enquanto esperava
      if (ready) { sendReady(req, res, ready); return; }
    }
    const response = await worker.fetch(await toRequest(req), env);
    const headers = {};
    for (const [name, value] of response.headers) if (name !== 'set-cookie') headers[name] = value;
    const cookies = response.headers.getSetCookie?.() ?? [];
    if (cookies.length) headers['set-cookie'] = cookies;
    const data = response.body && req.method !== 'HEAD' ? Buffer.from(await response.arrayBuffer()) : null;
    if (data) headers['content-length'] = data.length;
    res.writeHead(response.status, headers);
    res.end(data);
  } catch (error) {
    if (res.destroyed) return;   // o celular desistiu no meio do pedido
    if (!error.status) console.error(error.message);
    if (!res.headersSent) res.writeHead(error.status || 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Não foi possível acessar a partida. Tente novamente.' }));
  }
});
// Muitos celulares com conexão aberta: o padrão do Node (5 s de espera) fecha cedo demais atrás do BigIP.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 70_000;

// Encerramento limpo (deploy, queda do pod): para de aceitar, grava as partidas em memória e sai.
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(signal + ': encerrando e gravando as partidas...');
  const timer = setTimeout(() => { console.error('Tempo esgotado ao encerrar.'); process.exit(1); }, 10_000);
  server.close();
  server.closeIdleConnections?.();
  try { await flushHot(DB); } catch (error) { console.error('Falha ao gravar:', error.message); process.exitCode = 1; }
  clearTimeout(timer);
  client.close();
  process.exit(process.exitCode || 0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Fila de conexões novas maior que o padrão (511): milhares de celulares escaneiam o QR Code juntos.
server.listen({ port, backlog: 8192 }, () => {
  console.log(`Luau ouvindo na porta ${port} | banco: ${url.split('?')[0].replace(/\/\/.*@/, '//')} | partida em memória: ${hot ? 'sim (uma réplica só)' : 'não'} | proxy confiável: ${trustProxy}`);
});
