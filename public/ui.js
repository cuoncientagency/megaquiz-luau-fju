import QRCode from 'qrcode';

export const modes = { live: 'Live', custom: 'Customizado', easy: 'Cada um por si', squad: 'Todos por um', duel: 'X1', arena: 'Arena' };
// Modos que podem ser etapas de uma Arena.
export const stageModes = ['easy', 'squad', 'duel', 'live'];
export const phases = { setup:'Preparação', intro:'Apresentação', draw:'Jogadores sorteados', open:'Respostas abertas', closed:'Respostas encerradas', revealed:'Resultado liberado', ready:'Próxima rodada', final:'Encerrada' };
export const scenes = { neutral:'Tela neutra', intro:'Apresentação', draw:'Sorteio', question:'Pergunta', result:'Resultado da rodada', standby:'Aguardando', final:'Resultado final' };
export const app = document.getElementById('app');
const notice = document.getElementById('notice');
let noticeTimer;
let skew = 0;
const letters = 'ABCD';

// Ícones desenhados (traço único de 2.5, cantos arredondados) no lugar de caracteres ✓ ✕ ….
const paths = {
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cross: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  wait: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  clock: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9.5 2.5h5M12 2.5v3"/>',
  gauge: '<path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="M12 14.5l4-4.5"/><circle cx="12" cy="15" r="1.2"/>',
};

export function icon(name, label = '') {
  return '<svg class="icon icon-' + name + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"'
    + (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true"') + '>' + paths[name] + '</svg>';
}

// Carimbo "Tempo esgotado": entra uma vez quando o prazo acaba sem todas as respostas.
export function timeUp(className = '') {
  return '<div class="time-up ' + className + '" role="status"><span>' + icon('clock') + 'Tempo esgotado</span></div>';
}

// Mesma regra do servidor para comparar nomes: sem acento, sem maiúscula, sem espaços repetidos.
export function nameKey(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char]);
}

export function inform(message, error = false) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.className = error ? 'error' : '';
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, error ? 6500 : 3800);
}

export async function api(path, input, token) {
  const start = Date.now();
  const headers = token ? { 'X-Quiz-Player': token } : {};
  if (input !== undefined) headers['Content-Type'] = 'application/json';
  // Internet ruim: cada pedido desiste em 9 s para não acumular consultas presas.
  let response;
  try {
    response = await fetch('/api/' + path, {
      headers, method: input === undefined ? 'GET' : 'POST', body: input === undefined ? undefined : JSON.stringify(input),
      signal: AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined, cache: 'no-store',
    });
  } catch {
    const error = new Error('Sem conexão com o servidor. Tentando de novo.');
    error.network = true;
    throw error;
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Falha na conexão. Tente novamente.');
    error.status = response.status;
    error.network = response.status >= 500;
    throw error;
  }
  const clock = data.serverTime ?? data.view?.serverTime;
  if (clock) skew = clock - (start + Date.now()) / 2;
  return data;
}

export const BRAND = 'Quiz na Esplanada';

// Tela da marca: a logo grande sobre os raios e as linhas de neon dela. Tudo em vetor e CSS, para ficar nítido em 4400 x 1800.
export function brandStage() {
  return '<div class="brand-stage"><i class="brand-rays"></i><i class="brand-halo"></i>'
    + '<svg class="brand-neon" viewBox="0 0 2200 900" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="neon-a"><stop stop-color="#ff6a00"/><stop offset="1" stop-color="#ffb300"/></linearGradient><linearGradient id="neon-b"><stop stop-color="#ff6a00"/><stop offset=".5" stop-color="#ff1f7a"/><stop offset="1" stop-color="#c42bff"/></linearGradient></defs>'
    + ['M96 700 40 170Q34 92 112 84L820 34', 'M1380 866 2088 816Q2166 808 2160 730L2104 200'].map((path, index) => '<path class="neon-glow" stroke="url(#neon-' + 'ab'[index] + ')" d="' + path + '"/><path class="neon-core" d="' + path + '"/>').join('')
    + '</svg><img class="brand-logo" src="/logo-telao.webp" width="2600" height="1492" decoding="async" alt="' + BRAND + '"></div>';
}

export function logo(className = '') {
  // ?v=2: os aparelhos guardam a imagem por dias; mude o número quando a logo mudar.
  // Proporção fixa: a tela não pula enquanto a imagem carrega. No telão a versão é a grande.
  return '<img class="' + className + '" src="/logo.webp?v=2" width="640" height="367" decoding="async" alt="' + BRAND + '">';
}

export function topbar(actions = '') {
  return '<header class="topbar"><a href="/" class="wordmark">' + logo() + '</a><nav class="nav" aria-label="Navegação">' + actions + '</nav></header>';
}

export function avatar(person) {
  const initials = person.name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
  return '<div class="avatar" aria-hidden="true">' + (person.photo ? '<img alt="" src="/api/photo/' + esc(person.photo) + '">' : esc(initials)) + '</div>';
}

export function teamName(game, id) {
  return game.teams.find(team => team.id === id)?.name || '';
}

export function address(role, id) {
  return location.origin + '/' + role + (id ? '?partida=' + encodeURIComponent(id) : '');
}

export function loginPage(role, id, onLogin) {
  const title = role === 'led' ? 'Painel de LED' : 'Administração';
  app.innerHTML = topbar() + '<main class="wrap narrow"><form class="card stack auth" id="login">' + logo() + '<h1 class="center">' + title
    + '</h1><label>Senha<input name="password" type="password" autocomplete="current-password" required maxlength="128"></label>'
    + '<button class="primary">Entrar</button></form></main>';
  app.querySelector('#login').onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      await api('auth', { role, password: form.elements.password.value });
      await onLogin(id);
    } catch (error) {
      button.disabled = false;
      inform(error.message, true);
    }
  };
}

export function timeText(ms) {
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits:1, maximumFractionDigits:1 }).format(ms / 1000) + ' s';
}

export function timer(round) {
  return '<div class="timer-line" data-start="' + round.start + '" data-deadline="' + round.deadline
    + '"><progress class="progress" aria-label="Tempo restante"></progress><b></b></div>';
}

export function updateTimers() {
  for (const node of document.querySelectorAll('.timer-line')) {
    const total = Number(node.dataset.deadline) - Number(node.dataset.start);
    const left = Math.max(0, Math.min(total, Number(node.dataset.deadline) - Date.now() - skew));
    const progress = node.querySelector('progress');
    const value = node.querySelector('b');
    progress.max = total;
    progress.value = left;
    value.textContent = Math.ceil(left / 1000) + ' s';
    value.classList.toggle('urgent', left <= 5000);
    node.classList.toggle('bomb', left > 0 && left <= 3000);
    if (!left) document.querySelectorAll('button[data-choice]').forEach(button => { button.disabled = true; });
  }
  for (const node of document.querySelectorAll('.timer-ring[data-deadline]')) {
    const total = Number(node.dataset.deadline) - Number(node.dataset.start);
    const left = Math.max(0, Math.min(total, Number(node.dataset.deadline) - Date.now() - skew));
    node.style.setProperty('--left', String(total ? left / total : 0));
    node.querySelector('b').textContent = String(Math.ceil(left / 1000));
    node.classList.toggle('urgent', left <= 5000);
    node.classList.toggle('bomb', left > 0 && left <= 3000);
  }
}

export function options(round, interact = false) {
  return '<div class="answer-grid">' + round.options.map((option, index) => {
    const selected = round.myAnswer?.choice === index;
    const correct = round.correct === index;
    const revealed = round.correct !== null;
    const wrong = selected && revealed && !correct;
    // Após a liberação, a alternativa certa cresce e as outras recuam.
    const tone = correct ? ' correct' : wrong ? ' wrong' : selected ? ' selected' : revealed ? ' dim' : '';
    const tag = interact ? 'button' : 'div';
    return '<' + tag + ' class="option' + tone + '"' + (interact ? ' type="button" data-choice="' + index + '"' : '')
      + '><b>' + letters[index] + '</b><span>' + esc(option) + '</span>' + (correct ? icon('check', 'Resposta correta') : wrong ? icon('cross', 'Resposta incorreta') : '') + '</' + tag + '>';
  }).join('') + '</div>';
}

export function scoreList(items, page = null, pageSize = 6) {
  const rows = page === null ? items : items.slice(page * pageSize, (page + 1) * pageSize);
  if (!rows.length) return '<p class="muted">Sem participantes no placar.</p>';
  return '<ol class="score-list">' + rows.map(item => '<li><span>' + item.rank + 'º</span><b>' + esc(item.name)
    + '</b><span>' + item.score + ' pts</span></li>').join('') + '</ol>';
}

// QR Code único do evento: sempre /jogador, sem o código da partida. Nunca muda; quem escaneia cai na partida selecionada.
// Só o painel do administrador mostra o QR: ele vai impresso no convite, nunca no telão nem no celular.
// (No Modo teste, o QR leva à partida de teste: dá para participar com o próprio celular.)
let entryUrl = location.origin + '/jogador';
let qrData = '';
let qrLoading = null;
let qrGame = '';
export function testQr(id) { if (qrGame !== id) { qrGame = id; qrData = ''; qrLoading = null; } }

function loadQr() {
  qrLoading ??= api('entrada').then(data => { entryUrl = (data.url || location.origin) + '/jogador' + (qrGame ? '?partida=' + qrGame : ''); })
    .then(() => QRCode.toDataURL(entryUrl, { errorCorrectionLevel:'M', margin:3, width:640 })).then(data => {
      qrData = data;
      for (const image of document.querySelectorAll('img[data-qr]')) image.src = data;
    }).catch(() => {
      qrLoading = null;   // tenta de novo na próxima vez que a tela pedir
      throw new Error('Não foi possível gerar o QR Code.');
    });
  return qrLoading;
}

export function qr() {
  if (!qrData) loadQr().catch(() => {});
  return '<img class="qr" alt="QR Code para entrar no jogo" data-qr' + (qrData ? ' src="' + qrData + '"' : '') + '>';
}

export const entryAddress = () => loadQr().then(() => entryUrl);

// Arquivo para impressão: vetor (SVG), sem perder qualidade em banner.
export async function downloadQr() {
  await loadQr();
  const svg = await QRCode.toString(entryUrl, { type:'svg', errorCorrectionLevel:'Q', margin:4 });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([svg], { type:'image/svg+xml' }));
  link.download = 'qr-code-luau.svg';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

export function stableKey(value) {
  if (!value) return '';
  const { serverTime, ...data } = value;
  return JSON.stringify(data);
}

// Confirmação no visual do jogo (no lugar do confirm() do navegador). O foco começa em "Cancelar":
// um Enter sem querer não confirma. Esc ou clicar fora também cancelam.
// danger: botão de confirmar em vermelho. details: linhas extras (placar, etapa...) em destaque.
export function ask({ title, body = '', confirm = 'Confirmar', cancel = 'Cancelar', danger = false, details = [] }) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'confirm-dialog';
    dialog.setAttribute('aria-labelledby', 'confirm-title');
    dialog.innerHTML = '<form method="dialog" class="stack"><h2 id="confirm-title">' + esc(title) + '</h2>'
      + (body ? '<p class="muted">' + esc(body) + '</p>' : '')
      + (details.length ? '<ul class="confirm-details">' + details.map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>' : '')
      + '<div class="row confirm-actions"><button value="no" autofocus>' + esc(cancel) + '</button>'
      + '<button value="yes" class="' + (danger ? 'danger-solid' : 'primary') + '">' + esc(confirm) + '</button></div></form>';
    document.body.append(dialog);
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close('no'); });
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'yes');
      dialog.remove();
    });
    dialog.showModal();
    dialog.querySelector('[value=no]').focus();
  });
}
