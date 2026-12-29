// Refaz as fotos das telas e o PDF da apresentação (docs/apresentacao -> public/media/luau-apresentacao.pdf).
// Precisa do servidor local ligado (npm run dev), do Chrome e do pacote puppeteer-core:
//   CHROME=<chrome.exe> PUPPETEER=<caminho do puppeteer-core> node scripts/apresentacao.mjs [--so-pdf]
import { pathToFileURL, fileURLToPath } from 'node:url';

const { default: puppeteer } = await import(process.env.PUPPETEER ? pathToFileURL(process.env.PUPPETEER).href : 'puppeteer-core');
const base = process.env.BASE || 'http://127.0.0.1:4173';
const folder = new URL('../docs/apresentacao/', import.meta.url);
const file = name => fileURLToPath(new URL(name, folder));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME, headless: true, args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--allow-file-access-from-files'] });

async function photos() {
  const admin = await browser.newPage();
  await admin.setViewport({ width: 1400, height: 1000, deviceScaleFactor: 1.5 });
  await admin.goto(base + '/admin');
  const api = async (path, data, token = '') => {
    const result = await admin.evaluate(async (path, data, token) => {
      const response = await fetch('/api/' + path, data ? { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Quiz-Player': token } : {}) }, body: JSON.stringify(data) } : {});
      return { ok: response.ok, body: await response.json() };
    }, path, data, token);
    if (!result.ok) throw new Error(path + ': ' + JSON.stringify(result.body));
    return result.body;
  };
  await api('auth', { role: 'admin', password: process.env.QUIZ_ADMIN_PASSWORD || 'preview-admin' });
  const bank = (await api('admin')).questions;
  const { id } = await api('admin/games', { mode: 'easy', title: 'Quiz na Esplanada', blocks: true, test: true });
  const act = (action, data = {}) => api('admin/' + id, { action, ...data });
  await act('configure', { title: 'Quiz na Esplanada', deck: 'perguntas-biblicas', duration: 30 });
  await act('start');
  await act('ranking', { visible: true });

  // Celular: a mesma pessoa entra pela tela e joga até o fim.
  const phone = await (await browser.createBrowserContext()).newPage();
  await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await phone.goto(base + '/jogador?partida=' + id);
  await phone.waitForSelector('#join');
  await phone.type('[name=name]', 'Marina Duarte');
  await phone.select('[name=block]', 'osasco');
  await phone.evaluate(() => document.activeElement.blur());
  await sleep(900);
  const shot = (page, name) => page.screenshot({ path: file(name), type: 'jpeg', quality: 88 });
  await shot(phone, 'cel-entrada.jpg');
  await phone.click('#join button');
  await phone.waitForSelector('.luau-pass');

  const led = await browser.newPage();
  await led.setViewport({ width: 2200, height: 900 });
  const errors = [];
  for (const page of [led, phone, admin]) page.on('pageerror', error => errors.push(error.message));
  await led.goto(base + '/led?partida=' + id + '&quadro=1&leve=0');
  await act('simulate', { players: 2999 });
  await act('show', { view: 'mapa' });
  await led.bringToFront();
  await sleep(8000);
  await shot(led, 'mapa.jpg');

  for (let round = 1; round <= 4; round++) {
    let game = await act('release');
    await sleep(Math.max(0, game.round.start - game.serverTime) + 1200);
    const asked = bank.find(item => item.prompt === game.round.prompt);
    const right = game.round.options.indexOf(asked.options[asked.correct]);
    await phone.bringToFront();
    await phone.waitForSelector('.option:not([disabled])');
    await phone.evaluate(at => document.querySelectorAll('.option')[at].click(), right);
    for (let i = 0; i < 3; i++) { await act('simulate', { answers: 40 }); await sleep(round === 4 ? 1500 : 700); }
    if (round === 4) { await led.bringToFront(); await sleep(1300); await shot(led, 'pergunta.jpg'); }
    await act('simulate', { answers: 90 });
    await act('close');
    await act('reveal');
    if (round < 4) await act('next');
  }
  await led.bringToFront();
  await sleep(5000);
  await shot(led, 'resultado.jpg');
  await phone.bringToFront();
  await sleep(3000);
  await shot(phone, 'cel-resultado.jpg');
  await led.bringToFront();
  for (const [view, block, name] of [['blocos', '', 'blocos'], ['lider', 'todos', 'lider'], ['geral', '', 'geral'], ['campeoes', '', 'campeoes'], ['mural', 'todos', 'mural']]) {
    await act('show', { view, block });
    await sleep(5500);
    await shot(led, name + '.jpg');
  }
  await act('show', { view: 'lider', block: 'osasco' });
  await admin.bringToFront();
  await admin.goto(base + '/admin?partida=' + id);
  await admin.waitForSelector('.show-card');
  await admin.evaluate(() => document.querySelector('[data-action=showBlock][data-value=osasco]').click());
  await sleep(1800);
  await (await admin.$('.show-card')).screenshot({ path: file('painel.jpg'), type: 'jpeg', quality: 90 });
  await act('end');
  await phone.bringToFront();
  await sleep(4000);
  await shot(phone, 'cel-final.jpg');
  if (errors.length) throw new Error('Erros nas telas: ' + [...new Set(errors)].join(' | '));
}

try {
  if (!process.argv.includes('--so-pdf')) await photos();
  const deck = await browser.newPage();
  await deck.goto(new URL('deck.html', folder).href, { waitUntil: 'networkidle0' });
  await deck.evaluate(() => document.fonts.ready);
  await deck.pdf({ path: fileURLToPath(new URL('../public/media/luau-apresentacao.pdf', import.meta.url)), preferCSSPageSize: true, printBackground: true });
  console.log('PDF pronto');
} finally {
  await browser.close();
}
