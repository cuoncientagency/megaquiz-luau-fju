// Modo teste: telão em cima, celular do jogador e tablet do administrador embaixo, com jogadores simulados e um tour guiado.
// As telas são as de verdade, em quadros (iframes): o que se toca numa aparece nas outras.
// A partida é separada (game.test): o QR Code do evento nunca leva a ela.
import { app, api, esc, inform, topbar, loginPage } from './ui.js';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const SIZES = [100, 300, 1000, 3000];
// Tamanho real de cada tela; fit() reduz para caber na janela.
const SCREENS = { led: [2200, 900], cel: [360, 680], adm: [920, 600] };
const GAP = 56;       // espaço entre o telão e os aparelhos, por onde passam os sinais
const LABEL = 28;

const VIEWS = [['abertura', 'Abertura'], ['mapa', 'Entrada'], ['pergunta', 'Pergunta'], ['resultado', 'Resultado'], ['blocos', 'Disputa dos blocos'], ['lider', 'Quem está na frente'],
  ['melhor', 'Melhor do bloco'], ['geral', 'Melhor geral'], ['campeoes', 'Campeões'], ['mural', 'Mural de nomes'], ['final', 'Final']];

let game;
let size = 300;
let working = false;  // o roteiro está mexendo na partida agora
let run = 0;          // muda a cada comando novo: o que estava em andamento para sozinho
const stale = id => id !== run;

const act = async (action, input = {}) => { game = await api('admin/' + game.id, { action, ...input }); return game; };

async function newTest() {
  const { id } = await api('admin/games', { mode: 'easy', title: 'Quiz na Esplanada', blocks: true, test: true });
  game = { id };
  await act('configure', { title: 'Quiz na Esplanada', deck: 'perguntas-biblicas', duration: 30 });
  await act('start');
  await act('ranking', { visible: true });
}

// ---------- partida ----------
const missing = () => size - (game.playerCount ?? game.roster.length);

async function fill(id, slowly) {
  while (missing() > 0) {
    await act('simulate', { players: slowly ? Math.min(missing(), Math.ceil(size / 6)) : missing() });
    if (!slowly) return;
    await sleep(1100);
    if (stale(id)) return;
  }
}

// Leva a partida até um ponto em que dá para liberar pergunta ou trocar a tela.
async function settle(id) {
  if (game.phase === 'final') { await newTest(); if (stale(id)) return; frames(); }
  if (game.phase === 'open') await act('close');
  if (game.phase === 'closed') await act('reveal');
}

async function openQuestion(id) {
  await settle(id);
  if (stale(id)) return;
  await fill(id, false);
  if (game.phase === 'revealed') await act('next');
  await act('release');
}

async function answerAll(id) {
  const wait = game.round.start - game.serverTime;
  if (wait > 0) await sleep(wait + 300);
  if (!stale(id)) await act('simulate', { answers: 92 }).catch(() => {});
}

// Atalho para uma tela, sem passar pelo tour.
async function go(target) {
  const id = ++run;
  working = true;
  try {
    game = await api('admin/' + game.id);   // o tablet pode ter mudado a partida
    if (stale(id)) return;
    if (target === 'pergunta') { await openQuestion(id); return; }
    if (target === 'resultado' && game.phase !== 'open') await openQuestion(id);
    if (!stale(id) && target === 'resultado') await answerAll(id);
    if (!stale(id)) await settle(id);
    // Sem nenhuma rodada jogada não há o que mostrar: joga uma antes.
    if (!stale(id) && !['abertura', 'mapa', 'resultado'].includes(target) && !game.roundNumber) {
      await openQuestion(id);
      if (!stale(id)) await answerAll(id);
      if (!stale(id)) await settle(id);
    }
    if (stale(id) || target === 'resultado') return;
    if (target === 'abertura') await act('neutral');
    else if (target === 'final') await act('end');
    else await act('show', { view: target });
    if (target === 'mapa') await fill(id, true);
  } catch (error) {
    if (!stale(id)) inform(error.message, true);
  } finally {
    if (!stale(id)) working = false;
  }
}

// Acompanha a partida: conta o que mudou, faz os simulados entrarem e responderem.
async function follow() {
  if (working || !game || document.hidden) return;
  const id = run;
  const current = game.id;
  const fresh = await api('admin/' + current);
  if (working || stale(id) || game.id !== current) return;
  game = fresh;
  if (game.phase === 'open' && !game.round.pending && game.serverTime >= game.round.start) {
    await act('simulate', { answers: 14 }).catch(() => {});
  } else if (missing() > 0 && !['setup', 'final', 'open'].includes(game.phase) && (free || at > 0 || joined())) {
    await act('simulate', { players: Math.min(missing(), Math.ceil(size / 6)) }).catch(() => {});
  }
}

// ---------- sinais entre as telas ----------
const VIEW_TEXT = { mapa: 'o mapa', blocos: 'a disputa dos blocos', lider: 'quem está na frente', melhor: 'o melhor do bloco', geral: 'o melhor geral', campeoes: 'os campeões', mural: 'o mural de nomes' };
let seen = {};

function signal(text, ...paths) {
  const line = app.querySelector('.tm-signal');
  line.textContent = text;
  line.classList.add('is-on');
  for (const name of paths) {
    const node = app.querySelector('.tm-wires .go-' + name);
    node.classList.remove('go');
    node.getBoundingClientRect();   // recomeça a animação
    node.classList.add('go');
  }
}

function watchChanges() {
  if (!game?.phase) return;
  const now = { id: game.id, phase: game.phase, round: game.round?.id || '', show: game.show ? game.show.view + ':' + (game.show.block || '') : '', joined: joined(), answered: replied() };
  const before = seen;
  seen = now;
  if (before.id !== now.id) return;
  if (now.joined && !before.joined) signal('O jogador entrou e apareceu no telão', 'cel-led', 'cel-adm');
  else if (now.answered && !before.answered && now.phase === 'open') signal('A resposta do celular chegou', 'cel-led', 'cel-adm');
  else if (now.phase !== before.phase) {
    const text = { open: 'O ADM liberou a pergunta', closed: 'As respostas fecharam', revealed: 'O ADM mostrou o resultado', ready: 'O ADM preparou a próxima pergunta', final: 'O ADM encerrou a partida' }[now.phase];
    if (text) signal(text, 'adm-led', 'adm-cel');
  } else if (now.show !== before.show && game.show) signal('O ADM mostrou ' + VIEW_TEXT[game.show.view] + ' no telão', 'adm-led');
}

// ---------- tour ----------
const frame = name => app.querySelector('.tm-' + name + ' iframe');
const inside = (name, selector) => { try { return frame(name)?.contentDocument?.querySelector(selector) || null; } catch { return null; } };
const joined = () => Boolean(game && localStorage.getItem('quiz-player:' + game.id + ':1'));
const replied = () => Boolean(inside('cel', '.option.selected, .option[data-choice].wrong, .feedback:not(.wrong)'));
const panel = (...selectors) => {
  const confirm = inside('adm', 'dialog[open] [value=yes]');
  if (confirm) return confirm;
  for (const selector of selectors) { const found = inside('adm', selector + ':not(:disabled)'); if (found) return found; }
  return null;
};

// where: a tela em que a pessoa mexe; target: o que tocar agora; done: já foi feito; after: o que olhar depois.
const TOUR = [
  { where: 'cel', title: 'Entre no jogo', text: 'Você é um jogador que acabou de escanear o convite. No celular, escreva um nome, escolha o bloco e entre.',
    after: 'Você está dentro. Olhe o telão: cada luz no mapa é uma pessoa, e o público está chegando.',
    done: joined,
    target: () => { const name = inside('cel', '[name=name]'); const block = inside('cel', '[name=block]'); return name && !name.value.trim() ? name : block && !block.value ? block : inside('cel', '#join button'); } },
  { where: 'adm', title: 'Libere uma pergunta', text: 'Agora você é o administrador. No tablet, toque em “Liberar pergunta”.',
    after: 'A pergunta apareceu no telão e no celular ao mesmo tempo.',
    done: () => game.phase === 'open' && !game.round.pending,
    target: () => panel('[data-form=release] [data-action=submit]', '[data-action=next]', '[data-action=reveal]', '[data-action=close]') },
  { where: 'cel', title: 'Responda no celular', text: 'Volte a ser o jogador e toque em uma resposta. Quem acerta mais rápido ganha mais pontos.',
    after: 'Resposta registrada. O telão conta quantas pessoas já responderam.',
    late: 'O tempo acabou antes da resposta. No jogo é assim mesmo: vamos ver o resultado.',
    done: () => replied() || game.phase !== 'open',
    target: () => inside('cel', '.option[data-choice]')?.parentElement },
  { where: 'adm', title: 'Mostre o resultado', text: 'No tablet, feche as respostas e depois toque em “Liberar resultado”.',
    after: 'O telão mostra a resposta certa. O celular mostra se você acertou e quantos pontos ganhou.',
    done: () => game.phase === 'revealed',
    target: () => panel('[data-action=close]', '[data-action=reveal]') },
  { where: 'adm', title: 'Mostre a disputa dos blocos', text: 'No tablet, em “Mostrar no telão”, toque em “Disputa dos blocos”.',
    after: 'Os 12 blocos aparecem do primeiro ao último, e o mapa sobe conforme a colocação.',
    done: () => game.show?.view === 'blocos',
    target: () => panel('[data-action=show][data-value=blocos]') },
  { where: 'adm', title: 'Veja qualquer bloco', text: 'Escolha um bloco, mesmo que não esteja ganhando, e toque em “Quem está na frente”.',
    after: 'O telão mostra os dez melhores do bloco que você escolheu.',
    done: () => game.show?.view === 'lider' && Boolean(game.show.block),
    target: () => panel(inside('adm', '.show-blocks [data-value=""][aria-pressed=true]') ? '.show-blocks [data-value=osasco]' : '[data-action=show][data-value=lider]') },
  { where: 'adm', title: 'Encerre a partida', text: 'No tablet, toque em “Encerrar partida” e confirme.',
    after: 'O telão mostra os campeões. O celular mostra em que lugar você ficou.',
    done: () => game.phase === 'final',
    target: () => panel('[data-action=end]') },
];

let tour = false;     // tour em andamento
let at = 0;           // passo do tour
let done = false;     // o passo atual já foi feito
let watching = false; // o tour anda sozinho
let helping = false;  // "Fazer por mim" em andamento

async function startTour(alone) {
  watching = alone;
  at = 0;
  done = false;
  if (!game?.phase || game.phase !== 'intro' || joined()) await restart();
  tour = true;
  guide();
  if (alone) playAlone();
}

async function playAlone() {
  const id = run;
  while (tour && watching && !stale(id)) {
    if (!done) { await sleep(2200); if (!watching || stale(id)) return; await help(); }
    if (!done) { watching = false; guide(); return; }   // algo não respondeu: devolve o controle à pessoa
    for (let i = 0; i < 24; i++) { await sleep(250); if (!watching || stale(id)) return; }
    nextStep();
  }
}

// Faz o passo tocando nos botões de verdade, dentro das telas.
async function help() {
  if (helping) return;
  helping = true;
  const id = run;
  const step = TOUR[at];
  guide();
  try {
    for (let i = 0; i < 24 && tour && !stale(id) && TOUR[at] === step && !step.done(); i++) {
      const node = step.target();
      if (node?.name === 'name') node.value = 'Visitante';
      else if (node?.name === 'block') { node.value = 'osasco'; node.dispatchEvent(new Event('change', { bubbles: true })); }
      else if (node?.matches('.answer-grid')) { const list = node.querySelectorAll('.option:not(:disabled)'); list[Math.floor(Math.random() * list.length)]?.click(); }
      else node?.click();
      await sleep(900);
    }
  } finally {
    helping = false;
  }
  check();
  guide();
}

function check() {
  if (!tour || done || !game?.phase || !TOUR[at]?.done()) return;
  done = true;
  guide();
}

function nextStep() {
  at++;
  done = false;
  if (at >= TOUR.length) { tour = false; watching = false; ended = true; }
  guide();
  check();
}

let ended = false;
let free = false;     // uso livre: o público entra sem esperar o jogador do tour
const button = (action, text, style = '') => '<button type="button" data-tour="' + action + '"' + (style ? ' class="' + style + '"' : '') + '>' + text + '</button>';

function guide() {
  const box = app.querySelector('.tm-guide-main');
  if (!box) return;
  const step = tour && TOUR[at];
  const place = step ? step.where === 'cel' ? 'no celular' : 'no tablet' : '';
  let html;
  if (step) {
    const missed = done && step.late && !replied();
    html = '<p class="tm-count">Passo ' + (at + 1) + ' de ' + TOUR.length + (done ? '' : ', ' + place) + '</p><progress max="' + TOUR.length + '" value="' + (at + (done ? 1 : 0)) + '" aria-label="Andamento do tour"></progress>'
      + '<h1>' + esc(step.title) + '</h1><p class="tm-text' + (done ? ' is-done' : '') + '">' + esc(missed ? step.late : done ? step.after : step.text) + '</p><div class="tm-actions">'
      + (watching ? button('pause', 'Parar e fazer eu mesmo') : done ? button('next', at + 1 === TOUR.length ? 'Terminar' : 'Próximo passo', 'primary') : button('help', helping ? 'Fazendo…' : 'Fazer por mim'))
      + button('leave', 'Sair do tour', 'tm-quiet') + '</div>';
  } else {
    html = '<h1>' + (ended ? 'Você viu o jogo inteiro' : 'Veja o jogo funcionando') + '</h1><p class="tm-text">'
      + (ended ? 'Agora mexa como quiser: o que você tocar no tablet muda o telão e o celular.' : 'O telão, o celular do jogador e o tablet do administrador estão ligados entre si. O tour mostra tudo em ' + TOUR.length + ' passos.')
      + '</p><div class="tm-actions">' + button('start', ended ? 'Repetir o tour' : 'Começar o tour', 'primary') + button('watch', 'Assistir sozinho') + (ended ? button('restart', 'Nova partida, sem tour') : '') + '</div>';
  }
  if (box.dataset.html !== html) { box.dataset.html = html; box.innerHTML = html; }
  app.querySelector('.tm').dataset.focus = step && !done ? step.where : '';
}

// Contorno em volta do que tocar agora, desenhado por cima da tela certa.
let pointed = '';
function point() {
  const ring = app.querySelector('.tm-ring');
  if (!ring) return;
  const step = tour && !done && TOUR[at];
  const node = step ? step.target() : null;
  ring.hidden = !node;
  if (node) {
    const view = frame(step.where);
    const box = view.getBoundingClientRect();
    const stage = ring.parentElement.getBoundingClientRect();
    const scale = box.width / SCREENS[step.where][0];
    const root = view.contentDocument.scrollingElement;
    let rect = node.getBoundingClientRect();
    const key = at + ':' + (node.dataset.action || node.name || node.value || node.className) + (node.dataset.value || '');
    if (key !== pointed) {   // só na primeira vez: depois a pessoa rola a tela à vontade
      pointed = key;
      if (innerWidth <= 900) view.closest('figure').scrollIntoView({ block: 'start', behavior: 'smooth' });
      const height = SCREENS[step.where][1];
      if (!node.closest('dialog') && (rect.top < 20 || rect.bottom > height - 20)) { root.scrollTop += rect.top - Math.max(20, (height - rect.height) / 2); rect = node.getBoundingClientRect(); }
    }
    const top = Math.max(0, rect.top * scale);
    const bottom = Math.min(box.height, rect.bottom * scale);
    ring.hidden = bottom - top < 6;
    Object.assign(ring.style, { left: box.left - stage.left + rect.left * scale - 5 + 'px', top: box.top - stage.top + top - 5 + 'px', width: rect.width * scale + 10 + 'px', height: bottom - top + 10 + 'px' });
  }
}

// ---------- tela ----------
function frames() {
  const url = { led: '/led?partida=' + game.id + '&quadro=1&leve=0', cel: '/jogador?partida=' + game.id + '&aparelho=1&quadro=1', adm: '/admin?partida=' + game.id + '&quadro=tablet' };
  for (const name in url) frame(name).src = url[name];
  app.querySelector('.tm-open-led').href = url.led;
  app.querySelector('.tm-open-adm').href = '/admin?partida=' + game.id;
  pointed = '';
}

// Tamanho de cada tela: as três cabem juntas na janela; em telas estreitas ficam uma embaixo da outra.
function fit() {
  const stage = app.querySelector('.tm-stage');
  if (!stage) return;
  const wide = stage.clientWidth;
  const stacked = wide < 640;
  const ratio = name => SCREENS[name][0] / SCREENS[name][1];
  const width = {};
  if (stacked) Object.assign(width, { led: wide, cel: Math.min(wide * .8, 330), adm: wide });
  else {
    const high = Math.max(600, innerHeight - stage.getBoundingClientRect().top - scrollY - 18) - GAP - LABEL * 2;
    const low = Math.min(high * .56, (wide - 28) / (ratio('cel') + ratio('adm')));
    Object.assign(width, { cel: low * ratio('cel'), adm: low * ratio('adm'), led: Math.min(wide, (high - low) * ratio('led')) });
  }
  for (const name in width) {
    const box = app.querySelector('.tm-' + name + ' .tm-screen');
    box.style.width = width[name] + 'px';
    box.style.height = width[name] / ratio(name) + 'px';
    Object.assign(box.firstElementChild.style, { width: SCREENS[name][0] + 'px', height: SCREENS[name][1] + 'px', transform: 'scale(' + width[name] / SCREENS[name][0] + ')' });
  }
  // Fios: do tablet e do celular até o telão, e entre os dois.
  const wires = app.querySelector('.tm-wires');
  const from = stage.getBoundingClientRect();
  const at = name => { const r = app.querySelector('.tm-' + name + ' .tm-screen').getBoundingClientRect(); return { l: r.left - from.left, r: r.right - from.left, t: r.top - from.top, b: r.bottom - from.top, x: (r.left + r.right) / 2 - from.left, y: (r.top + r.bottom) / 2 - from.top }; };
  const [led, cel, adm] = [at('led'), at('cel'), at('adm')];
  const rise = (a, b) => 'M' + a.x + ' ' + a.t + 'C' + a.x + ' ' + (a.t - GAP * .6) + ' ' + b + ' ' + (led.b + GAP * .6) + ' ' + b + ' ' + led.b;
  const flip = (a, b) => 'M' + a.r + ' ' + a.y + 'L' + b.l + ' ' + b.y;
  const paths = { 'cel-led': rise(cel, Math.max(led.l + 40, Math.min(led.r - 40, cel.x))), 'adm-led': rise(adm, Math.max(led.l + 40, Math.min(led.r - 40, adm.x))), 'cel-adm': flip(cel, adm), 'adm-cel': 'M' + adm.l + ' ' + adm.y + 'L' + cel.r + ' ' + cel.y };
  wires.toggleAttribute('hidden', stacked);
  for (const name in paths) for (const node of wires.querySelectorAll('.w-' + name + ',.go-' + name)) node.setAttribute('d', paths[name]);
}

function layout() {
  const screen = (name, title, link = '') => '<figure class="tm-' + name + '"><div class="tm-screen"><iframe title="' + title + '"></iframe></div><figcaption>' + title + link + '</figcaption></figure>';
  const open = (name, text) => ' <a class="tm-open-' + name + '" target="_blank" rel="noopener">' + text + '</a>';
  app.innerHTML = topbar('<a href="/admin" class="button small">Partidas</a>') + '<main class="tm"><aside class="tm-guide"><div class="tm-guide-main" aria-live="polite"></div>'
    + '<details class="tm-more"><summary>Mais opções</summary><div class="stack"><div><b>Ir direto para uma tela</b><div class="tm-views">' + VIEWS.map(([id, name]) => '<button type="button" class="small" data-view="' + id + '">' + name + '</button>').join('') + '</div></div>'
    + '<label>Jogadores simulados<select name="size">' + SIZES.map(value => '<option' + (value === size ? ' selected' : '') + ' value="' + value + '">' + new Intl.NumberFormat('pt-BR').format(value) + '</option>').join('') + '</select></label>'
    + button('restart', 'Recomeçar a partida', 'small') + '<p>Nada daqui aparece para o público do evento.</p></div></details></aside>'
    + '<div class="tm-stage"><svg class="tm-wires" aria-hidden="true">' + ['cel-led', 'adm-led', 'cel-adm'].map(name => '<path class="w-' + name + '"/>').join('')
    + ['cel-led', 'adm-led', 'cel-adm', 'adm-cel'].map(name => '<path class="go-' + name + '" pathLength="100"/>').join('') + '</svg>'
    + screen('led', 'Telão', open('led', 'Abrir em tela cheia')) + '<p class="tm-signal" role="status"></p>'
    + '<div class="tm-hands">' + screen('cel', 'Celular do jogador') + screen('adm', 'Tablet do administrador', open('adm', 'Abrir o painel completo')) + '</div>'
    + '<div class="tm-ring" hidden></div></div></main>';
  fit();
  guide();
}

async function restart() {
  const id = ++run;
  working = true;
  tour = false;
  ended = false;
  free = false;
  at = 0;
  try {
    await newTest();
    if (!stale(id)) { frames(); app.querySelector('.tm-signal').classList.remove('is-on'); }
  } finally {
    if (!stale(id)) working = false;
  }
  guide();
}

export async function startTest() {
  try {
    await api('admin');   // confere a senha e garante os decks que vêm com o jogo
  } catch (error) {
    if (error.status === 401) { loginPage('admin', '', startTest); return; }
    app.innerHTML = topbar() + '<main class="wrap narrow"><p>' + esc(error.message) + '</p></main>';
    return;
  }
  layout();
  await restart().catch(error => inform(error.message, true));
  new ResizeObserver(fit).observe(app.querySelector('.tm-stage'));
  addEventListener('resize', fit);
  document.fonts?.ready.then(fit);
  const loop = () => follow().catch(() => {}).finally(() => setTimeout(loop, 800));
  loop();
  setInterval(() => { watchChanges(); check(); }, 250);
  const draw = () => { point(); requestAnimationFrame(draw); };
  draw();
  const failed = error => inform(error.message, true);
  app.addEventListener('change', event => {
    if (event.target.name !== 'size') return;
    size = Number(event.target.value);
    restart().catch(failed);
  });
  app.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target || !game) return;
    if (target.dataset.view) { tour = watching = false; free = true; guide(); go(target.dataset.view); return; }
    const command = target.dataset.tour;
    if (command === 'start' || command === 'watch') { target.disabled = true; startTour(command === 'watch').catch(failed); }
    if (command === 'help') help();
    if (command === 'next') nextStep();
    if (command === 'pause') { watching = false; guide(); }
    if (command === 'leave') { tour = watching = false; free = true; guide(); }
    if (command === 'restart') { watching = false; restart().then(() => { free = true; }).catch(failed); }
  });
}
