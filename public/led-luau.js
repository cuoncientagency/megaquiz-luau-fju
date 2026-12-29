// Telão dos blocos (Luau): o mapa 3D fica sempre no ar e cada visualização é um voo de câmera com um painel por cima.
// Todos os rankings são montados aqui, com a lista compacta que só o telão recebe (/api/game/:id/telao).
import { gsap } from 'gsap';
import { createMap, TONES, ANCHORS } from './led-mapa.js';
import { BLOCKS, BLOCK_IDS, blockName, blockBoard } from '../worker/blocos.js';
import { esc, logo, BRAND } from './ui.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const number = value => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value);
const plural = (count, one, many) => number(count) + ' ' + (count === 1 ? one : many);
const compareNames = new Intl.Collator('pt-BR').compare;

// Segue o relógio real: em computador lento a animação pula quadros, mas nunca atrasa a troca de tela.
gsap.ticker.lagSmoothing(0);

// Colocação: mais pontos; depois, menos tempo nas respostas certas; iguais nos dois dividem a posição.
function ranked(items) {
  items.sort((a, b) => b.points - a.points || (a.time || 0) - (b.time || 0) || compareNames(a.name, b.name));
  items.forEach((item, index) => { item.rank = index && item.points === items[index - 1].points && item.time === items[index - 1].time ? items[index - 1].rank : index + 1; });
  return items;
}
const asPlayer = ([name, block, points, time]) => ({ name, time, block: BLOCK_IDS[block], points });

export function createLuau(arena, { lite = false } = {}) {
  const still = reduced.matches;
  const layer = document.createElement('div');
  layer.className = 'luau';
  layer.innerHTML = '<div class="luau-sky"><i class="luau-moon"></i></div><canvas class="luau-map"></canvas><div class="luau-labels"></div><div class="luau-veil"></div>' + logo('luau-logo').replace('/logo.webp', '/logo-telao.webp')
    + '<div class="luau-ui"></div><div class="luau-stripes">' + BLOCK_IDS.map(id => '<i class="b-' + id + '"></i>').join('') + '</div>';
  arena.prepend(layer);
  const ui = layer.querySelector('.luau-ui');
  const labels = layer.querySelector('.luau-labels');
  const map = createMap(layer.querySelector('.luau-map'), { lite, still });
  let data = { people: [], scores: false };
  let board = blockBoard([]);
  let show = null;
  let key = '';
  let shownKey = '';
  let mural = null;
  let arrivals = [];
  let shownTotal = 0;

  // Rótulos dos blocos, presos ao mapa.
  const tags = BLOCK_IDS.map(id => {
    const node = document.createElement('div');
    node.className = 'map-tag b-' + id;
    node.innerHTML = '<strong>' + esc(blockName(id)) + '</strong><span></span>';
    labels.append(node);
    return node;
  });
  // Nomes que acendem sobre a luz de cada pessoa.
  const names = Array.from({ length: 26 }, () => {
    const node = document.createElement('div');
    node.className = 'map-name';
    node.hidden = true;
    labels.append(node);
    return { node, index: -1, until: 0 };
  });

  // O Templo fica no meio da cidade: a etiqueta dele sobe pelo facho de luz, acima do bloco mais alto.
  const anchor = (id, index) => {
    const [x, y, lift] = ANCHORS[id];
    return map.project(x, y, id === 'templo' ? Math.max(...map.view.heights) + (show?.view === 'blocos' ? lift + 4 : lift) * map.reach : map.view.heights[index] + lift);
  };
  const position = (node, [x, y], shift) => { node.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) translate(-50%,' + shift + ')'; };
  const locate = spot => map.project(spot[0], spot[1], map.view.heights[spot[3]] + spot[2] * .5 + .6);
  map.onFrame = () => {
    if (!layer.classList.contains('has-tags')) return;
    BLOCK_IDS.forEach((id, index) => {
      position(tags[index], anchor(id, index), '-100%');
    });
    for (const item of names) {
      if (item.index < 0) continue;
      const spot = map.spot(item.index);
      if (spot) position(item.node, locate(spot), '-150%');
    }
  };

  // A cada instante, troca alguns nomes: quem acabou de entrar passa na frente; depois, sorteio entre todos.
  function nameTick() {
    if (show?.view !== 'mapa' || !data.people.length) return;
    const now = performance.now();
    for (const item of names) if (item.index >= 0 && now > item.until) {
      item.index = -1;
      gsap.to(item.node.firstChild, { opacity: 0, duration: .3, onComplete: () => { if (item.index < 0) item.node.hidden = true; } });
    }
    for (let i = 0; i < 3; i++) {
      const free = names.find(item => item.index < 0 && item.node.hidden);
      if (!free) return;
      // Procura alguém cuja luz esteja longe dos nomes e etiquetas já na tela, para nenhum cobrir o outro.
      const taken = [...names.filter(item => item.index >= 0).map(item => locate(map.spot(item.index))), ...BLOCK_IDS.map(anchor)];
      const gap = Math.min(layer.clientWidth / 100, layer.clientHeight / 56);
      let index = -1;
      for (let attempt = 0; attempt < 14 && index < 0; attempt++) {
        const candidate = arrivals.length ? arrivals.shift() : Math.floor(Math.random() * data.people.length);
        const [x, y] = locate(map.spot(candidate));
        if (!taken.some(([tx, ty]) => Math.abs(tx - x) < gap * 10.5 && Math.abs(ty - y) < gap * 2.4)) index = candidate;
      }
      if (index < 0) return;
      free.index = index;
      free.until = now + 3600;
      free.node.hidden = false;
      free.node.className = 'map-name b-' + BLOCK_IDS[data.people[index][1]];
      free.node.innerHTML = '<span>' + esc(data.people[index][0]) + '</span>';
      position(free.node, locate(map.spot(index)), '-150%');
      gsap.fromTo(free.node.firstChild, { opacity: 0, scale: .4 }, { opacity: 1, scale: 1, duration: still ? 0 : .5, ease: 'back.out(2)' });
    }
  }
  setInterval(nameTick, 420);
  if (!still) setInterval(() => { if (map.running) map.wave(); }, 7000);

  // ---------- conteúdo das visualizações ----------
  const players = block => data.people.filter(person => !block || person[1] === BLOCK_IDS.indexOf(block)).map(asPlayer);
  const row = (item, extra = '') => '<li class="b-' + item.block + '"><b class="lr-rank">' + item.rank + 'º</b><span class="lr-name">' + esc(item.name) + (extra ? '<small>' + extra + '</small>' : '') + '</span><b class="lr-points">' + number(item.points) + '</b></li>';
  const heading = (title, detail = '', block = '') => '<header class="lu-head' + (block ? ' b-' + block : '') + '"><h1>' + title + '</h1>' + (detail ? '<p>' + detail + '</p>' : '') + '</header>';
  const empty = text => '<p class="lu-empty">' + text + '</p>';
  const place = item => '<span class="lu-place">' + item.rank + 'º lugar</span>';
  const leading = () => board[0].id;

  const views = {
    mapa(state) {
      const most = Math.max(1, ...board.map(item => item.players));
      return '<section class="lu-side lu-left">' + logo('lu-brand').replace('/logo.webp', '/logo-telao.webp') + (state.title === BRAND ? '' : '<h1 class="lu-title">' + esc(state.title) + '</h1>') + '<p class="lu-count"><b data-count="' + data.people.length + '">' + number(data.people.length) + '</b><span>' + (data.people.length === 1 ? 'jogador' : 'jogadores') + '</span></p>'
        + '</section>'
        + '<section class="lu-side lu-right"><ul class="lu-crowd">' + BLOCKS.map(({ id, name }) => {
          const { players: count } = board.find(item => item.id === id);
          return '<li class="b-' + id + '"><span>' + esc(name) + '</span><b data-count="' + count + '">' + number(count) + '</b><i class="bar"><i data-size="' + count / most + '"></i></i></li>';
        }).join('') + '</ul></section>';
    },
    blocos() {
      const top = Math.max(.1, ...board.map(item => item.points));
      return heading('Disputa dos blocos', 'Soma dos pontos de todos os jogadores') + '<section class="lu-side lu-race"><ol>' + board.map((item, index) => '<li class="b-' + item.id + (index ? '' : ' is-first') + '">'
        + '<b class="race-rank">' + item.rank + 'º</b><div class="race-body"><span class="race-name">' + esc(blockName(item.id)) + '</span><i class="bar"><i data-size="' + item.points / top + '"></i></i><small>' + plural(item.players, 'jogador', 'jogadores') + '</small></div>'
        + '<b class="race-points" data-count="' + item.points + '">' + number(item.points) + '</b></li>').join('') + '</ol></section>';
    },
    lider(state) {
      // Todos os blocos de uma vez: a colocação de cada um e os três primeiros dele.
      if (state.block === 'todos') {
        return heading('Quem está na frente', 'Os três primeiros de cada bloco') + '<ol class="lu-all">' + board.map(item => {
          const top = ranked(players(item.id)).slice(0, 3);
          return '<li class="b-' + item.id + '"><header><b>' + item.rank + 'º</b><strong>' + esc(blockName(item.id)) + '</strong><span>' + number(item.points) + '</span></header>'
            + (top.length ? '<ol>' + top.map(person => '<li><i>' + person.rank + 'º</i><span>' + esc(person.name) + '</span><b>' + number(person.points) + '</b></li>').join('') + '</ol>' : '<p>Ninguém ainda</p>') + '</li>';
        }).join('') + '</ol>';
      }
      const item = board.find(entry => entry.id === state.block);
      const list = ranked(players(state.block)).slice(0, 10);
      return '<section class="lu-hero b-' + state.block + '">' + place(item) + '<h1>' + esc(blockName(state.block)) + '</h1><p class="lu-figure"><b data-count="' + item.points + '">' + number(item.points) + '</b> pontos</p><p class="lu-note">' + plural(item.players, 'jogador', 'jogadores') + '</p></section>'
        + '<section class="lu-side lu-top10 b-' + state.block + '"><h2>Quem está na frente</h2>' + (list.length ? '<ol class="lu-list">' + list.map(person => row(person)).join('') + '</ol>' : empty('Ninguém neste bloco ainda.')) + '</section>';
    },
    melhor(state) {
      const list = ranked(players(state.block)).slice(0, 5);
      const [best, ...rest] = list;
      if (!best) return heading(esc(blockName(state.block)), 'Melhor jogador do bloco', state.block) + empty('Ninguém neste bloco ainda.');
      return '<section class="lu-star b-' + state.block + '"><span class="lu-place">Melhor jogador, ' + esc(blockName(state.block)) + '</span><h1 data-fit>' + esc(best.name) + '</h1>'
        + '<p class="lu-figure"><b data-count="' + best.points + '">' + number(best.points) + '</b> pontos</p></section>'
        + (rest.length ? '<ol class="lu-chase b-' + state.block + '">' + rest.map(person => row(person)).join('') + '</ol>' : '');
    },
    geral() {
      const list = ranked(players()).slice(0, 20);
      if (!list.length) return heading('Melhor de todos os blocos') + empty('Ainda não há jogadores.');
      const [best, ...rest] = list;
      return '<section class="lu-hero is-solo b-' + best.block + '"><span class="lu-place">Melhor de todos os blocos</span><h1 data-fit>' + esc(best.name) + '</h1><p class="lu-note">' + esc(blockName(best.block)) + '</p>'
        + '<p class="lu-figure"><b data-count="' + best.points + '">' + number(best.points) + '</b> pontos</p></section>'
        + '<section class="lu-side lu-wide"><ol class="lu-list is-double" data-rows="10">' + rest.map(person => row(person, esc(blockName(person.block)))).join('') + '</ol></section>';
    },
    campeoes() {
      const best = BLOCK_IDS.map(id => ranked(players(id))[0]).filter(Boolean);
      ranked(best);
      if (!best.length) return heading('Campeão de cada bloco') + empty('Ainda não há jogadores.');
      return heading('Campeão de cada bloco') + '<ol class="lu-champions">' + best.map((person, index) => '<li class="b-' + person.block + ' step-' + (index + 1) + '"><b class="champ-rank">' + person.rank + 'º</b><strong>' + esc(person.name) + '</strong>'
        + '<b class="champ-points" data-count="' + person.points + '">' + number(person.points) + '</b><span>' + esc(blockName(person.block)) + '</span></li>').join('') + '</ol>';
    },
    mural(state) {
      const all = state.block === 'todos';
      const count = all ? data.people.length : board.find(item => item.id === state.block).players;
      return heading(all ? 'Todos os jogadores' : esc(blockName(state.block)), plural(count, 'jogador', 'jogadores') + '<span class="mural-page"></span>', all ? '' : state.block) + '<canvas class="lu-mural"></canvas>';
    },
  };

  // Enquadramento de cada visualização: bloco em foco, deslocamento do mapa e quanto escurecer.
  const wide = () => arena.clientWidth / arena.clientHeight > 2;
  const frames = {
    mapa: () => ({ shift: -.035, lift: .01, zoom: wide() ? 1.28 : 1, veil: 0, tags: 'players' }),
    blocos: () => ({ shift: wide() ? -.26 : -.27, lift: .05, zoom: wide() ? 1.05 : .82, veil: 0, tags: 'points', rise: true }),
    lider: state => state.block === 'todos' ? { shift: 0, veil: .78 } : { block: state.block, shift: -.22, lift: -.13, veil: .3 },
    melhor: state => ({ block: state.block, shift: 0, veil: .68 }),
    geral: () => ({ block: '', shift: -.22, veil: .55 }),
    campeoes: () => ({ shift: 0, veil: .55, rise: true }),
    mural: state => ({ block: state.block === 'todos' ? '' : state.block, shift: 0, veil: .82 }),
    fundo: () => ({ shift: 0, veil: .62 }),
  };

  // Mural: nomes desenhados em canvas, do maior tamanho que couber. Passa de página sozinho quando não cabem todos.
  function startMural(block) {
    const canvas = ui.querySelector('.lu-mural');
    const context = canvas.getContext('2d');
    const people = players(block === 'todos' ? '' : block);
    if (data.scores) ranked(people);
    const ratio = Math.min(devicePixelRatio, 2);
    const run = { stop: false, page: 0, progress: { value: 0 } };
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    context.scale(ratio, ratio);
    const tall = arena.clientHeight;
    const smallest = Math.max(8, tall * .0135);
    // Largura da coluna pelo tamanho real dos nomes (9 em cada 10 cabem inteiros; os maiores levam reticências).
    context.font = '600 100px Outfit, sans-serif';
    const widths = people.slice(0, 1500).map(person => context.measureText(person.name).width / 100).sort((a, b) => a - b);
    const span = Math.max(4, Math.min(16, (widths[Math.floor(widths.length * .9)] || 6) + (data.scores ? 3 : 1.1)));
    const fit = Math.sqrt(width * height / (Math.max(1, people.length) * 1.5 * span));
    const size = Math.max(smallest, Math.min(tall * .05, fit));
    const columns = Math.max(1, Math.floor(width / (size * span)));
    const rows = Math.max(1, Math.floor(height / (size * 1.5)));
    const perPage = columns * rows;
    const pages = Math.max(1, Math.ceil(people.length / perPage));
    const cellWidth = width / columns;
    const cellHeight = height / rows;
    const font = '600 ' + size + 'px Outfit, sans-serif';
    context.font = font;
    const texts = people.map(person => {
      let name = person.name;
      const room = cellWidth - size * (data.scores ? 2.9 : .9);
      if (context.measureText(name).width > room) { while (name.length > 1 && context.measureText(name + '…').width > room) name = name.slice(0, -1); name = name.trimEnd() + '…'; }
      return name;
    });
    const paint = () => {
      const { value } = run.progress;
      context.clearRect(0, 0, width, height);
      context.font = font;
      context.textBaseline = 'middle';
      const start = run.page * perPage;
      for (let at = 0; at < perPage && start + at < people.length; at++) {
        const column = Math.floor(at / rows);
        const line = at % rows;
        const delay = (column / columns * .6 + line / rows * .4) * .65;
        const local = Math.max(0, Math.min(1, (value - delay) / .35)) * (value > 1 ? Math.max(0, 1 - Math.max(0, (value - 1 - delay) / .35)) : 1);
        if (!local) continue;
        const person = people[start + at];
        const x = column * cellWidth + size * .3;
        const y = line * cellHeight + cellHeight / 2 + (1 - local) * size;
        context.globalAlpha = local;
        const front = data.scores && person.rank <= 3 && person.points > 0;
        context.fillStyle = TONES[person.block];
        if (front) { context.globalAlpha = local * .24; context.beginPath(); context.roundRect(x - size * .3, y - cellHeight * .46, cellWidth - size * .3, cellHeight * .92, size * .3); context.fill(); context.globalAlpha = local; }
        else context.fillRect(x - size * .28, y - size * .42, size * .12, size * .84);
        context.fillStyle = '#f7f3ff';
        context.textAlign = 'left';
        context.fillText(texts[start + at], x + size * .15, y);
        if (data.scores) { context.fillStyle = TONES[person.block]; context.textAlign = 'right'; context.fillText(number(person.points), (column + 1) * cellWidth - size * .7, y); }
      }
      context.globalAlpha = 1;
    };
    const counter = ui.querySelector('.mural-page');
    const turnPage = () => {
      if (run.stop) return;
      counter.textContent = pages > 1 ? ', página ' + (run.page + 1) + ' de ' + pages : '';
      run.progress.value = 0;
      run.tween = gsap.to(run.progress, { value: 1, duration: still ? 0 : 1.6, ease: 'none', onUpdate: paint, onComplete: () => {
        paint();
        if (pages === 1) return;
        run.timer = setTimeout(() => {
          run.tween = gsap.to(run.progress, { value: 2, duration: still ? 0 : .9, ease: 'none', onUpdate: paint, onComplete: () => { run.page = (run.page + 1) % pages; turnPage(); } });
        }, 8000);
      } });
    };
    document.fonts.ready.then(turnPage);
    run.end = () => { run.stop = true; run.tween?.kill(); clearTimeout(run.timer); };
    return run;
  }

  // Números contam até o valor e barras crescem a partir do que já estava na tela.
  function animate(first, before) {
    const time = still ? 0 : first ? 1.5 : .8;
    ui.querySelectorAll('[data-count]').forEach((node, index) => {
      const to = Number(node.dataset.count);
      const from = first ? 0 : before.counts[index] ?? to;
      if (from === to && !first) return;
      const value = { at: from };
      gsap.to(value, { at: to, duration: time, ease: 'power2.out', onUpdate: () => { node.textContent = number(Number.isInteger(to) ? Math.round(value.at) : Math.round(value.at * 100) / 100); }, onComplete: () => { node.textContent = number(to); } });
    });
    ui.querySelectorAll('[data-size]').forEach((node, index) => {
      gsap.fromTo(node, { scaleX: first ? 0 : before.sizes[index] ?? 0 }, { scaleX: Math.max(.004, Number(node.dataset.size)), duration: time, ease: 'power3.out', delay: first && !still ? .35 + index * .08 : 0 });
    });
    // Nome em destaque: diminui até caber em duas linhas.
    ui.querySelectorAll('[data-fit]').forEach(node => { let size = 1; while (size > .4 && node.getBoundingClientRect().height > parseFloat(getComputedStyle(node).fontSize) * 2.3) { size -= .06; node.style.setProperty('--fit', size); } });
    ui.querySelectorAll('[data-rows]').forEach(node => node.style.setProperty('--rows', node.dataset.rows));
    if (!first || still) return;
    gsap.from(ui.querySelectorAll('.lu-head, .lu-brand, .lu-title, .lu-count, .lu-place, .lu-hero h1, .lu-star h1, .lu-figure, .lu-note, .lu-top10 h2'), { opacity: 0, y: '2.4vh', duration: .8, stagger: .08, ease: 'power3.out', delay: .45 });
    gsap.from(ui.querySelectorAll('.lu-crowd > li, .lu-race li, .lu-list > li, .lu-chase > li, .lu-all > li'), { opacity: 0, x: '3vw', duration: .7, stagger: .05, ease: 'power3.out', delay: .5 });
    gsap.from(ui.querySelectorAll('.lu-champions > li'), { yPercent: 110, opacity: 0, duration: 1, stagger: { amount: .8, from: 'end' }, ease: 'back.out(1.2)', delay: .5 });
  }

  // Troca de visualização: faixas nas cores dos blocos varrem a tela.
  function stripes() {
    if (still || lite) return;
    const bars = layer.querySelectorAll('.luau-stripes i');
    gsap.killTweensOf(bars);
    gsap.timeline().set(bars, { xPercent: -130, visibility: 'visible' }).to(bars, { xPercent: 130, duration: 1.05, ease: 'power2.inOut', stagger: { amount: .3 } }).set(bars, { visibility: 'hidden' });
  }

  function render(first) {
    const before = { counts: [...ui.querySelectorAll('[data-count]')].map(node => Number(node.dataset.count)), sizes: [...ui.querySelectorAll('[data-size]')].map(node => Number(node.dataset.size)) };
    mural?.end();
    mural = null;
    gsap.killTweensOf(ui.querySelectorAll('*'));
    ui.innerHTML = views[show.view] ? views[show.view](show) : '';
    layer.dataset.view = show.view;
    layer.classList.toggle('has-head', Boolean(ui.querySelector('.lu-head')));
    animate(first, before);
    if (show.view === 'mural') mural = startMural(show.block);
    const frame = frames[show.view](show);
    const top = Math.max(.1, ...board.map(item => item.points));
    map.heights(BLOCK_IDS.map(id => frame.rise && top > .1 ? 1.2 + 9 * (BLOCK_IDS.length - board.find(item => item.id === id).rank) / BLOCK_IDS.length : 1.2));
    layer.classList.toggle('has-tags', Boolean(frame.tags));
    if (frame.tags) BLOCK_IDS.forEach((id, index) => {
      const item = board.find(entry => entry.id === id);
      tags[index].querySelector('span').textContent = frame.tags === 'points' ? item.rank + 'º' : number(item.players);
    });
    if (!first) return;
    for (const item of names) { item.index = -1; item.node.hidden = true; }
    map.focus(frame.block || '', { shift: arena.clientWidth < arena.clientHeight ? 0 : frame.shift, lift: (frame.lift || 0) - (arena.clientWidth < arena.clientHeight ? .09 : 0), zoom: frame.zoom || 1 });
    gsap.to(layer.querySelector('.luau-veil'), { opacity: frame.veil, duration: still ? 0 : .8 });
  }

  let timer;
  let entering = false;   // a visualização nova ainda espera as faixas passarem
  return {
    // next: { view, block, at, title } ou null para esconder; crowd: lista de jogadores.
    update(next, crowd) {
      const fresh = crowd.people !== data.people || crowd.version !== data.version;
      if (fresh) {
        const reset = crowd.version !== data.version;
        const known = reset ? crowd.people.length : shownTotal;
        for (let i = Math.max(known, crowd.people.length - 40); i < crowd.people.length; i++) arrivals.push(i);
        arrivals = arrivals.slice(-60);
        data = { ...crowd };
        board = blockBoard(data.people, person => ({ block: BLOCK_IDS[person[1]], score: person[2] }));
        map.setPeople(data.people, reset);
        shownTotal = data.people.length;
      }
      layer.classList.toggle('on', Boolean(next));
      if (!next) { show = null; key = shownKey = ''; entering = false; map.stop(); mural?.end(); mural = null; return; }
      map.start();
      const block = next.block || (['lider', 'melhor', 'mural'].includes(next.view) ? leading() : '');
      const nextKey = next.view + ':' + block + ':' + (next.at || 0);
      const first = nextKey !== key || entering;
      show = { ...next, block };
      if (!first && !fresh) return;
      key = nextKey;
      clearTimeout(timer);
      if (nextKey !== shownKey && next.view !== 'fundo') stripes();
      shownKey = nextKey;
      // O mural só recomeça quando muda de tela: gente entrando não o faz piscar.
      if (!first && next.view === 'mural') return;
      if (first && !still && !lite && next.view !== 'fundo') { entering = true; timer = setTimeout(() => { entering = false; render(true); }, 330); } else render(first);
    },
  };
}
