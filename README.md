# Luau

Quiz ao vivo do Luau (9/01/2027). Cada pessoa joga pelo celular, dividida em blocos de São Paulo, e o telão mostra o mapa, a disputa e os rankings.

Este projeto é independente do Quiz na Área: repositório, projeto na Vercel, banco e senhas próprios. O código nasceu dele em dezembro de 2026, e daqui em diante um não recebe mudanças do outro.

| Tela | Rota | Acesso |
| --- | --- | --- |
| Administrador | `/admin` | Senha do administrador |
| Telão | `/led` | Senha do telão |
| Jogador | `/jogador` | Livre |
| Apresentação | `/media/luau-apresentacao.pdf` | Livre (só na Vercel) |

## Rodar e testar

Precisa do Node 22.

```
npm ci
npm test
npm run dev
```

## Publicar na Vercel

1. Em **Storage**, crie um banco **Turso** só para o Luau e conecte a este projeto. Não use o banco do Quiz na Área e **deixe desligada** a opção de criar um banco (branch) a cada deploy: com ela ligada, uma publicação nova pode abrir um banco vazio.
2. Em **Settings > Environment Variables**, crie `QUIZ_ADMIN_PASSWORD`, `QUIZ_LED_PASSWORD` e `QUIZ_SESSION_SECRET` (32 caracteres ou mais).
3. Faça um novo deploy e abra `/api/health`: `database` deve ser `ok`.

Cada push na `main` publica a versão pública. Trabalhe em `feature/...` e junte na `main` quando estiver pronto.

## Servidor da igreja

Veja [docs/IMPLANTACAO.md](docs/IMPLANTACAO.md) e [PLANO-LUAU.md](PLANO-LUAU.md).
