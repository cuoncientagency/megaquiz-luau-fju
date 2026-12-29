# Decisões de produto

## Acesso na versão publicada

- Administração e painel de LED têm senhas independentes, configuradas no ambiente de implantação.
- Em Live, Customizado e X1, o jogador abre a partida selecionada e toca no seu perfil, com nome e foto quando cadastrada.
- No modo Cada um por si, o QR Code é **único e fixo** (`/jogador`, sem código da partida): leva sempre à partida selecionada pelo administrador. O ingresso pede só o nome e, nas partidas com blocos, o bloco numa lista.
- O QR Code **só aparece no painel do administrador**: vai impresso no convite dos jogadores selecionados. Telão e celular nunca o mostram.
- Blocos (12): ABC, Diadema, Guarulhos, Itaquera, Jundiaí, Mogi das Cruzes, Osasco, São Bernardo, Templo de Salomão, Zona Leste, Zona Norte e Zona Sul. No mapa, Jundiaí e Mogi foram aproximados e a zona oeste da capital aparece apagada, sem jogadores.
- Não há igrejas: a disputa é entre os jogadores de cada bloco (decisão do Gui, 24/12/2026).
- O aparelho lembra nome e bloco para a próxima partida.
- Limite por partida: 40 mil jogadores. Acima de poucas centenas, use o servidor Node (`QUIZ_HOT=1`), não a Vercel.
- Um perfil cadastrado pode ser usado por um dispositivo por vez. O administrador pode liberar o perfil para troca de dispositivo.

## Modo teste

`/teste` (senha da administração): telão, dois celulares e o painel do administrador na mesma página, com 100 a 3.000 jogadores simulados e um roteiro por todas as telas. A partida é separada (`game.test`): não aparece na lista, nunca é selecionada para o público e é apagada quando outro teste começa.

## Referências das telas

- **Administrador** cadastra perguntas, jogadores e fotos, monta equipes, escolhe o modo e comanda as fases da partida.
- **LED** mostra apresentação, rodada, resultado ou a logo centralizada, conforme o comando do administrador. No X1, também transmite o sorteio.
- **Jogador** vê as alternativas e a barra regressiva e recebe a confirmação de envio e o feedback após a liberação do resultado.

## X1

O administrador pode reutilizar as equipes do último Live ou de outra partida salva. O sorteio é acionado pelo administrador e transmitido no LED. Cada equipe sorteia primeiro entre jogadores que ainda não participaram do ciclo atual. Os dois duelistas recebem a mesma pergunta. Só o duelista que acerta mais rápido pontua (10 pontos para a equipe dele); se ambos acertarem, vence o menor tempo registrado pelo servidor e só ele pontua. O tempo é registrado em décimos de segundo, e dois acertos no mesmo décimo resultam em empate, e os dois pontuam. Sem acertadores, o duelo termina sem vencedor.

## Modo teste com três telas e tour (24/12/2026)

- /teste mostra o telão em cima e, embaixo, o celular do jogador e o tablet do administrador. São as telas de verdade em iframes, na mesma partida de teste.
- O tour tem 7 passos. Ele contorna o botão a tocar dentro da tela certa e avança quando a partida muda, não por tempo. "Fazer por mim" e "Assistir sozinho" clicam nos mesmos botões.
- O tablet é o painel normal com `?quadro=tablet`, que esconde por CSS o que não se usa durante o jogo. "Abrir o painel completo" leva ao painel inteiro.
- `scripts/apresentacao.mjs` refaz as fotos e o PDF da apresentação.

## Zona Oeste junto de Osasco (24/12/2026)

- A zona oeste da capital não está entre os 12 blocos e deixava um buraco no mapa. O cliente pediu para juntá-la a um bloco vizinho; ficou com Osasco. Só o desenho mudou: o bloco continua se chamando Osasco.

## Tempo, pontos e tela da pergunta (pedido do cliente, 24/12/2026)

- Partida nova começa com 30 segundos por pergunta.
- No Cada um por si, a resposta certa vale os segundos que faltam no relógio (já era assim): respondeu com 20 no relógio, 20 pontos.
- O bloco vale sempre a soma dos pontos de todos os seus jogadores. A opção de média saiu do painel e do código.
- Na pergunta, o telão mostra o tempo em cima e, embaixo, a rodada e quantos responderam.
- O pódio do telão (resultado da rodada e resultado final) mostra o bloco embaixo do nome, para quem apresenta anunciar a pessoa e o bloco.
- No resultado da pergunta, o telão mostra quantos acertaram e quantos erraram (sem porcentagem). Quem não respondeu não entra em nenhum dos dois números.
- O bloco se chama só ABC, como a Força Jovem usa.

## Telão de 4400 x 1800 e a marca Quiz na Esplanada (pedido do cliente, 24/12/2026)

- O telão do evento tem 4400 x 1800 pontos (22:9). As cenas do jogo ocupam a largura inteira, e as regras em `@container (min-aspect-ratio:2/1)` (luau.css) aumentam as letras. Em 16:9 tudo continua funcionando.
- O mapa 3D desenha no máximo 8 milhões de pontos por quadro: em 4400 x 1800 sai ponto a ponto.
- A logo "Quiz na Esplanada" substitui "Quiz na Área" em todas as telas. As cores (roxo, amarelo, laranja e rosa) saem dela; as cores dos blocos não mudaram.
- A tela neutra não usa mais o vídeo de abertura, que tinha a logo antiga: a logo nova entra animada, em CSS (`brandStage` em ui.js). O arquivo do vídeo continua no projeto, sem uso no telão.
