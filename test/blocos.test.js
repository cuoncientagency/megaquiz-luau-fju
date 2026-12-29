import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, control, joinEasy, answer, snapshot, crowd, sharedPlayerView, personalView } from '../worker/game.js';
import { blockBoard, BLOCKS, BLOCK_IDS } from '../worker/blocos.js';

const zero = () => 0;
const bank = [{ id: 'q1', prompt: 'P', options: ['a', 'b'], correct: 0 }, { id: 'q2', prompt: 'P2', options: ['a', 'b'], correct: 0 }];
function luau() {
  const game = newGame({ mode: 'easy', title: 'Luau', blocks: true }, 1000);
  return game;
}

test('Blocos: entrada pede só nome e bloco', () => {
  const game = luau();
  assert.throws(() => joinEasy(game, { name: 'Ana' }), /bloco/);
  assert.throws(() => joinEasy(game, { name: 'Ana', block: 'centro' }), /bloco/);
  const token = joinEasy(game, { name: 'Ana', block: 'sul', church: 'Grajaú' });
  joinEasy(game, { name: 'Bia', block: 'templo' });
  const { me } = snapshot(game, 'player', token, 1000);
  assert.equal(me.block, 'sul');
  assert.equal(me.church, undefined);
});

test('Blocos: o bloco vale a soma dos seus jogadores; empate divide a posição', () => {
  const people = [{ block: 'sul', score: 10 }, { block: 'sul', score: 0 }, { block: 'sul', score: 5 }, { block: 'leste', score: 8 }];
  assert.deepEqual(blockBoard(people).slice(0, 3).map(item => [item.id, item.points, item.rank]), [['sul', 15, 1], ['leste', 8, 2], ['abc', 0, 3]]);
  assert.deepEqual(blockBoard([]).map(item => item.rank), BLOCK_IDS.map(() => 1));
});

test('Blocos: telão recebe a lista por partes e sem pontos quando o ranking está oculto', () => {
  const game = luau();
  for (let i = 0; i < 6; i++) joinEasy(game, { name: 'P' + i, block: BLOCK_IDS[i % BLOCK_IDS.length] });
  game.players[0].score = 9;
  const first = crowd(game);
  assert.equal(first.people.length, 6);
  assert.equal(first.people[0][2], 0);
  joinEasy(game, { name: 'Novo', block: 'sul' });
  const more = crowd(game, 6, first.key);
  assert.deepEqual(more.people, [['Novo', BLOCK_IDS.indexOf('sul'), 0]]);
  // Visualização com pontos escolhida pelo administrador: a lista volta inteira, com pontos.
  control(game, { action: 'show', view: 'geral' }, bank, 1000, zero);
  const scored = crowd(game, 7, first.key);
  assert.equal(scored.from, 0);
  assert.equal(scored.people[0][2], 9);
  // Os celulares continuam sem pontos.
  assert.equal(snapshot(game, 'public', '', 1000).blockBoard, undefined);
  control(game, { action: 'removePlayer', id: game.players[2].id }, bank, 1000, zero);
  assert.equal(crowd(game, 6, scored.key).from, 0);
});

test('Blocos: botões do telão valem fora da pergunta aberta e o jogo retoma a cena sozinho', () => {
  const game = luau();
  const token = joinEasy(game, { name: 'Ana', block: 'sul' });
  joinEasy(game, { name: 'Bia', block: 'leste' });
  const act = (action, extra = {}, now = 1000) => control(game, { action, ...extra }, bank, now, zero);
  act('show', { view: 'mapa' });
  assert.equal(snapshot(game, 'led', '', 1000).show.view, 'mapa');
  act('start');
  assert.equal(game.show, null);
  assert.throws(() => act('show', { view: 'nada' }), /desconhecida/);
  assert.throws(() => act('show', { view: 'melhor', block: 'todos' }), /bloco/);
  assert.throws(() => act('show', { view: 'igrejas', block: 'todos' }), /desconhecida/);
  act('show', { view: 'mural', block: 'todos' });
  act('release');
  assert.equal(game.show, null);
  assert.throws(() => act('show', { view: 'blocos' }), /aberta/);
  answer(game, token, { round: game.round.id, choice: 0 }, 2000);
  act('close', {}, 3000);
  act('show', { view: 'mapa' }, 3001);
  assert.throws(() => act('reveal', {}, 1500), /./);   // comando recusado não derruba a visualização
  act('reveal', {}, 3001);
  assert.equal(game.show, null);
  act('ranking', { visible: true });
  const view = snapshot(game, 'player', token, 3001);
  assert.equal(view.blockBoard[0].id, 'sul');
  assert.equal(view.me.blockRank, 1);
  assert.equal(view.show, undefined);
});

test('Blocos: partidas sem blocos não mudam', () => {
  const game = newGame({ mode: 'easy' }, 1);
  joinEasy(game, { name: 'Ana', block: 'sul' });
  assert.equal(game.players[0].block, undefined);
  assert.equal(snapshot(game, 'led', '', 1).blocks, undefined);
  assert.throws(() => control(game, { action: 'show', view: 'mapa' }, [], 1, zero), /blocos/);
});

test('Blocos: visão compartilhada = individual e nada de lista grande no celular', () => {
  const game = luau();
  game.rankingVisible = true;
  for (let i = 0; i < 10_000; i++) { joinEasy(game, { name: 'Jogador ' + i, block: BLOCK_IDS[i % BLOCK_IDS.length] }); game.players[i].score = i % 37; game.players[i].time = i % 11; }
  game.phase = 'final';
  const shared = sharedPlayerView(game, 5);
  for (const i of [0, 7, 9999]) {
    const person = game.players[i];
    assert.deepEqual(JSON.parse(JSON.stringify(personalView(game, shared, person, 5))), JSON.parse(JSON.stringify(snapshot(game, 'player', person.token, 5))));
  }
  assert.ok(JSON.stringify(snapshot(game, 'public', '', 5)).length < 20_000);
  assert.ok(JSON.stringify(snapshot(game, 'led', '', 5)).length < 20_000);
  assert.ok(JSON.stringify(crowd(game)).length < 400_000);
});

test('Blocos: empate em pontos se resolve pelo tempo das respostas certas, igual no telão e no celular', () => {
  const game = luau();
  const slow = joinEasy(game, { name: 'Ana', block: 'sul' });
  const fast = joinEasy(game, { name: 'Zeca', block: 'sul' });
  control(game, { action: 'start' }, bank, 1000, zero);
  control(game, { action: 'ranking', visible: true }, bank, 1000, zero);
  control(game, { action: 'release' }, bank, 1000, zero);
  answer(game, fast, { round: game.round.id, choice: 0 }, 2200);
  answer(game, slow, { round: game.round.id, choice: 0 }, 2700);
  control(game, { action: 'reveal' }, bank, 2800, zero);
  assert.equal(game.players[0].score, game.players[1].score);
  const view = snapshot(game, 'player', slow, 2800);
  assert.deepEqual(view.ranking.map(item => [item.name, item.rank]), [['Zeca', 1], ['Ana', 2]]);
  // O pódio do telão mostra o bloco embaixo do nome.
  assert.ok(view.ranking.every(item => BLOCK_IDS.includes(item.block)));
  assert.equal(view.me.rank, 2);
  assert.equal(view.me.blockRank, 2);
  assert.equal(JSON.stringify(view).includes('"time"'), false);
  assert.deepEqual(crowd(game).people.map(person => person[3]), [17, 12]);
});

test('Modo teste: só a partida de teste aceita simulados, e eles entram, respondem e pontuam', () => {
  const real = luau();
  assert.throws(() => control(real, { action: 'simulate', players: 5 }, bank, 1000, zero), /Modo teste/);
  const game = newGame({ mode: 'easy', title: 'T', blocks: true, test: true }, 1000);
  const random = length => Math.floor(Math.random() * length);
  const act = (input, now = 1000) => control(game, input, bank, now, random);
  act({ action: 'simulate', players: 50 });
  assert.equal(game.players.length, 50);
  assert.ok(game.players.every(person => BLOCK_IDS.includes(person.block)));
  act({ action: 'start' });
  act({ action: 'release' });
  act({ action: 'simulate', answers: 100 }, 3000);
  assert.equal(Object.keys(game.round.answers).length, 50);
  act({ action: 'reveal' }, 3100);
  assert.ok(game.players.some(person => person.score > 0));
  assert.equal(JSON.stringify(snapshot(game, 'admin', '', 3100)).includes('"bot"'), false);
});

test('Blocos: os 12 do evento, cada um com contorno no mapa, e o administrador põe qualquer um no telão', async () => {
  assert.deepEqual(BLOCKS.map(block => block.name), ['ABC', 'Diadema', 'Guarulhos', 'Itaquera', 'Jundiaí', 'Mogi das Cruzes', 'Osasco', 'São Bernardo', 'Templo de Salomão', 'Zona Leste', 'Zona Norte', 'Zona Sul']);
  const { AREAS } = await import('../public/mapa-sp.js');
  const { MINI } = await import('../public/mapa-mini.js');
  for (const id of BLOCK_IDS) assert.ok(AREAS[id]?.length && MINI[id], id);
  const game = luau();
  for (const view of ['lider', 'melhor', 'mural']) for (const block of BLOCK_IDS) {
    control(game, { action: 'show', view, block }, bank, 1000, zero);
    assert.deepEqual([game.show.view, game.show.block], [view, block]);
  }
  control(game, { action: 'show', view: 'lider', block: 'todos' }, bank, 1000, zero);
  assert.equal(game.show.block, 'todos');
});

test('QR Code: só o painel do administrador desenha', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const file of ['app.js', 'led-luau.js', 'teste.js']) assert.doesNotMatch(await readFile(new URL('../public/' + file, import.meta.url), 'utf8'), /\bqr\(|data-qr|qr-box/, file);
});
