// Blocos do Luau: grupos fixos em que os jogadores se dividem (Cada um por si com game.blocks ligado).
// Usado pelo servidor e pelas telas (o empacotador inclui este arquivo nos dois).
export const BLOCKS = [
  { id: 'abc', name: 'ABC' },
  { id: 'diadema', name: 'Diadema' },
  { id: 'guarulhos', name: 'Guarulhos' },
  { id: 'itaquera', name: 'Itaquera' },
  { id: 'jundiai', name: 'Jundiaí' },
  { id: 'mogi', name: 'Mogi das Cruzes' },
  { id: 'osasco', name: 'Osasco' },
  { id: 'sbc', name: 'São Bernardo' },
  { id: 'templo', name: 'Templo de Salomão' },
  { id: 'leste', name: 'Zona Leste' },
  { id: 'norte', name: 'Zona Norte' },
  { id: 'sul', name: 'Zona Sul' },
];
export const BLOCK_IDS = BLOCKS.map(block => block.id);
export const blockName = id => BLOCKS.find(block => block.id === id)?.name || '';

// O que o administrador pode pôr no telão. pick: a visão é de um bloco (vazio = o que está ganhando);
// all: também aceita "todos"; scores: mostra pontos.
export const SHOWS = [
  { id: 'mapa', name: 'Mapa com os jogadores', hint: 'A região em 3D, cada luz é uma pessoa' },
  { id: 'blocos', name: 'Disputa dos blocos', hint: 'Todos os blocos, do 1º ao último', scores: true },
  { id: 'lider', name: 'Quem está na frente', hint: 'O bloco e os 10 primeiros dele', pick: true, all: true, scores: true },
  { id: 'melhor', name: 'Melhor jogador do bloco', hint: 'O destaque do bloco', pick: true, scores: true },
  { id: 'geral', name: 'Melhor jogador geral', hint: 'O 1º entre todos os blocos e o top 20', scores: true },
  { id: 'campeoes', name: 'Campeão de cada bloco', hint: 'O melhor de cada bloco, lado a lado', scores: true },
  { id: 'mural', name: 'Mural de nomes', hint: 'Todos os jogadores, em páginas', pick: true, all: true },
];

// Todos os blocos com jogadores, pontos (soma de todos os jogadores do bloco) e colocação (empatados dividem a posição), do 1º ao último.
export function blockBoard(players, read = person => person) {
  const sums = new Map(BLOCKS.map(block => [block.id, { id: block.id, players: 0, total: 0 }]));
  for (const item of players) {
    const person = read(item);
    const sum = sums.get(person.block);
    if (sum) { sum.players++; sum.total += person.score || 0; }
  }
  const board = [...sums.values()].map(sum => ({ id: sum.id, players: sum.players, points: sum.total }));
  board.sort((a, b) => b.points - a.points || b.players - a.players);
  board.forEach((item, index) => { item.rank = index && item.points === board[index - 1].points ? board[index - 1].rank : index + 1; });
  return board;
}
