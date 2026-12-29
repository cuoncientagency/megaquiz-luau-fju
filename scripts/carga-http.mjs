// Teste de carga pela rede: celulares simulados em processos separados contra um servidor de verdade (local ou hml),
// com o mesmo comportamento do app: /public esperando a próxima mudança no servidor (1 consulta por segundo e /current se ele não suportar a espera), /player quando a fase muda e 1 resposta por rodada.
// Uso: QUIZ_ADMIN_PASSWORD=... node scripts/carga-http.mjs <url> [jogadores=10000] [rodadas=2] [processos=3]
// ATENÇÃO: cria uma partida e a seleciona para o público. Nunca use contra a produção.
import { BLOCK_IDS } from '../worker/blocos.js';
import http from 'node:http';
import https from 'node:https';
import { fork } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const child = process.env.CARGA_FILHO ? JSON.parse(process.env.CARGA_FILHO) : null;
const base = new URL(child?.url || process.argv[2] || 'http://localhost:8080');
const lib = base.protocol === 'https:' ? https : http;
const agent = new lib.Agent({ keepAlive: true, maxSockets: Infinity });
const stats = {};
let bytes = 0;

function call(kind, method, path, body, headers = {}) {
  return new Promise(resolve => {
    const started = performance.now();
    const entry = stats[kind] ??= { times: [], errors: {} };
    const end = (status, data, response) => {
      entry.times.push(Math.round((performance.now() - started) * 10) / 10);
      if (status !== 200) entry.errors[status] = (entry.errors[status] || 0) + 1;
      resolve({ status, data, response });
    };
    const payload = body && JSON.stringify(body);
    const req = lib.request(new URL('/api/' + path, base), { method, agent, timeout: 9000, headers: { 'accept-encoding': 'gzip',
      ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}), ...headers } }, res => {
      const chunks = [];
      res.on('data', chunk => { bytes += chunk.length; chunks.push(chunk); });
      res.on('error', () => end('rede'));
      res.on('end', () => {
        const raw = Buffer.concat(chunks);
        try { end(res.statusCode, JSON.parse(res.headers['content-encoding'] === 'gzip' ? gunzipSync(raw) : raw), res); } catch { end('invalida'); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', error => end(error.code || error.message));
    req.end(payload);
  });
}

if (child) {
  const { id, from, count, windowMs, blocks } = child;
  let running = true;
  let accepted = 0;
  process.on('message', () => { running = false; });
  await Promise.all(Array.from({ length: count }, async (_, index) => {
    await sleep(Math.random() * 10_000);   // o público entra ao longo de 10 s
    const { data } = await call('entrada', 'POST', 'game/' + id + '/join', { name: 'Jogador ' + (from + index), ...(blocks ? { block: BLOCK_IDS[index % BLOCK_IDS.length] } : {}) });
    const headers = { 'x-quiz-player': data?.token || '' };
    let key = '';
    let checked = 0;
    let tag = '';
    let answered = '';
    process.send({ joined: 1 });
    while (running) {
      const began = Date.now();
      if (!tag && began - checked > 2400) { await call('selecionada', 'GET', 'current'); checked = began; }
      const { data: view } = await call('consulta', 'GET', 'game/' + id + '/public' + (tag ? '?espera=' + tag : ''));
      tag = view?.etiqueta || '';
      const next = view && view.phase + ':' + view.round?.id;
      if (next && next !== key) {
        key = next;
        await call('pessoal', 'GET', 'game/' + id + '/player', undefined, headers);
        if (view.phase === 'open' && answered !== view.round.id) {
          const round = view.round.id;
          answered = round;
          sleep(Math.max(0, view.round.start - Date.now()) + 300 + Math.random() * windowMs).then(async () => {
            const { status } = await call('resposta', 'POST', 'game/' + id + '/answer', { round, choice: Math.floor(Math.random() * 4) }, headers);
            if (status === 200) accepted++;
          });
        }
      }
      await sleep(tag ? 150 : 1000);
    }
  }));
  process.send({ stats, bytes, accepted }, () => process.exit(0));
} else {
  const [, , , players = '10000', rounds = '2', processes = '3'] = process.argv;
  const blocks = process.env.CARGA_BLOCOS !== '0';   // partida dividida em blocos (CARGA_BLOCOS=0 desliga)
  const login = await call('admin', 'POST', 'auth', { role: 'admin', password: process.env.QUIZ_ADMIN_PASSWORD });
  if (login.status !== 200) throw new Error('Login do administrador falhou: ' + login.status);
  const cookie = login.response.headers['set-cookie'][0].split(';')[0];
  const admin = async (path, body) => {
    const result = await call('admin', body ? 'POST' : 'GET', path, body, { cookie });
    if (result.status !== 200) throw new Error(path + ' ' + JSON.stringify(body) + ': ' + result.status + ' ' + result.data?.error);
    return result.data;
  };
  const { id } = await admin('admin/games', { mode: 'easy', title: 'Teste de carga', blocks });
  await admin('admin/' + id, { action: 'configure', title: 'Teste de carga', deck: 'perguntas-biblicas' });
  await admin('admin');
  await admin('admin/' + id, { action: 'start' });
  const total = Number(players);
  const each = Math.ceil(total / Number(processes));
  let joined = 0;
  const results = [];
  const children = Array.from({ length: Number(processes) }, (_, index) => {
    const from = index * each;
    const worker = fork(fileURLToPath(import.meta.url), { env: { ...process.env, CARGA_FILHO: JSON.stringify({ url: base.href, id, from, count: Math.min(each, total - from), windowMs: 5000, blocks }) } });
    worker.on('message', message => { if (message.joined) joined++; else results.push(message); });
    return { worker, done: new Promise(resolve => worker.on('exit', resolve)) };
  });
  while (joined < total) await sleep(200);
  for (let round = 1; round <= Number(rounds); round++) {
    const opened = await admin('admin/' + id, { action: 'release' });
    await sleep(Math.max(0, opened.round.start - opened.serverTime) + 9000);
    let view = await admin('admin/' + id);
    const answers = view.round.answered;
    if (view.phase === 'open') await admin('admin/' + id, { action: 'close' });
    if (round === 1) await admin('admin/' + id, { action: 'ranking', visible: true });
    view = await admin('admin/' + id, { action: 'reveal' });
    console.log(`rodada ${round}: ${answers} de ${total} respostas registradas`);
    await sleep(2000);
    if (blocks) await admin('admin/' + id, { action: 'show', view: 'lider' });
    await sleep(2000);
    await admin('admin/' + id, { action: 'next' });
    await sleep(1500);
  }
  for (const { worker } of children) worker.send('fim');
  await Promise.all(children.map(item => item.done));
  const all = { admin: stats.admin };
  for (const result of results) for (const [kind, { times, errors }] of Object.entries(result.stats)) {
    const entry = all[kind] ??= { times: [], errors: {} };
    for (const time of times) entry.times.push(time);
    for (const [code, amount] of Object.entries(errors)) entry.errors[code] = (entry.errors[code] || 0) + amount;
  }
  console.log(`aceitas: ${results.reduce((sum, item) => sum + item.accepted, 0)} de ${total * Number(rounds)} | tráfego recebido: ${Math.round(results.reduce((sum, item) => sum + item.bytes, 0) / 1e6)} MB`);
  for (const [kind, { times, errors }] of Object.entries(all)) {
    times.sort((a, b) => a - b);
    const at = p => times[Math.min(times.length - 1, Math.floor(times.length * p))];
    console.log(`${kind.padEnd(12)} ${String(times.length).padStart(7)} pedidos | mediana ${at(0.5)} ms | p95 ${at(0.95)} ms | p99 ${at(0.99)} ms | máx ${at(1)} ms | erros ${JSON.stringify(errors)}`);
  }
  process.exit(0);
}
