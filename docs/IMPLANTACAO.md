# Implantação do Luau (servidor Node)

Imagem: `Dockerfile` na raiz (`docker build -t luau .`). Não foi construída ainda em máquina com Docker: o primeiro build real será o do pipeline.

## Regra que não pode ser quebrada

**Uma única réplica, e nunca duas ao mesmo tempo.** Com `QUIZ_HOT=1` (padrão) a partida vive na memória do processo; dois pods teriam duas versões da mesma partida.

- `replicas: 1`
- `strategy: Recreate` (nunca `RollingUpdate`, que sobe o pod novo antes de derrubar o antigo)
- `terminationGracePeriodSeconds: 20` (o pod grava as partidas ao receber SIGTERM)

Para mais de uma réplica: `QUIZ_HOT=0` (modo antigo, estado no banco; não aguenta 10 mil) ou a futura versão com Redis.

## Variáveis de ambiente

| Variável | Para quê |
|---|---|
| `QUIZ_ADMIN_PASSWORD`, `QUIZ_LED_PASSWORD` | Senhas das telas (Secret do cluster, nunca no repositório) |
| `QUIZ_SESSION_SECRET` | Assina o cookie; mínimo 32 caracteres (Secret) |
| `DATABASE_URL` | libSQL. Padrão da imagem: `file:/dados/quiz.db` (precisa de volume em `/dados`). Também aceita `libsql://...` |
| `DATABASE_TOKEN` | Só para `libsql://` |
| `QUIZ_TRUST_PROXY=1` | Padrão da imagem. Usa `X-Forwarded-Proto/Host/For` do BigIP/Ingress: cookie `Secure`, checagem de origem e IP do login. **O BigIP/Ingress precisa enviar esses cabeçalhos** |
| `QUIZ_PUBLIC_URL` | Endereço oficial do evento (`https://...`, sem caminho). É o que vai no **QR Code único** (`/jogador`). **Defina antes de imprimir e nunca mude**; se o servidor mudar, aponte o mesmo domínio para o novo. Sem ela, o QR usa o domínio de produção (Vercel) ou o da tela aberta |
| `QUIZ_HOT` | `1` (padrão) ou `0` |
| `QUIZ_MIGRATE` | `1` (padrão) cria as tabelas que faltam ao iniciar; `0` quando um Job do pipeline faz isso |
| `PORT` | Padrão 8080 |

## Endereços

- `/healthz`: o processo está vivo (503 durante o encerramento). Use em `livenessProbe`.
- `/readyz`: o banco responde. Use em `readinessProbe`.
- Páginas: `/` (e `/admin`, `/led`, `/jogador`). API: `/api/...`.

## 20 mil celulares: o que a infra precisa liberar

- O celular pergunta uma vez e o servidor **segura a resposta por até 6,5 s** (`/api/game/:id/public?espera=...`), até algo mudar. Isso troca ~1 pedido por segundo por celular por ~1 a cada 6 s. O proxy não pode cortar pedido parado antes de 10 s nem guardar essa resposta em cache.
- **Arquivos abertos (`nofile`) do contêiner: 100 mil ou mais.** Cada celular ocupa até duas conexões. Com o limite em 20 mil, o servidor para de aceitar gente por volta de 10 mil.
- Conexões simultâneas no BigIP/Ingress: 40 mil ou mais.
- Medido em 24/12/2026 em 2 núcleos (servidor e simulador juntos): 10 mil jogadores, 2 rodadas, 19.915 de 20.000 respostas aceitas (85 chegaram depois do prazo), 495 MB de memória. **20 mil ainda não foi comprovado**: o ambiente de teste tinha limite de 20 mil arquivos abertos. Repetir em `hml`.

## Banco

Hoje o servidor usa libSQL/SQLite (arquivo em volume ou Turso). **Postgres ainda não foi implementado**: as consultas atuais usam o dialeto SQLite (`json_extract`, `INSERT OR IGNORE`). Se o Jorge liberar Postgres, vira um passo próprio. Com `QUIZ_HOT=1` o banco quase não é usado durante o jogo (no máximo uma gravação por segundo, mais uma a cada comando do administrador), então um volume com SQLite já serve, desde que seja persistente e de um pod só.

## Rascunho de manifesto

```yaml
apiVersion: apps/v1
kind: Deployment
metadata: { name: luau }
spec:
  replicas: 1
  strategy: { type: Recreate }
  selector: { matchLabels: { app: luau } }
  template:
    metadata: { labels: { app: luau } }
    spec:
      terminationGracePeriodSeconds: 20
      securityContext: { runAsNonRoot: true, runAsUser: 1000, fsGroup: 1000 }   # fsGroup: o usuário da imagem precisa gravar em /dados
      containers:
        - name: luau
          image: REGISTRY/luau:TAG
          ports: [{ containerPort: 8080 }]
          envFrom: [{ secretRef: { name: luau } }]
          livenessProbe: { httpGet: { path: /healthz, port: 8080 } }
          readinessProbe: { httpGet: { path: /readyz, port: 8080 } }
          volumeMounts: [{ name: dados, mountPath: /dados }]
      volumes:
        - name: dados
          persistentVolumeClaim: { claimName: luau-dados }
```

Ingress/BigIP: timeout de conexão ociosa de pelo menos 60 s (o servidor mantém conexões abertas por 65 s) e repasse de `X-Forwarded-Proto`, `X-Forwarded-Host` e `X-Forwarded-For`.

## Teste de carga

`QUIZ_ADMIN_PASSWORD=... node scripts/carga-http.mjs <url> [jogadores] [rodadas] [processos]` simula os celulares pela rede, com o mesmo ritmo de consultas do app. Cria uma partida e a seleciona para o público: use em `hml`, nunca em produção.

Medido em 22/12/2026 numa máquina de 4 núcleos (servidor e simulador juntos, sem BigIP, Ingress nem TLS), 10 mil jogadores e 2 rodadas: 20.000 de 20.000 respostas aceitas, nenhum erro, resposta com mediana de 3,5 ms, p95 de 60 ms e máximo de 2,7 s, cerca de 220 MB de memória. São da ordem de 10 mil requisições por segundo: o BigIP e o Ingress precisam aceitar esse volume.
